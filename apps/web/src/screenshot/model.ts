import type { Annotation, Crop, ImageEdit, TextAnnotation } from '@mse/shared';
import { clampRect, rectFromPoints, type Rect, type Size } from '@mse/shared/render';

/** Pure operations on the ImageEdit model. All coordinates are original image pixels. */

export type Tool = 'select' | 'rect' | 'ellipse' | 'arrow' | 'line' | 'text' | 'blur' | 'crop';
export type DrawTool = 'rect' | 'ellipse' | 'arrow' | 'line' | 'blur';
export type BoxHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
export type LineHandle = 'start' | 'end';
export type Handle = BoxHandle | LineHandle;
export interface Point {
  x: number;
  y: number;
}

export const COLORS = ['#E5484D', '#F5A524', '#2F6FDE', '#4C5D44', '#1C1A16', '#FFFFFF'] as const;
export const STROKE_SIZES = [2, 4, 7] as const;
export const FONT_SIZES = [14, 20, 28, 40] as const;
export const BLUR_STRENGTHS = [6, 12, 20] as const;

export interface Style {
  color: string;
  stroke: number; // index into STROKE_SIZES
  font: number; // index into FONT_SIZES
  bold: boolean;
  blurMode: 'blur' | 'pixelate';
  blur: number; // index into BLUR_STRENGTHS
}

export const DEFAULT_STYLE: Style = {
  color: COLORS[0],
  stroke: 1,
  font: 1,
  bold: true,
  blurMode: 'blur',
  blur: 1,
};

/**
 * Sizes are defined for a ~800px screenshot and scaled with the image, so a
 * "medium" arrow looks the same on a 4K capture as on a small one.
 */
export function scaleUnit(image: Size): number {
  return Math.max(1, Math.round(Math.max(image.width, image.height) / 800));
}

export const MIN_SHAPE = 4;

export function createShape(
  tool: DrawTool,
  id: string,
  a: Point,
  b: Point,
  style: Style,
  unit: number,
): Annotation {
  const strokeWidth = STROKE_SIZES[style.stroke]! * unit;
  if (tool === 'line' || tool === 'arrow') {
    return { id, type: tool, x1: a.x, y1: a.y, x2: b.x, y2: b.y, stroke: style.color, strokeWidth };
  }
  const r = rectFromPoints(a.x, a.y, b.x, b.y);
  if (tool === 'blur') {
    return {
      id,
      type: 'blur',
      ...r,
      mode: style.blurMode,
      strength: BLUR_STRENGTHS[style.blur]! * unit,
    };
  }
  return { id, type: tool, ...r, stroke: style.color, strokeWidth, fill: null };
}

export function createText(id: string, at: Point, style: Style, unit: number): TextAnnotation {
  return {
    id,
    type: 'text',
    x: at.x,
    y: at.y,
    text: '',
    fontSize: FONT_SIZES[style.font]! * unit,
    color: style.color,
    bold: style.bold,
  };
}

export function isTooSmall(a: Annotation): boolean {
  if (a.type === 'line' || a.type === 'arrow')
    return Math.hypot(a.x2 - a.x1, a.y2 - a.y1) < MIN_SHAPE;
  if (a.type === 'text') return !a.text.trim();
  return a.width < MIN_SHAPE || a.height < MIN_SHAPE;
}

export function addAnnotation(edit: ImageEdit, a: Annotation): ImageEdit {
  return { ...edit, annotations: [...edit.annotations, a] };
}

export function replaceAnnotation(edit: ImageEdit, a: Annotation): ImageEdit {
  return { ...edit, annotations: edit.annotations.map((x) => (x.id === a.id ? a : x)) };
}

export function removeAnnotation(edit: ImageEdit, id: string): ImageEdit {
  return { ...edit, annotations: edit.annotations.filter((a) => a.id !== id) };
}

export function findAnnotation(edit: ImageEdit, id: string | null): Annotation | undefined {
  return id ? edit.annotations.find((a) => a.id === id) : undefined;
}

