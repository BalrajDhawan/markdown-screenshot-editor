export interface PdfReport {
  pageCount: number;
  pages: {
    number: number;
    textLength: number;
    images: string[];
    lastBlock: string | null;
    headings: string[];
  }[];
  imageCount: number;
  splitImages: { ref: string; width: number; height: number; pages: number[] }[];
  orphanedHeadings: { page: number; heading: string }[];
  ok: boolean;
}
export function checkPdf(bytes: Uint8Array | Buffer): Promise<PdfReport>;
export function formatReport(report: PdfReport): string;
