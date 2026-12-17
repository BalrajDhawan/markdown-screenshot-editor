import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { renderAsync } from '@resvg/resvg-js';
import sharp from 'sharp';
import { stableStringify, type ImageEdit } from '@mse/shared';
import { RENDERER_VERSION, renderEditedImage, toSvgString, type Size } from '@mse/shared/render';
import { prepareRaster } from './raster.js';

export interface FlattenInput {
  assetPath: string;
  assetSha: string;
  mime: string;
  image: Size;
  edit: ImageEdit;
}

export interface FlattenResult {
  path: string;
  mime: string;
}

/**
 * Renders an edited image to a single raster (for markdown viewed outside the
 * app). Uses the shared renderer for vectors on top of the baked raster.
 * Results are cached on disk by content hash.
 */
export class ImageFlattener {
  private readonly inflight = new Map<string, Promise<FlattenResult>>();

  constructor(
    private readonly cacheDir: string,
    private readonly fontFiles: string[],
  ) {}

  async flatten(input: FlattenInput): Promise<FlattenResult> {
    const vectorCount = input.edit.annotations.filter((a) => a.type !== 'blur').length;
    if (!input.edit.crop && !input.edit.annotations.length) return { path: input.assetPath, mime: input.mime };

    const key = createHash('sha256')
      .update(stableStringify({ v: RENDERER_VERSION, sha: input.assetSha, edit: input.edit }))
      .digest('hex');
    const ext = input.mime === 'image/jpeg' && vectorCount === 0 ? 'jpg' : 'png';
    const path = join(this.cacheDir, `${key}.${ext}`);
    const cached = await readFile(path).then(
      () => true,
      () => false,
    );
    if (cached) return { path, mime: ext === 'jpg' ? 'image/jpeg' : 'image/png' };

    let pending = this.inflight.get(key);
    if (!pending) {
      pending = this.render(input, path, ext).finally(() => this.inflight.delete(key));
      this.inflight.set(key, pending);
    }
    return pending;
  }

  private async render(input: FlattenInput, path: string, ext: string): Promise<FlattenResult> {
    const raster = await prepareRaster({ path: input.assetPath, mime: input.mime, image: input.image, edit: input.edit });
    let output = raster.buffer;
    const vectors = input.edit.annotations.filter((a) => a.type !== 'blur');
    if (vectors.length) {
      // Vectors only (transparent background), composited onto the baked raster.
      const svg = renderEditedImage({
        image: input.image,
        edit: { crop: input.edit.crop, annotations: vectors },
        mode: 'baked',
        href: 'data:,',
        idPrefix: 'flat',
      });
      svg.children = svg.children.filter((c) => typeof c === 'string' || c.tag !== 'image');
      const overlay = await renderAsync(toSvgString(svg), {
        fitTo: { mode: 'width', value: raster.width },
        font: { fontFiles: this.fontFiles, loadSystemFonts: false, defaultFontFamily: 'Inter' },
      });
      output = await sharp(raster.buffer).composite([{ input: overlay.asPng() }]).png().toBuffer();
    }
    await mkdir(this.cacheDir, { recursive: true });
    const tmp = `${path}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(tmp, output);
    await rename(tmp, path);
    return { path, mime: ext === 'jpg' ? 'image/jpeg' : 'image/png' };
  }
}
