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

/** Display size for a figure: fit the content box, never upscale beyond natural CSS size. */
export function figureSizeMm(
  pixelWidth: number,
  pixelHeight: number,
): { width: number; height: number } {
  const naturalWidth = pixelWidth * MM_PER_CSS_PX;
  let width = Math.min(CONTENT_WIDTH_MM, naturalWidth);
  let height = (width * pixelHeight) / pixelWidth;
  if (height > FIGURE_MAX_HEIGHT_MM) {
    height = FIGURE_MAX_HEIGHT_MM;
    width = (height * pixelWidth) / pixelHeight;
  }
  return { width: round(width), height: round(height) };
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
