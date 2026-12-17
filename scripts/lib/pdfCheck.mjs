/**
 * Structural checks on an exported PDF. Used by `npm run check:pdf`, the e2e
 * tests, the load test and the layout regression tests.
 *
 * - Images: every image draw is located on its page by following the graphics
 *   transform. An image whose drawn rectangle runs past the top or bottom of the
 *   page was split across a page break (Chromium draws the whole image on each
 *   page and lets the page clip it). This works even when one image object is
 *   shared by several placements.
 * - Headings: the tagged structure tree gives each page's blocks in reading
 *   order. A heading as the last block of a page (other than the last page)
 *   is an orphaned heading.
 * - Text: extracted with pdf.js to prove it is real, selectable text.
 */
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';

const BLOCK_ROLES = /^(H[1-6]?|P|BlockQuote|L|Table|Figure|Code|Formula|Caption)$/;
const NON_TEXT_ROLES = /^(Figure|Formula)$/;
/** Ignore tiny images (icons, masks); screenshots are large. */
const MIN_IMAGE_PIXELS = 64 * 64;
/** Tolerance in PDF points for "runs past the page edge". */
const EDGE_TOLERANCE = 1;

export async function checkPdf(bytes) {
  const task = getDocument({ data: new Uint8Array(bytes), verbosity: 0, isEvalSupported: false });
  const pdf = await task.promise;
  const pages = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    pages.push({ number: n, ...(await structureOf(page)), images: await imagesOf(page) });
    page.cleanup();
  }
  await task.destroy();

  const splitImages = pages.flatMap((page) =>
    page.images
      .filter((img) => img.overflowsBottom)
      .map((img) => ({ page: page.number, width: img.width, height: img.height })),
  );
  const orphanedHeadings = pages
    .filter(
      (page) => page.number < pages.length && /^H[1-6]?$/.test(page.blocks.at(-1)?.role ?? ''),
    )
    .map((page) => ({ page: page.number, heading: page.blocks.at(-1).text }));

  return {
    pageCount: pages.length,
    pages: pages.map(({ number, images, blocks, textLength, text }) => ({
      number,
      textLength,
      text,
      images: images.map((img) => `${img.width}x${img.height}`),
      lastBlock: blocks.at(-1)?.role ?? null,
      headings: blocks.filter((b) => /^H[1-6]?$/.test(b.role)).map((b) => b.text),
    })),
    // Continuation parts of split images are not separate images.
    imageCount: pages.reduce((n, p) => n + p.images.filter((img) => !img.overflowsTop).length, 0),
    splitImages,
    orphanedHeadings,
    ok: splitImages.length === 0 && orphanedHeadings.length === 0,
  };
}

/** Image draws on a page with their placement, following save/restore/transform. */
async function imagesOf(page) {
  const [, pageBottom, , pageTop] = page.view;
  const ops = await page.getOperatorList();
  const images = [];
  const stack = [];
  let ctm = [1, 0, 0, 1, 0, 0];
  const multiply = (m, n) => [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
  ops.fnArray.forEach((fn, i) => {
    const args = ops.argsArray[i];
    if (fn === OPS.save) stack.push(ctm);
    else if (fn === OPS.restore) ctm = stack.pop() ?? ctm;
    else if (fn === OPS.transform) ctm = multiply(ctm, args);
    else if (fn === OPS.paintFormXObjectBegin) {
      stack.push(ctm);
      if (Array.isArray(args[0])) ctm = multiply(ctm, args[0]);
    } else if (fn === OPS.paintFormXObjectEnd) ctm = stack.pop() ?? ctm;
    else if (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject) {
      const width = args[1] ?? args[0]?.width ?? 0;
      const height = args[2] ?? args[0]?.height ?? 0;
      if (width * height < MIN_IMAGE_PIXELS) return;
      // The image occupies the unit square in its own space.
      const ys = [0, 1].flatMap((x) => [0, 1].map((y) => ctm[1] * x + ctm[3] * y + ctm[5]));
      images.push({
        width,
        height,
        overflowsBottom: Math.min(...ys) < pageBottom - EDGE_TOLERANCE,
        overflowsTop: Math.max(...ys) > pageTop + EDGE_TOLERANCE,
      });
    }
  });
  return images;
}

async function structureOf(page) {
  const [tree, content] = await Promise.all([
    page.getStructTree(),
    page.getTextContent({ includeMarkedContent: true }),
  ]);
  const textByMcid = new Map();
  let textLength = 0;
  const open = [];
  for (const item of content.items) {
    if (item.type === 'beginMarkedContentProps' || item.type === 'beginMarkedContent')
      open.push(item.id ?? null);
    else if (item.type === 'endMarkedContent') open.pop();
    else if (typeof item.str === 'string') {
      textLength += item.str.length;
      const id = open.findLast((x) => x);
      // A line break inside a block is not drawn as a space; pdf.js flags it with hasEOL.
      if (id) textByMcid.set(id, (textByMcid.get(id) ?? '') + item.str + (item.hasEOL ? ' ' : ''));
    }
  }
  const blocks = [];
  const textOf = (node) =>
    node.type === 'content'
      ? (textByMcid.get(node.id) ?? '')
      : (node.children ?? []).map(textOf).join('');
  const walk = (node) => {
    if (node.role && BLOCK_ROLES.test(node.role)) {
      const text = textOf(node).replace(/\s+/g, ' ').trim();
      // Chromium can leave an empty stub of a block on the page before the one
      // that renders it; only blocks with content on this page count.
      if (text || NON_TEXT_ROLES.test(node.role))
        blocks.push({ role: node.role, text: text.slice(0, 80) });
      return;
    }
    (node.children ?? []).forEach(walk);
  };
  if (tree) walk(tree);
  const text = content.items
    .map((item) => (typeof item.str === 'string' ? item.str + (item.hasEOL ? '\n' : '') : ''))
    .join('');
  return { blocks, textLength, text };
}

export function formatReport(report) {
  const lines = [`Pages: ${report.pageCount}   Images: ${report.imageCount}`];
  for (const page of report.pages) {
    const images = page.images.length ? page.images.join(', ') : 'none';
    lines.push(
      `  p${page.number}: ${page.textLength} chars, images: ${images}, last block: ${page.lastBlock ?? '-'}`,
    );
  }
  lines.push(
    `Split images: ${report.splitImages.length ? report.splitImages.map((i) => `${i.width}x${i.height} from page ${i.page}`).join('; ') : 'none'}`,
  );
  lines.push(
    `Orphaned headings: ${report.orphanedHeadings.length ? report.orphanedHeadings.map((h) => `p${h.page} "${h.heading}"`).join('; ') : 'none'}`,
  );
  lines.push(report.ok ? 'OK' : 'PROBLEMS FOUND');
  return lines.join('\n');
}
