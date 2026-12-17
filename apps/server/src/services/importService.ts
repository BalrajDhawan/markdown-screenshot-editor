import { readdir, readFile, realpath } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import type { DocumentDetail } from '@mse/shared';
import {
  imageIdFromSrc,
  imageSrc,
  normalizeMarkdown,
  rewriteImageUrls,
} from '@mse/shared/markdown';
import { newId } from '../ids.js';
import type { DocumentService } from './documentService.js';
import type { ImageService } from './imageService.js';

/** Resolves a relative image path from imported markdown to its bytes, or null. */
export type ImageResolver = (relativePath: string) => Promise<Buffer | null>;

export class ImportService {
  constructor(
    private readonly documents: DocumentService,
    private readonly images: ImageService,
  ) {}

  /**
   * Import markdown, turning relative image references into image records so
   * they become editable screenshots. Unresolvable references are left as-is.
   */
  async importMarkdown(
    markdown: string,
    resolveImage: ImageResolver,
    title?: string,
  ): Promise<DocumentDetail> {
    const documentId = newId('document');
    const rewritten = await rewriteImageUrls(markdown, async (url) => {
      if (!isRelativePath(url)) return null;
      const bytes = await resolveImage(decodeURI(url.split(/[?#]/)[0]!));
      if (!bytes) return null;
      const record = await this.images.createFromBytes(bytes, documentId).catch(() => null);
      return record ? imageSrc(record.id) : null;
    });
    return this.documents.create({ id: documentId, markdown: normalizeMarkdown(rewritten), title });
  }

  /** Import every `<dir>/document.md` under `samplesDir` (first boot). Returns the new documents. */
  async importSamples(samplesDir: string): Promise<DocumentDetail[]> {
    const entries = await readdir(samplesDir, { withFileTypes: true }).catch(() => []);
    const dirs = entries
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .sort()
      .reverse();
    const imported: DocumentDetail[] = [];
    // Reverse order so the first sample ends up most recently updated (top of the list).
    for (const name of dirs) {
      const dir = join(samplesDir, name);
      const markdown = await readFile(join(dir, 'document.md'), 'utf8').catch(() => null);
      if (markdown === null) continue;
      imported.push(await this.importMarkdown(markdown, directoryResolver(dir)));
    }
    return imported;
  }
}

function isRelativePath(url: string): boolean {
  return (
    !/^[a-z][a-z0-9+.-]*:/i.test(url) &&
    !url.startsWith('/') &&
    !url.startsWith('#') &&
    !imageIdFromSrc(url)
  );
}

/** Reads files relative to `root`, refusing anything that escapes it. */
export function directoryResolver(root: string): ImageResolver {
  return async (relativePath) => {
    const target = resolve(root, relativePath);
    const rel = relative(root, target);
    if (rel.startsWith('..') || isAbsolute(rel)) return null;
    try {
      const real = await realpath(target);
      const realRoot = await realpath(root);
      if (relative(realRoot, real).startsWith('..') || dirname(real) === real) return null;
      return await readFile(real);
    } catch {
      return null;
    }
  };
}
