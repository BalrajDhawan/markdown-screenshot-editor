import { useEffect, useMemo, useState } from 'react';
import type { ImageEdit, ImageRecord } from '@mse/shared';
import { pixelateRegion } from '@mse/shared/render';

/**
 * Pixelate regions in the editor are drawn from the same `pixelateRegion`
 * algorithm the server bakes into exports, so the mosaic on screen is exactly
 * the mosaic in the PDF. Decoded pixels are cached per asset.
 */
const pixelCache = new Map<string, Promise<ImageData | null>>();
const mosaicCache = new Map<string, string>();
const MOSAIC_CACHE_LIMIT = 64;

function loadPixels(url: string): Promise<ImageData | null> {
  let pending = pixelCache.get(url);
  if (!pending) {
    pending = new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return resolve(null);
        ctx.drawImage(img, 0, 0);
        resolve(ctx.getImageData(0, 0, canvas.width, canvas.height));
      };
      img.onerror = () => resolve(null);
      img.src = url;
    });
    pixelCache.set(url, pending);
  }
  return pending;
}

function mosaicUrl(
  pixels: ImageData,
  key: string,
  region: Parameters<typeof pixelateRegion>[2],
): string {
  const cached = mosaicCache.get(key);
  if (cached) return cached;
  const { rect, data } = pixelateRegion(pixels.data, pixels, region);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, rect.width);
  canvas.height = Math.max(1, rect.height);
  if (rect.width && rect.height)
    canvas.getContext('2d')?.putImageData(new ImageData(data, rect.width, rect.height), 0, 0);
  const url = canvas.toDataURL('image/png');
  if (mosaicCache.size >= MOSAIC_CACHE_LIMIT) mosaicCache.delete(mosaicCache.keys().next().value!);
  mosaicCache.set(key, url);
  return url;
}

/** Mosaic image URLs for the pixelate annotations of an edit, once the image pixels are available. */
export function useMosaics(
  record: ImageRecord | null,
  edit: ImageEdit | null,
): Record<string, string> | undefined {
  const url = record?.assetUrl ?? null;
  const hasPixelate = Boolean(
    edit?.annotations.some((a) => a.type === 'blur' && a.mode === 'pixelate'),
  );
  const [pixels, setPixels] = useState<ImageData | null>(null);

  useEffect(() => {
    if (!url || !hasPixelate) return;
    let cancelled = false;
    void loadPixels(url).then((data) => !cancelled && setPixels(data));
    return () => {
      cancelled = true;
    };
  }, [url, hasPixelate]);

  return useMemo(() => {
    if (!pixels || !edit || !url) return undefined;
    const result: Record<string, string> = {};
    for (const a of edit.annotations) {
      if (a.type !== 'blur' || a.mode !== 'pixelate') continue;
      const key = `${url}|${a.x}|${a.y}|${a.width}|${a.height}|${a.strength}`;
      result[a.id] = mosaicUrl(pixels, key, a);
    }
    return result;
  }, [pixels, edit, url]);
}
