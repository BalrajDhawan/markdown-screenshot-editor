import type { Element, ElementContent, Root, RootContent } from 'hast';
import type { Root as MdastRoot } from 'mdast';
import { toString } from 'hast-util-to-string';
import { common, createLowlight } from 'lowlight';
import rehypeStringify from 'rehype-stringify';
import remarkRehype from 'remark-rehype';
import { unified } from 'unified';
import { imageIdFromSrc, parseMarkdownToMdast } from '@mse/shared/markdown';
import { escapeXml, renderEditedImage, toSvgString, visibleRect } from '@mse/shared/render';
import {
  CONTENT_HEIGHT_MM,
  MIN_GROUPED_FIGURE_HEIGHT_MM,
  figureMaxHeightAfterHeadingsMm,
  figureSizeMm,
  headingsHeightMm,
} from './layout.js';
import type { ExportSnapshot, SnapshotImage } from './snapshot.js';

const lowlight = createLowlight(common);

export interface PrintHtmlOptions {
  /**
   * print:   rasters are server-prepared (crop + blur baked in) and vectors drawn on top.
   * preview: the editor's live rendering (original asset + SVG filters), for in-app previews.
   */
  mode: 'print' | 'preview';
  /** URL of the prepared raster (print) or original asset (preview) for an image. */
  imageUrl: (imageId: string, image: SnapshotImage) => string;
  stylesheetUrl: string;
  /** Preview only: images to mark as changed (version previews). */
  highlightImageIds?: readonly string[];
}

/**
 * Markdown -> standalone HTML for Chromium. Deterministic: no timestamps, no
 * random ids, ids derived from content and position only.
 */
