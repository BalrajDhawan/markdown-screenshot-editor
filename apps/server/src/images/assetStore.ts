import { createHash } from 'node:crypto';
import { mkdir, rename, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { AppError } from '../http/errors.js';
import type { AssetRepository, AssetRow } from '../db/images.js';
import { newId, nowIso } from '../ids.js';

const FORMATS: Record<string, { mime: string; ext: string }> = {
  png: { mime: 'image/png', ext: 'png' },
  jpeg: { mime: 'image/jpeg', ext: 'jpg' },
  webp: { mime: 'image/webp', ext: 'webp' },
  gif: { mime: 'image/gif', ext: 'gif' },
};

const MAX_EDGE = 20_000;

export function extensionForMime(mime: string): string {
  return Object.values(FORMATS).find((f) => f.mime === mime)?.ext ?? 'bin';
}

/**
 * Immutable original uploads, content-addressed by sha256. Storing the same
 * bytes twice is a no-op, so pasting one screenshot into many docs costs nothing.
 */
export class AssetStore {
  constructor(
    private readonly dir: string,
    private readonly repo: AssetRepository,
    /** Larger images are refused: exports decode them fully, which bounds memory per export. */
    private readonly maxPixels = 50_000_000,
  ) {}

  pathFor(asset: Pick<AssetRow, 'sha256' | 'mime'>): string {
    return join(
      this.dir,
      asset.sha256.slice(0, 2),
      `${asset.sha256}.${extensionForMime(asset.mime)}`,
    );
  }

  get(sha256: string): AssetRow | undefined {
    return this.repo.get(sha256);
  }

  async put(input: Buffer): Promise<AssetRow> {
    const bytes = await normalizeOrientation(input);
    const meta = await sharp(bytes, { limitInputPixels: false })
      .metadata()
      .catch(() => null);
    const format = meta?.format ? FORMATS[meta.format] : undefined;
    if (!meta || !format || !meta.width || !meta.height) {
      throw new AppError(
        415,
        'unsupported_image',
        'Unsupported image. Use PNG, JPEG, WebP or GIF.',
      );
    }
    if (meta.width * (meta.pageHeight ?? meta.height) > this.maxPixels) {
      const megapixels = Math.round(this.maxPixels / 1_000_000);
      throw new AppError(413, 'image_too_large', `Images can be at most ${megapixels} megapixels.`);
    }
    if (meta.width > MAX_EDGE || meta.height > MAX_EDGE) {
      throw new AppError(
        413,
        'image_too_large',
        `Images can be at most ${MAX_EDGE}px on each side.`,
      );
    }
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const existing = this.repo.get(sha256);
    if (existing) return existing;

    const row: AssetRow = {
      sha256,
      mime: format.mime,
      width: meta.width,
      height: meta.pageHeight ?? meta.height,
      byte_size: bytes.length,
      created_at: nowIso(),
    };
    const path = this.pathFor(row);
    if (!(await exists(path))) {
      await mkdir(join(this.dir, sha256.slice(0, 2)), { recursive: true });
      const tmp = `${path}.${newId('image')}.tmp`;
      await writeFile(tmp, bytes);
      await rename(tmp, path);
    }
    this.repo.insertIfMissing(row);
    return row;
  }
}

/** Bake EXIF rotation into pixels so width/height and annotation coordinates are unambiguous. */
async function normalizeOrientation(input: Buffer): Promise<Buffer> {
  const meta = await sharp(input)
    .metadata()
    .catch(() => null);
  if (!meta?.orientation || meta.orientation === 1) return input;
  return sharp(input).rotate().toBuffer();
}

async function exists(path: string): Promise<boolean> {
  return stat(path).then(
    () => true,
    () => false,
  );
}
