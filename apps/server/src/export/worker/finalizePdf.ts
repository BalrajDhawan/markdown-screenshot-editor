import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFRef,
  PDFString,
  type PDFObject,
} from 'pdf-lib';

export interface PdfMetadata {
  title: string;
  /** Document revision timestamp: the PDF date is the content's date, not the export time. */
  date: Date;
  /** Stable identifier derived from content (the cache key). */
  documentKey: string;
}

/**
 * Replace Chromium's volatile metadata (creation time) with values derived from
 * the content, so the same document always produces byte-identical PDFs.
 */
export async function finalizePdf(
  bytes: Uint8Array,
  meta: PdfMetadata,
): Promise<{ bytes: Uint8Array; pageCount: number }> {
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
  renumberStructureIds(pdf);
  pdf.setTitle(meta.title, { showInWindowTitleBar: true });
  pdf.setCreator('Pages');
  pdf.setProducer('Pages PDF export (Chromium)');
  pdf.setLanguage('en');
  pdf.setCreationDate(meta.date);
  pdf.setModificationDate(meta.date);
  const id = PDFHexString.of(meta.documentKey.slice(0, 32).toUpperCase());
  pdf.context.trailerInfo.ID = pdf.context.obj([id, id]);
  const out = await pdf.save({
    useObjectStreams: false,
    addDefaultPage: false,
    updateFieldAppearances: false,
  });
  return { bytes: out, pageCount: pdf.getPageCount() };
}

const NODE_ID = /^node\d+$/;

/**
 * Chromium tags structure elements with DOM node ids from a process-wide
 * counter, so the same page gets different ids on different runs. Renumber them
 * in object order and rewrite every reference (ID tree, table headers).
 */
function renumberStructureIds(pdf: PDFDocument): void {
  const objects = pdf.context
    .enumerateIndirectObjects()
    .sort(([a], [b]) => a.objectNumber - b.objectNumber);
  const mapping = new Map<string, string>();
  const elements: [string, PDFRef][] = [];
  for (const [ref, object] of objects) {
    if (!(object instanceof PDFDict) || object.get(PDFName.of('Type')) !== PDFName.of('StructElem'))
      continue;
    const id = object.get(PDFName.of('ID'));
    const value = id instanceof PDFString || id instanceof PDFHexString ? id.decodeText() : null;
    if (value && NODE_ID.test(value) && !mapping.has(value)) {
      const next = `node${String(mapping.size + 1).padStart(8, '0')}`;
      mapping.set(value, next);
      elements.push([next, ref]);
    }
  }
  if (!mapping.size) return;

  const rewrite = (object: PDFObject | undefined): PDFObject | undefined => {
    if (object instanceof PDFString || object instanceof PDFHexString) {
      const next = mapping.get(object.decodeText());
      return next ? PDFString.of(next) : object;
    }
    if (object instanceof PDFArray) {
      for (let i = 0; i < object.size(); i++) {
        const next = rewrite(object.get(i));
        if (next) object.set(i, next);
      }
    } else if (object instanceof PDFDict) {
      for (const [key, value] of object.entries()) {
        const next = rewrite(value);
        if (next && next !== value) object.set(key, next);
      }
    }
    return object;
  };
  for (const [, object] of objects) rewrite(object);
  rebuildIdTree(pdf, elements);
}

/** Replace the structure ID name tree with a single, sorted leaf (name trees must be sorted). */
function rebuildIdTree(pdf: PDFDocument, elements: [string, PDFRef][]): void {
  const structRoot = pdf.catalog.lookupMaybe(PDFName.of('StructTreeRoot'), PDFDict);
  const oldTree = structRoot?.get(PDFName.of('IDTree'));
  if (!structRoot || !oldTree) return;

  const stale: PDFRef[] = [];
  const collect = (node: PDFObject | undefined) => {
    if (node instanceof PDFRef) stale.push(node);
    const dict = node instanceof PDFRef ? pdf.context.lookup(node) : node;
    const kids =
      dict instanceof PDFDict ? dict.lookupMaybe(PDFName.of('Kids'), PDFArray) : undefined;
    kids?.asArray().forEach(collect);
  };
  collect(oldTree);
  stale.forEach((ref) => pdf.context.delete(ref));

  const sorted = [...elements].sort(([a], [b]) => (a < b ? -1 : 1));
  const names = sorted.flatMap(([id, ref]) => [PDFString.of(id), ref]);
  const leaf = pdf.context.obj({
    Names: names,
    Limits: [PDFString.of(sorted[0]![0]), PDFString.of(sorted[sorted.length - 1]![0])],
  });
  structRoot.set(PDFName.of('IDTree'), pdf.context.register(leaf));
}
