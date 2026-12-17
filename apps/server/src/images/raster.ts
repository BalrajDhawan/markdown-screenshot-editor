import { readFile } from 'node:fs/promises';
import sharp from 'sharp';
import type { BlurAnnotation, ImageEdit } from '@mse/shared';
import { expandRect, pixelRect, visibleRect, type Rect, type Size } from '@mse/shared/render';

export interface RasterInput {
  path: string;
  mime: string;
  image: Size;
  edit: ImageEdit;
  /** Downscale so the output is at most this many pixels wide. */
  maxWidth?: number;
}

export interface Raster {
  buffer: Buffer;
  mime: string;
  /** Pixel size of the encoded raster (may be smaller than `rect` if downscaled). */
  width: number;
  height: number;
  /** Region of the ORIGINAL image this raster covers. */
  rect: Rect;
}

/**
 * Produces the raster used by exports and the flattened image endpoint: the
 * visible (cropped) region with blur/pixelate regions destructively applied.
 * Redacted pixels therefore never leave the server.
 */
export async function prepareRaster(input: RasterInput): Promise<Raster> {
  const { image, edit } = input;
  const rect = visibleRect(edit, image);
  const blurs = edit.annotations.filter((a): a is BlurAnnotation => a.type === 'blur');
  const needsResize = input.maxWidth !== undefined && rect.width > input.maxWidth;
  const isWhole =
    rect.x === 0 && rect.y === 0 && rect.width === image.width && rect.height === image.height;
  const source = await readFile(input.path);

  if (!blurs.length && !needsResize && isWhole && input.mime !== 'image/gif') {
    return { buffer: source, mime: input.mime, width: image.width, height: image.height, rect };
  }

  const raw = await sharp(source).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const pixels = raw.data;
  const size = { width: raw.info.width, height: raw.info.height };
  for (const blur of blurs) {
    if (blur.mode === 'pixelate') pixelate(pixels, size, blur);
    else await gaussian(pixels, size, blur);
  }

  let pipeline = sharp(pixels, {
    raw: { width: size.width, height: size.height, channels: 4 },
  }).extract({
    left: rect.x,
    top: rect.y,
    width: rect.width,
    height: rect.height,
  });
  let width = rect.width;
  let height = rect.height;
  if (needsResize) {
    width = input.maxWidth!;
    height = Math.max(1, Math.round((rect.height * width) / rect.width));
    pipeline = pipeline.resize(width, height, { kernel: 'lanczos3' });
  }
  const isJpeg = input.mime === 'image/jpeg';
  const buffer = isJpeg
    ? await pipeline
        .flatten({ background: '#ffffff' })
        .jpeg({ quality: 92, chromaSubsampling: '4:4:4' })
        .toBuffer()
    : await pipeline.png({ compressionLevel: 9, adaptiveFiltering: true }).toBuffer();
  return { buffer, mime: isJpeg ? 'image/jpeg' : 'image/png', width, height, rect };
}

/** Gaussian blur of a region; neighbours within 3 sigma are sampled, matching the SVG filter region. */
async function gaussian(pixels: Buffer, size: Size, blur: BlurAnnotation): Promise<void> {
  const target = pixelRect(blur, size);
  if (!target.width || !target.height) return;
  const source = pixelRect(expandRect(target, Math.ceil(blur.strength * 3)), size);
  const patch = await sharp(pixels, { raw: { ...size, channels: 4 } })
    .extract({ left: source.x, top: source.y, width: source.width, height: source.height })
    .blur(Math.max(0.3, blur.strength))
    .extract({
      left: target.x - source.x,
      top: target.y - source.y,
      width: target.width,
      height: target.height,
    })
    .raw()
    .toBuffer();
  writePatch(pixels, size, target, patch);
}

/**
 * Mosaic identical to the SVG filter used in the editor: one sample per block
 * taken at the block centre, then filled across the block.
 */
function pixelate(pixels: Buffer, size: Size, blur: BlurAnnotation): void {
  const target = pixelRect(blur, size);
  const block = Math.max(2, Math.round(blur.strength));
  const half = Math.floor(block / 2);
  const originX = Math.round(blur.x);
  const originY = Math.round(blur.y);
  for (let by = originY; by < target.y + target.height; by += block) {
    for (let bx = originX; bx < target.x + target.width; bx += block) {
      const sx = Math.min(size.width - 1, Math.max(0, bx + half));
      const sy = Math.min(size.height - 1, Math.max(0, by + half));
      const s = (sy * size.width + sx) * 4;
      for (
        let y = Math.max(by, target.y);
        y < Math.min(by + block, target.y + target.height);
        y++
      ) {
        for (
          let x = Math.max(bx, target.x);
          x < Math.min(bx + block, target.x + target.width);
          x++
        ) {
          pixels.copy(pixels, (y * size.width + x) * 4, s, s + 4);
        }
      }
    }
  }
}

function writePatch(pixels: Buffer, size: Size, rect: Rect, patch: Buffer): void {
  const rowBytes = rect.width * 4;
  for (let row = 0; row < rect.height; row++) {
    patch.copy(
      pixels,
      ((rect.y + row) * size.width + rect.x) * 4,
      row * rowBytes,
      (row + 1) * rowBytes,
    );
  }
}
