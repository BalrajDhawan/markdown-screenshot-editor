import { pixelRect, type Rect, type Size } from './geometry.js';

export interface PixelateRegion {
  x: number;
  y: number;
  width: number;
  height: number;
  /** Block size in image pixels. */
  strength: number;
}

/**
 * Mosaic for a pixelate annotation: the region is cut into blocks anchored at
 * its top-left corner, and each block is filled with the pixel at its centre.
 * Used by the server (baked into exports) and the editor (drawn on a canvas),
 * so both show exactly the same mosaic. Returns RGBA for `pixelRect(region)`.
 */
export function pixelateRegion(
  pixels: ArrayLike<number>,
  image: Size,
  region: PixelateRegion,
): { rect: Rect; data: Uint8ClampedArray<ArrayBuffer> } {
  const rect = pixelRect(region, image);
  const data = new Uint8ClampedArray(rect.width * rect.height * 4);
  const block = Math.max(2, Math.round(region.strength));
  const half = Math.floor(block / 2);
  for (let by = 0; by < rect.height; by += block) {
    for (let bx = 0; bx < rect.width; bx += block) {
      const sx = Math.min(image.width - 1, rect.x + bx + half);
      const sy = Math.min(image.height - 1, rect.y + by + half);
      const s = (sy * image.width + sx) * 4;
      for (let y = by; y < Math.min(by + block, rect.height); y++) {
        for (let x = bx; x < Math.min(bx + block, rect.width); x++) {
          const d = (y * rect.width + x) * 4;
          data[d] = pixels[s]!;
          data[d + 1] = pixels[s + 1]!;
          data[d + 2] = pixels[s + 2]!;
          data[d + 3] = pixels[s + 3]!;
        }
      }
    }
  }
  return { rect, data };
}