export function translate(a: Annotation, dx: number, dy: number): Annotation {
  if (a.type === 'line' || a.type === 'arrow')
    return { ...a, x1: a.x1 + dx, y1: a.y1 + dy, x2: a.x2 + dx, y2: a.y2 + dy };
  return { ...a, x: a.x + dx, y: a.y + dy };
}

/** Drag one handle of a box to `p`. Flips cleanly when dragged past the opposite edge. */
export function resizeBox(box: Rect, handle: BoxHandle, p: Point): Rect {
  let { x: left, y: top } = box;
  let right = box.x + box.width;
  let bottom = box.y + box.height;
  if (handle.includes('w')) left = p.x;
  if (handle.includes('e')) right = p.x;
  if (handle.includes('n')) top = p.y;
  if (handle.includes('s')) bottom = p.y;
  return rectFromPoints(left, top, right, bottom);
}

export function resizeAnnotation(a: Annotation, handle: Handle, p: Point): Annotation {
  if (a.type === 'line' || a.type === 'arrow') {
    return handle === 'start' ? { ...a, x1: p.x, y1: p.y } : { ...a, x2: p.x, y2: p.y };
  }
  if (a.type === 'text' || handle === 'start' || handle === 'end') return a;
  return { ...a, ...resizeBox(a, handle, p) };
}

/** Apply the current style to an existing annotation (only the properties that fit its type). */
export function applyStyle(a: Annotation, style: Partial<Style>, unit: number): Annotation {
  switch (a.type) {
    case 'rect':
    case 'ellipse':
    case 'line':
    case 'arrow':
      return {
        ...a,
        ...(style.color ? { stroke: style.color } : {}),
        ...(style.stroke !== undefined ? { strokeWidth: STROKE_SIZES[style.stroke]! * unit } : {}),
      };
    case 'text':
      return {
        ...a,
        ...(style.color ? { color: style.color } : {}),
        ...(style.font !== undefined ? { fontSize: FONT_SIZES[style.font]! * unit } : {}),
        ...(style.bold !== undefined ? { bold: style.bold } : {}),
      };
    case 'blur':
      return {
        ...a,
        ...(style.blurMode ? { mode: style.blurMode } : {}),
        ...(style.blur !== undefined ? { strength: BLUR_STRENGTHS[style.blur]! * unit } : {}),
      };
  }
}

/** Constrain a drag: squares/circles for boxes, 45° steps for lines (Shift). */
export function constrain(tool: DrawTool, a: Point, b: Point): Point {
  if (tool === 'line' || tool === 'arrow') {
    const angle = Math.round(Math.atan2(b.y - a.y, b.x - a.x) / (Math.PI / 4)) * (Math.PI / 4);
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    return { x: a.x + Math.cos(angle) * length, y: a.y + Math.sin(angle) * length };
  }
  const size = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y));
  return { x: a.x + Math.sign(b.x - a.x || 1) * size, y: a.y + Math.sign(b.y - a.y || 1) * size };
}

/** Crops are whole pixels inside the image; a crop equal to the image means "no crop". */
export function normalizeCrop(rect: Rect, image: Size): Crop | null {
  const rounded = {
    x: Math.round(rect.x),
    y: Math.round(rect.y),
    width: Math.round(rect.width),
    height: Math.round(rect.height),
  };
  const crop = clampRect(rounded, image);
  return crop.x === 0 && crop.y === 0 && crop.width === image.width && crop.height === image.height
    ? null
    : crop;
}

export function setCrop(edit: ImageEdit, rect: Rect | null, image: Size): ImageEdit {
  return { ...edit, crop: rect ? normalizeCrop(rect, image) : null };
}

/** Round geometry to 0.1px so stored edits stay compact and stable. */
export function tidy(a: Annotation): Annotation {
  const r = (n: number) => Math.round(n * 10) / 10;
  if (a.type === 'line' || a.type === 'arrow')
    return { ...a, x1: r(a.x1), y1: r(a.y1), x2: r(a.x2), y2: r(a.y2) };
  if (a.type === 'text') return { ...a, x: r(a.x), y: r(a.y) };
  return { ...a, x: r(a.x), y: r(a.y), width: r(a.width), height: r(a.height) };
}

export function editsEqual(a: ImageEdit, b: ImageEdit): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
