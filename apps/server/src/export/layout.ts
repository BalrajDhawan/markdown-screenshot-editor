/**
 * Print geometry shared by the print HTML builder and the print stylesheet.
 * A4 with symmetric margins; the footer lives in the bottom margin.
 */
export const PAGE = {
  widthMm: 210,
  heightMm: 297,
  marginTopMm: 20,
  marginBottomMm: 22,
  marginSideMm: 20,
} as const;

export const CONTENT_WIDTH_MM = PAGE.widthMm - PAGE.marginSideMm * 2;
export const CONTENT_HEIGHT_MM = PAGE.heightMm - PAGE.marginTopMm - PAGE.marginBottomMm;

/**
 * Tallest a figure may be. It leaves room for a heading kept on the same page
 * (a heading is never separated from the block that follows it), so a figure
 * can never be split and can never push its heading onto the previous page.
 */
export const FIGURE_MAX_HEIGHT_MM = CONTENT_HEIGHT_MM - 40;

const MM_PER_CSS_PX = 25.4 / 96;

/**
 * Display size for a figure: fit the content box and `maxHeightMm`, and never
 * upscale beyond natural CSS size.
 */
export function figureSizeMm(
  pixelWidth: number,
  pixelHeight: number,
  maxHeightMm: number = FIGURE_MAX_HEIGHT_MM,
): { width: number; height: number } {
  const naturalWidth = pixelWidth * MM_PER_CSS_PX;
  let width = Math.min(CONTENT_WIDTH_MM, naturalWidth);
  let height = (width * pixelHeight) / pixelWidth;
  if (height > maxHeightMm) {
    height = maxHeightMm;
    width = (height * pixelWidth) / pixelHeight;
  }
  return { width: round(width), height: round(height) };
}

const PT_TO_MM = 25.4 / 72;

/** Font size (pt), line height and a conservative characters-per-line for each heading level (print.css). */
const HEADING_METRICS: Record<number, { pt: number; lineHeight: number; charsPerLine: number }> = {
  1: { pt: 30, lineHeight: 1.08, charsPerLine: 30 },
  2: { pt: 21, lineHeight: 1.2, charsPerLine: 42 },
  3: { pt: 13, lineHeight: 1.2, charsPerLine: 58 },
  4: { pt: 11, lineHeight: 1.2, charsPerLine: 70 },
  5: { pt: 9, lineHeight: 1.2, charsPerLine: 80 },
  6: { pt: 9, lineHeight: 1.2, charsPerLine: 80 },
};

/**
 * Upper bound for the height of a run of headings (lines are estimated
 * generously, margins included). Used to size a figure so that the headings
 * and the figure always fit on one page together.
 */
export function headingsHeightMm(headings: { level: number; text: string }[]): number {
  return headings.reduce((sum, { level, text }) => {
    const m = HEADING_METRICS[level] ?? HEADING_METRICS[6]!;
    const lines = Math.max(1, Math.ceil(text.length / m.charsPerLine));
    return sum + (lines * m.lineHeight + 1.0) * m.pt * PT_TO_MM;
  }, 0);
}

/** Space a figure may use when it shares a page with the headings above it. */
export function figureMaxHeightAfterHeadingsMm(headingsMm: number): number {
  const figureMarginAndSafetyMm = 12;
  return Math.min(FIGURE_MAX_HEIGHT_MM, CONTENT_HEIGHT_MM - headingsMm - figureMarginAndSafetyMm);
}

/**
 * Raster resolution cap for print. Screenshots keep their native pixels unless
 * they exceed `dpi` at their printed size (600 by default), so dense 4K captures
 * stay sharp when zoomed while very large images neither bloat the PDF nor make
 * Chromium decode huge bitmaps. Small hosts can lower the cap (EXPORT_MAX_DPI).
 */
export function maxRasterWidth(displayWidthMm: number, dpi = 600): number {
  return Math.ceil((displayWidthMm / 25.4) * dpi);
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}
