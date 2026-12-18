import { describe, expect, it } from 'vitest';
import {
  applyStyle,
  constrain,
  createShape,
  createText,
  DEFAULT_STYLE,
  isTooSmall,
  normalizeCrop,
  resizeAnnotation,
  resizeBox,
  scaleUnit,
  translate,
} from '../src/screenshot/model';

describe('screenshot edit model', () => {
  it('creates shapes from a drag in any direction', () => {
    const r = createShape('rect', 'r', { x: 50, y: 40 }, { x: 10, y: 20 }, DEFAULT_STYLE, 1);
    expect(r).toMatchObject({ type: 'rect', x: 10, y: 20, width: 40, height: 20 });
    const l = createShape('arrow', 'l', { x: 1, y: 2 }, { x: 3, y: 4 }, DEFAULT_STYLE, 2);
    expect(l).toMatchObject({ type: 'arrow', x1: 1, y1: 2, x2: 3, y2: 4, strokeWidth: 8 });
  });

  it('scales default sizes with the screenshot', () => {
    expect(scaleUnit({ width: 800, height: 600 })).toBe(1);
    expect(scaleUnit({ width: 3840, height: 2160 })).toBe(5);
    expect(createText('t', { x: 0, y: 0 }, DEFAULT_STYLE, 5).fontSize).toBe(100);
  });

  it('resizes boxes from any handle and flips past the opposite edge', () => {
    const box = { x: 10, y: 10, width: 100, height: 50 };
    expect(resizeBox(box, 'se', { x: 210, y: 110 })).toEqual({
      x: 10,
      y: 10,
      width: 200,
      height: 100,
    });
    expect(resizeBox(box, 'w', { x: 200, y: 0 })).toEqual({ x: 110, y: 10, width: 90, height: 50 });
  });

  it('moves line endpoints independently', () => {
    const line = createShape('line', 'l', { x: 0, y: 0 }, { x: 10, y: 10 }, DEFAULT_STYLE, 1);
    expect(resizeAnnotation(line, 'end', { x: 50, y: 60 })).toMatchObject({
      x1: 0,
      y1: 0,
      x2: 50,
      y2: 60,
    });
    expect(translate(line, 5, 5)).toMatchObject({ x1: 5, y1: 5, x2: 15, y2: 15 });
  });

  it('constrains lines to 45 degree steps and boxes to squares', () => {
    const p = constrain('line', { x: 0, y: 0 }, { x: 100, y: 10 });
    expect(Math.round(p.y)).toBe(0);
    expect(constrain('rect', { x: 0, y: 0 }, { x: 30, y: 10 })).toEqual({ x: 30, y: 30 });
  });

  it('applies only the style properties that fit the annotation', () => {
    const blur = createShape('blur', 'b', { x: 0, y: 0 }, { x: 10, y: 10 }, DEFAULT_STYLE, 1);
    expect(applyStyle(blur, { color: '#000000', blurMode: 'pixelate' }, 1)).toMatchObject({
      mode: 'pixelate',
    });
    expect(applyStyle(blur, { color: '#000000' }, 1)).not.toHaveProperty('stroke');
  });

  it('snaps crops to whole pixels inside the image, and treats a full crop as none', () => {
    const image = { width: 100, height: 80 };
    expect(normalizeCrop({ x: -5.4, y: 10.6, width: 200, height: 20.2 }, image)).toEqual({
      x: 0,
      y: 11,
      width: 100,
      height: 20,
    });
    expect(normalizeCrop({ x: 0, y: 0, width: 100, height: 80 }, image)).toBeNull();
  });

  it('discards accidental clicks and empty text', () => {
    expect(
      isTooSmall(createShape('rect', 'r', { x: 0, y: 0 }, { x: 2, y: 2 }, DEFAULT_STYLE, 1)),
    ).toBe(true);
    expect(isTooSmall(createText('t', { x: 0, y: 0 }, DEFAULT_STYLE, 1))).toBe(true);
  });
});
