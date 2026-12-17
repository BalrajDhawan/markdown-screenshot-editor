import type { Annotation } from '@mse/shared';
import { annotationBounds, type Rect } from '@mse/shared/render';
import type { BoxHandle, Point } from './model';

export const BOX_HANDLES: BoxHandle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

export function handlePoint(rect: Rect, handle: BoxHandle): Point {
  const x = handle.includes('w')
    ? rect.x
    : handle.includes('e')
      ? rect.x + rect.width
      : rect.x + rect.width / 2;
  const y = handle.includes('n')
    ? rect.y
    : handle.includes('s')
      ? rect.y + rect.height
      : rect.y + rect.height / 2;
  return { x, y };
}

export const HANDLE_CURSOR: Record<BoxHandle, string> = {
  nw: 'nwse-resize',
  se: 'nwse-resize',
  ne: 'nesw-resize',
  sw: 'nesw-resize',
  n: 'ns-resize',
  s: 'ns-resize',
  e: 'ew-resize',
  w: 'ew-resize',
};

/** Bounds of an annotation, using measured text boxes where available. */
export function boundsOf(a: Annotation, textBoxes: Map<string, Rect>): Rect {
  if (a.type === 'text') return textBoxes.get(a.id) ?? annotationBounds(a);
  return annotationBounds(a);
}

/** Convert a pointer event to image coordinates using the SVG's screen transform. */
export function toImagePoint(svg: SVGSVGElement, clientX: number, clientY: number): Point {
  const matrix = svg.getScreenCTM();
  if (!matrix) return { x: 0, y: 0 };
  const p = new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse());
  return { x: p.x, y: p.y };
}
