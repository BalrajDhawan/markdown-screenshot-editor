export interface PdfReport {
  pageCount: number;
  pages: {
    number: number;
    textLength: number;
    /** Extracted page text (lines separated by newlines). */
    text: string;
    images: string[];
    lastBlock: string | null;
    headings: string[];
  }[];
  imageCount: number;
  splitImages: { page: number; width: number; height: number }[];
  orphanedHeadings: { page: number; heading: string }[];
  ok: boolean;
}
export function checkPdf(bytes: Uint8Array | Buffer): Promise<PdfReport>;
export function formatReport(report: PdfReport): string;
