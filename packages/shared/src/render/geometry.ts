import type { Annotation, Crop, ImageEdit } from '../schemas.js';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Size {
  width: number;
  height: number;
}

/**
 * The visible region of an image: its crop snapped to whole pixels and clamped
 * to the image, or the whole image. Whole pixels keep raster crops (server) and
 * viewBox crops (editor) exactly aligned.
 */
export function visibleRect(edit: ImageEdit, image: Size): Rect {
  if (!edit.crop) return { x: 0, y: 0, width: image.width, height: image.height };
  const rect = pixelRect(clampRect(edit.crop, image), image);
  return rect.width >= 1 && rect.height >= 1
    ? rect
    : { x: 0, y: 0, width: image.width, height: image.height };
}

export function clampRect(rect: Crop | Rect, bounds: Size): Rect {
  const x = clamp(rect.x, 0, bounds.width - 1);
  const y = clamp(rect.y, 0, bounds.height - 1);
  return {
    x,
    y,
    width: clamp(rect.width, 1, bounds.width - x),
    height: clamp(rect.height, 1, bounds.height - y),
  };
}

/** Integer pixel rect fully covering `rect` within `bounds` (used for raster operations). */
export function pixelRect(rect: Rect, bounds: Size): Rect {
  const x0 = clamp(Math.floor(rect.x), 0, bounds.width);
  const y0 = clamp(Math.floor(rect.y), 0, bounds.height);
  const x1 = clamp(Math.ceil(rect.x + rect.width), 0, bounds.width);
  const y1 = clamp(Math.ceil(rect.y + rect.height), 0, bounds.height);
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Rect from two corner points, in any drag direction. */
export function rectFromPoints(ax: number, ay: number, bx: number, by: number): Rect {
  return {
    x: Math.min(ax, bx),
    y: Math.min(ay, by),
    width: Math.abs(bx - ax),
    height: Math.abs(by - ay),
  };
}

export function expandRect(rect: Rect, by: number): Rect {
  return {
    x: rect.x - by,
    y: rect.y - by,
    width: rect.width + by * 2,
    height: rect.height + by * 2,
  };
}

/** Arrowhead triangle for a line from (x1,y1) to (x2,y2). Returns the shaft end and head points. */
export function arrowGeometry(x1: number, y1: number, x2: number, y2: number, strokeWidth: number) {
  const length = Math.hypot(x2 - x1, y2 - y1) || 1;
  const headLength = Math.min(length, Math.max(12, strokeWidth * 4));
  const headHalfWidth = headLength * 0.55;
  const ux = (x2 - x1) / length;
  const uy = (y2 - y1) / length;
  const baseX = x2 - ux * headLength;
  const baseY = y2 - uy * headLength;
  return {
    // The shaft stops halfway into the head so its round cap never pokes past the tip.
    shaftEnd: { x: baseX + ux * headLength * 0.5, y: baseY + uy * headLength * 0.5 },
    head: [
      { x: x2, y: y2 },
      { x: baseX - uy * headHalfWidth, y: baseY + ux * headHalfWidth },
      { x: baseX + uy * headHalfWidth, y: baseY - ux * headHalfWidth },
    ],
  };
}

/** Axis-aligned bounds of an annotation, used for selection and hit testing. */
export function annotationBounds(
  a: Annotation,
  measureText?: (a: Extract<Annotation, { type: 'text' }>) => Size,
): Rect {
  switch (a.type) {
    case 'rect':
    case 'ellipse':
    case 'blur':
      return { x: a.x, y: a.y, width: a.width, height: a.height };
    case 'line':
    case 'arrow':
      return rectFromPoints(a.x1, a.y1, a.x2, a.y2);
    case 'text': {
      const size = measureText?.(a) ?? estimateTextSize(a.text, a.fontSize);
      return { x: a.x, y: a.y, width: size.width, height: size.height };
    }
  }
}

export function estimateTextSize(text: string, fontSize: number): Size {
  const lines = text.split('\n');
  const longest = Math.max(1, ...lines.map((l) => l.length));
  return { width: longest * fontSize * 0.56, height: lines.length * fontSize * TEXT_LINE_HEIGHT };
}

/** Text layout constants shared by the renderer and the inline text editor. */
export const TEXT_LINE_HEIGHT = 1.25;
/** Baseline of the first line, measured from the text box top, in em (Inter ascent + half leading). */
export const TEXT_FIRST_BASELINE = 0.125 + 0.96875;
