import type { Element, ElementContent, Root, RootContent } from 'hast';
import { common, createLowlight } from 'lowlight';
import rehypeStringify from 'rehype-stringify';
import remarkRehype from 'remark-rehype';
import { unified } from 'unified';
import { imageIdFromSrc, parseMarkdownToMdast } from '@mse/shared/markdown';
import { escapeXml, renderEditedImage, toSvgString, visibleRect } from '@mse/shared/render';
import { figureSizeMm } from './layout.js';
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
  const hast = unified().use(remarkRehype).runSync(mdast) as Root;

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

function cssString(value: string): string {
  return value
    .replace(/[\\"]/g, '\\$&')
    .replace(/[\n\r]/g, ' ')
    .slice(0, 120);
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
    return el('figure', { className: ['figure'], dataImage: id }, [
      el('div', { className: ['figure-frame'], style: frameStyle }, [raw(toSvgString(svg))]),
    ]);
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
    el('div', { className: ['figure-frame'], style: frameStyle }, [
      el('img', { src: url, alt, className: ['figure-raster'] }, []),
      raw(toSvgString(vectors)),
    ]),
  ]);
}

/**
 * Wrap each heading (and any headings directly after it) together with the
 * next block so a heading can never end a page on its own.
 */
function keepHeadingsWithNextBlock(nodes: RootContent[]): RootContent[] {
  const out: RootContent[] = [];
  let group: RootContent[] | null = null;
  for (const node of nodes) {
    if (isBlank(node)) continue;
    const heading = isElement(node) && /^h[1-6]$/.test(node.tagName);
    if (heading) {
      group = group ?? [];
      group.push(node);
      continue;
    }
    if (group) {
      out.push(el('div', { className: ['keep'] }, [...group, node] as ElementContent[]));
      group = null;
    } else {
      out.push(node);
    }
  }
  if (group) out.push(el('div', { className: ['keep'] }, group as ElementContent[]));
  return out;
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
