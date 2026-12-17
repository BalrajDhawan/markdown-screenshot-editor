/**
 * Structural checks on an exported PDF. Used by `npm run check:pdf`, the e2e
 * tests and the load test.
 *
 * - Images: which image XObjects each page draws. The same image object on two
 *   pages means a screenshot was split across a page break.
 * - Headings: the tagged structure tree gives each page's blocks in reading
 *   order. A heading as the last block of a page (other than the last page)
 *   is an orphaned heading.
 * - Text: extracted with pdf.js to prove it is real, selectable text.
 */
import { PDFDict, PDFDocument, PDFName, PDFRawStream, PDFRef } from 'pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

const BLOCK_ROLES = /^(H[1-6]?|P|BlockQuote|L|Table|Figure|Code|Formula|Caption)$/;
const NON_TEXT_ROLES = /^(Figure|Formula)$/;

export async function checkPdf(bytes) {
  const data = new Uint8Array(bytes);
  // pdf.js takes ownership of (detaches) the buffer it is given, so each parser gets a copy.
  const [images, structure] = await Promise.all([
    imagesPerPage(data.slice()),
    structurePerPage(data.slice()),
  ]);
  const pages = structure.map((page, i) => ({ number: i + 1, ...page, images: images[i] ?? [] }));

  const imagePages = new Map();
  for (const page of pages) {
    for (const image of page.images) {
      const seen = imagePages.get(image.ref) ?? { ...image, pages: [] };
      seen.pages.push(page.number);
      imagePages.set(image.ref, seen);
    }
  }
  const splitImages = [...imagePages.values()].filter((image) => image.pages.length > 1);
  const orphanedHeadings = pages
    .filter(
      (page) => page.number < pages.length && /^H[1-6]?$/.test(page.blocks.at(-1)?.role ?? ''),
    )
    .map((page) => ({ page: page.number, heading: page.blocks.at(-1).text }));

  return {
    pageCount: pages.length,
    pages: pages.map(({ number, images: pageImages, blocks, textLength }) => ({
      number,
      textLength,
      images: pageImages.map((img) => `${img.width}x${img.height}`),
      lastBlock: blocks.at(-1)?.role ?? null,
      headings: blocks.filter((b) => /^H[1-6]?$/.test(b.role)).map((b) => b.text),
    })),
    imageCount: imagePages.size,
    splitImages,
    orphanedHeadings,
    ok: splitImages.length === 0 && orphanedHeadings.length === 0,
  };
}

async function imagesPerPage(data) {
  const pdf = await PDFDocument.load(data, { updateMetadata: false });
  return pdf.getPages().map((page) => {
    const found = new Map();
    const visit = (resources, depth) => {
      const xobjects = resources?.lookupMaybe(PDFName.of('XObject'), PDFDict);
      if (!xobjects || depth > 4) return;
      for (const [, ref] of xobjects.entries()) {
        if (!(ref instanceof PDFRef)) continue;
        const object = pdf.context.lookup(ref);
        if (!(object instanceof PDFRawStream)) continue;
        const subtype = object.dict.get(PDFName.of('Subtype'))?.toString();
        if (subtype === '/Image') {
          const width = object.dict.get(PDFName.of('Width'))?.asNumber?.() ?? 0;
          const height = object.dict.get(PDFName.of('Height'))?.asNumber?.() ?? 0;
          // Skip tiny images (soft masks, decorations); screenshots are large.
          if (width * height > 64 * 64)
            found.set(ref.toString(), { ref: ref.toString(), width, height });
        } else if (subtype === '/Form') {
          visit(object.dict.lookupMaybe(PDFName.of('Resources'), PDFDict), depth + 1);
        }
      }
    };
    visit(page.node.Resources(), 0);
    return [...found.values()];
  });
}

async function structurePerPage(data) {
  const task = getDocument({ data, verbosity: 0, isEvalSupported: false });
  const pdf = await task.promise;
  const pages = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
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
        if (id)
          textByMcid.set(id, (textByMcid.get(id) ?? '') + item.str + (item.hasEOL ? ' ' : ''));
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
    pages.push({ blocks, textLength });
    page.cleanup();
  }
  await task.destroy();
  return pages;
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
    `Split images: ${report.splitImages.length ? report.splitImages.map((i) => `${i.width}x${i.height} on pages ${i.pages.join(',')}`).join('; ') : 'none'}`,
  );
  lines.push(
    `Orphaned headings: ${report.orphanedHeadings.length ? report.orphanedHeadings.map((h) => `p${h.page} "${h.heading}"`).join('; ') : 'none'}`,
  );
  lines.push(report.ok ? 'OK' : 'PROBLEMS FOUND');
  return lines.join('\n');
}