export function buildPrintHtml(
  snapshot: ExportSnapshot,
  options: PrintHtmlOptions,
): { html: string; imageIds: string[] } {
  const mdast = parseMarkdownToMdast(snapshot.markdown);
  showRawHtmlAsText(mdast);
  const hast = unified().use(remarkRehype).runSync(mdast) as Root;

  addHeadingIds(hast);
  sanitizeLinks(hast);
  breakLongTokensInTables(hast);
  highlightCode(hast);
  replaceTaskCheckboxes(hast);
  const imageIds = replaceImages(hast, snapshot, options);
  hast.children = keepHeadingsWithNextBlock(hast.children);

  const body = unified().use(rehypeStringify, { allowDangerousHtml: true }).stringify(hast);
  const title = escapeXml(snapshot.title);
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'self' data:; script-src 'none'; object-src 'none'; style-src 'self' 'unsafe-inline'">
<title>${title}</title>
<link rel="stylesheet" href="${options.stylesheetUrl}">
<style>@page { @bottom-left { content: "${cssString(snapshot.title)}"; } }</style>
</head>
<body class="mode-${options.mode}">
<main class="doc">
${body}
</main>
</body>
</html>
`;
  return { html, imageIds: [...new Set(imageIds)] };
}

/**
 * Text for a CSS string inside an inline <style>. `<` and `>` are escaped too,
 * so a title such as `</style><script>` can never leave the stylesheet.
 */
export function cssString(value: string): string {
  return Array.from(value.slice(0, 120), (c) => (c.charCodeAt(0) < 32 || c === '\u007f' ? ' ' : c))
    .join('')
    .replace(/[\\"]/g, '\\$&')
    .replace(/</g, '\\3C ')
    .replace(/>/g, '\\3E ');
}

const SAFE_LINK = /^(https?:|mailto:|#)/i;

/**
 * Only web, mail and in-document links stay clickable in the PDF. Anything else
 * becomes plain text: unsafe schemes, and relative links, which would point at
 * the internal print origin.
 */
function sanitizeLinks(root: Root): void {
  walk(root, (link) => {
    if (link.tagName !== 'a') return;
    const href = String(link.properties.href ?? '').trim();
    if (SAFE_LINK.test(href)) return;
    // Plain text, not a link-styled span that cannot be clicked.
    link.tagName = 'span';
    link.properties = {};
  });
}

/**
 * GitHub-style ids on headings (`## Step 1: Configure` -> `step-1-configure`),
 * so in-document `#…` links become working links inside the PDF.
 */
function addHeadingIds(root: Root): void {
  const used = new Map<string, number>();
  walk(root, (heading) => {
    if (!/^h[1-6]$/.test(heading.tagName)) return;
    const base =
      toString(heading)
        .toLowerCase()
        .trim()
        .replace(/[^\p{L}\p{N}\s-]/gu, '')
        .replace(/\s/g, '-') || 'section';
    const count = used.get(base) ?? 0;
    used.set(base, count + 1);
    heading.properties.id = count ? `${base}-${count}` : base;
  });
}

function isElement(node: RootContent | ElementContent | undefined, tag?: string): node is Element {
  return node?.type === 'element' && (!tag || node.tagName === tag);
}

function isBlank(node: RootContent | ElementContent): boolean {
  return node.type === 'text' && !node.value.trim();
}

function walk(
  node: Root | Element,
  fn: (el: Element, parent: Root | Element, index: number) => void,
): void {
  node.children.forEach((child, index) => {
    if (isElement(child)) {
      fn(child, node, index);
      walk(child, fn);
    }
  });
}

/**
 * The editor shows raw HTML as text (it never renders it), so the PDF does the
 * same instead of silently dropping it.
 */
function showRawHtmlAsText(root: MdastRoot): void {
  const visit = (node: { type: string; children?: unknown[] }, inline: boolean) => {
    if (!node.children) return;
    node.children = node.children.map((child) => {
      const c = child as { type: string; value?: string; children?: unknown[] };
      if (c.type === 'html') {
        const text = { type: 'text', value: c.value ?? '' };
        return inline ? text : { type: 'paragraph', children: [text] };
      }
      visit(c, inline || c.type === 'paragraph' || c.type === 'heading' || c.type === 'tableCell');
      return c;
    });
  };
  visit(root as unknown as { type: string; children?: unknown[] }, false);
}

const LONG_TOKEN = /\S{24,}/g;

/**
 * Table columns size to their longest word, so one long unbreakable token
 * (an ID, a URL) would push the table off the page. Only such tokens may break
 * anywhere; ordinary words in narrow columns stay whole.
 */
function breakLongTokensInTables(root: Root): void {
  walk(root, (cell) => {
    if (cell.tagName !== 'td' && cell.tagName !== 'th') return;
    const visit = (parent: Element) => {
      parent.children = parent.children.flatMap((child): ElementContent[] => {
        if (isElement(child)) {
          if (child.tagName !== 'code') visit(child);
          return [child];
        }
        if (child.type !== 'text' || !LONG_TOKEN.test(child.value)) return [child];
        LONG_TOKEN.lastIndex = 0;
        const parts: ElementContent[] = [];
        let last = 0;
        for (const match of child.value.matchAll(LONG_TOKEN)) {
          if (match.index > last) parts.push(text(child.value.slice(last, match.index)));
          parts.push(el('span', { className: ['break-anywhere'] }, [text(match[0])]));
          last = match.index + match[0].length;
        }
        if (last < child.value.length) parts.push(text(child.value.slice(last)));
        return parts;
      });
    };
    visit(cell);
  });
}

/** Same grammar set and class names as the editor's lowlight highlighting. */
function highlightCode(root: Root): void {
  walk(root, (el) => {
    if (el.tagName !== 'pre') return;
    const code = el.children.find((c): c is Element => isElement(c, 'code'));
    if (!code) return;
    const classes = (code.properties.className as string[] | undefined) ?? [];
    const lang = classes.find((c) => c.startsWith('language-'))?.slice('language-'.length);
    const text = code.children.map((c) => (c.type === 'text' ? c.value : '')).join('');
    if (lang && lowlight.registered(lang)) {
      code.children = lowlight.highlight(lang, text).children as ElementContent[];
    }
    if (lang) el.properties['dataLanguage'] = lang;
  });
}

/** Drawn checkboxes print identically everywhere, unlike native form controls. */
function replaceTaskCheckboxes(root: Root): void {
  walk(root, (el, parent, index) => {
    if (el.tagName !== 'input' || el.properties.type !== 'checkbox') return;
    parent.children[index] = {
      type: 'element',
      tagName: 'span',
      properties: {
        className: ['checkbox'],
        dataChecked: el.properties.checked ? 'true' : 'false',
      },
      children: [],
    };
  });
}

/**
 * Images become block figures, like in the editor. A paragraph that mixes text
 * and images is split around them (markdown from the editor never does this,
 * but imported markdown can). Returns the ids of the images that were placed.
 */
function replaceImages(root: Root, snapshot: ExportSnapshot, options: PrintHtmlOptions): string[] {
  const placed: string[] = [];
  const visit = (parent: Root | Element) => {
    const next: (RootContent | ElementContent)[] = [];
    for (const child of parent.children) {
      if (isElement(child, 'p') && child.children.some((c) => isElement(c, 'img'))) {
        let run: ElementContent[] = [];
        const flush = () => {
          if (run.some((c) => !isBlank(c))) next.push(el('p', {}, trimRun(run)));
          run = [];
        };
        for (const c of child.children) {
          if (!isElement(c, 'img')) {
            run.push(c);
            continue;
          }
          flush();
          const id = imageIdFromSrc(String(c.properties.src ?? ''));
          if (id) placed.push(id);
          next.push(figure(c, snapshot, options, placed.length + next.length));
        }
        flush();
        continue;
      }
      if (isElement(child)) visit(child);
      next.push(child);
    }
    parent.children = next as typeof parent.children;
  };
  visit(root);
  return placed;
}

/** Drop whitespace-only text at the edges of a run split out of a paragraph. */
function trimRun(run: ElementContent[]): ElementContent[] {
  const out = [...run];
  while (out.length && isBlank(out[0]!)) out.shift();
  while (out.length && isBlank(out[out.length - 1]!)) out.pop();
  return out;
}

function figure(
  img: Element,
  snapshot: ExportSnapshot,
  options: PrintHtmlOptions,
  index: number,
): Element {
  const src = String(img.properties.src ?? '');
  const alt = String(img.properties.alt ?? '');
  const id = imageIdFromSrc(src);
  const image = id ? snapshot.images[id] : undefined;
  if (!id || !image) {
    const label = id ? 'Image unavailable' : `External image not included: ${src}`;
    return el('figure', { className: ['figure', 'figure-missing'] }, [
      el('div', { className: ['figure-placeholder'] }, [text(label)]),
    ]);
  }

  const size = { width: image.width, height: image.height };
  const view = visibleRect(image.edit, size);
  const display = figureSizeMm(view.width, view.height);
  const url = options.imageUrl(id, image);
  const frameStyle = `width:${display.width}mm;height:${display.height}mm`;

  if (options.mode === 'preview') {
    const svg = renderEditedImage({
      image: size,
      edit: image.edit,
      mode: 'live',
      href: url,
      idPrefix: `f${index}`,
      title: alt,
    });
    const changed = options.highlightImageIds?.includes(id) ?? false;
    return el(
      'figure',
      changed
        ? // The id lets the app open the preview scrolled to this figure (#edited-<id>).
          { className: ['figure', 'figure-changed'], dataImage: id, id: `edited-${id}` }
        : { className: ['figure'], dataImage: id },
      [
        el(
          'div',
          {
            className: ['figure-frame'],
            style: frameStyle,
            dataPx: `${view.width}x${view.height}`,
          },
          [raw(toSvgString(svg))],
        ),
        ...(changed
          ? [
              el('figcaption', { className: ['figure-changed-note'] }, [
                text('Edited in this version'),
              ]),
            ]
          : []),
      ],
    );
  }

  // Print: the baked raster as a real <img> (decoded before printing), vectors on top.
  const vectors = renderEditedImage({
    image: size,
    edit: image.edit,
    mode: 'baked',
    href: '',
    idPrefix: `f${index}`,
    omitImage: true,
  });
  vectors.attrs.class = 'figure-vectors';
  vectors.attrs.preserveAspectRatio = 'none';
  vectors.attrs['aria-hidden'] = 'true';
  return el('figure', { className: ['figure'], dataImage: id }, [
    el(
      'div',
      { className: ['figure-frame'], style: frameStyle, dataPx: `${view.width}x${view.height}` },
      [el('img', { src: url, alt, className: ['figure-raster'] }, []), raw(toSvgString(vectors))],
    ),
  ]);
}

/**
 * Keep headings with what follows, so a heading never ends a page:
 * - a run of headings is wrapped with the next block in an unbreakable group;
 * - a figure in such a group is shrunk if needed so heading and figure fit on
 *   one page together (otherwise Chromium would have to split the figure);
 * - a block too long for that (long code, table, list) is not wrapped: the
 *   headings' `break-after: avoid` keeps them with its first lines instead of
 *   pushing the whole block to a new page.
 */
function keepHeadingsWithNextBlock(nodes: RootContent[]): RootContent[] {
  const out: RootContent[] = [];
  let headings: Element[] = [];
  const flushHeadings = () => {
    if (headings.length) out.push(el('div', { className: ['keep'] }, headings));
    headings = [];
  };
  for (const node of nodes) {
    if (isBlank(node)) continue;
    if (isElement(node) && /^h[1-6]$/.test(node.tagName)) {
      headings.push(node);
      continue;
    }
    if (!headings.length || !isElement(node)) {
      flushHeadings();
      out.push(node);
      continue;
    }
    const headingsMm = headingsHeightMm(
      headings.map((h) => ({ level: Number(h.tagName[1]), text: toString(h) })),
    );
    const figureRoom = figureMaxHeightAfterHeadingsMm(headingsMm);
    if (isElement(node, 'figure') && figureRoom >= MIN_GROUPED_FIGURE_HEIGHT_MM) {
      fitFigure(node, figureRoom);
      out.push(el('div', { className: ['keep'] }, [...headings, node]));
    } else if (isElement(node, 'figure')) {
      // An extreme stack of headings: keep the figure readable rather than tiny.
      out.push(...headings, node);
    } else if (headingsMm + estimateHeightMm(node) < CONTENT_HEIGHT_MM * 0.5) {
      out.push(el('div', { className: ['keep'] }, [...headings, node]));
    } else {
      out.push(...headings, node);
    }
    headings = [];
  }
  flushHeadings();
  return out;
}

/** Shrink a figure's frame (keeping its aspect ratio) to at most `maxHeightMm`. */
function fitFigure(figureEl: Element, maxHeightMm: number): void {
  const frame = figureEl.children.find(
    (c): c is Element => isElement(c) && c.properties.dataPx !== undefined,
  );
  if (!frame) return;
  const [w, h] = String(frame.properties.dataPx).split('x').map(Number);
  if (!w || !h) return;
  const size = figureSizeMm(w, h, maxHeightMm);
  frame.properties.style = `width:${size.width}mm;height:${size.height}mm`;
}

/** Rough upper-bound height of a block, enough to tell "short" from "long". */
function estimateHeightMm(node: Element): number {
  const text = toString(node);
  switch (node.tagName) {
    case 'pre':
      return text.split('\n').length * 4.6 + 8;
    case 'table':
      return countTags(node, 'tr') * 10;
    case 'ul':
    case 'ol':
      return countTags(node, 'li') * 6 + text.length / 16;
    default:
      return (text.length / 90 + 1) * 6.5;
  }
}

function countTags(node: Element, tag: string): number {
  return node.children.reduce(
    (n, c) => n + (isElement(c) ? (c.tagName === tag ? 1 : 0) + countTags(c, tag) : 0),
    0,
  );
}

function el(
  tagName: string,
  properties: Element['properties'],
  children: ElementContent[],
): Element {
  return { type: 'element', tagName, properties, children };
}

function text(value: string): ElementContent {
  return { type: 'text', value };
}

function raw(value: string): ElementContent {
  return { type: 'raw', value } as unknown as ElementContent;
}
