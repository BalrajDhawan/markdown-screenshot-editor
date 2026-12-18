import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { FONT_FACES, stableStringify, type ImageEdit } from '@mse/shared';
import { scanImageIds } from '@mse/shared/markdown';
import { RENDERER_VERSION } from '@mse/shared/render';
import type { AppContext } from '../context.js';
import { parseEdit } from '../services/imageService.js';

/**
 * Everything needed to render a document, frozen at the moment the user clicked
 * Export. The user keeps editing; the PDF reflects exactly this state.
 */
export interface ExportSnapshot {
  documentId: string;
  title: string;
  revision: number;
  updatedAt: string;
  markdown: string;
  images: Record<string, SnapshotImage>;
}

export interface SnapshotImage {
  assetSha: string;
  mime: string;
  width: number;
  height: number;
  edit: ImageEdit;
}

/**
 * Bump when print HTML generation or PDF post-processing code changes. Changes
 * to print.css and the font list are picked up automatically (see pipelineFingerprint).
 */
export const EXPORT_PIPELINE_VERSION = 8;

export function captureSnapshot(ctx: AppContext, documentId: string): ExportSnapshot {
  const doc = ctx.documents.require(documentId);
  // Deliberately cheap: this runs on the API event loop for every export request.
  const markdown = doc.markdown;
  const ids = scanImageIds(markdown);
  const images: Record<string, SnapshotImage> = {};
  for (const id of ids) {
    const row = ctx.images.find(id);
    if (!row) continue;
    images[id] = {
      assetSha: row.asset_sha256,
      mime: row.mime,
      width: row.width,
      height: row.height,
      edit: parseEdit(row.edit_json),
    };
  }
  return {
    documentId,
    title: doc.title,
    revision: doc.revision,
    updatedAt: doc.updated_at,
    markdown,
    images,
  };
}

/**
 * Content address of the output: same content and same pipeline always means
 * the same PDF, so repeated exports are instant and identical. Revision and
 * timestamps are excluded; image ids are included because they appear in the markdown.
 */
export function exportCacheKey(snapshot: ExportSnapshot, pipelineFingerprint: string): string {
  const images = Object.entries(snapshot.images).map(
    ([id, img]) => [id, img.assetSha, img.edit] as const,
  );
  return createHash('sha256')
    .update(
      stableStringify({
        pipeline: pipelineFingerprint,
        title: snapshot.title,
        markdown: snapshot.markdown,
        images,
      }),
    )
    .digest('hex');
}

/**
 * Identifies everything about the pipeline that affects output, besides the
 * content: code versions, fonts, the print stylesheet and output settings.
 */
export function pipelineFingerprint(printCssPath: string, settings: { maxDpi: number }): string {
  return createHash('sha256')
    .update(
      stableStringify({
        v: EXPORT_PIPELINE_VERSION,
        renderer: RENDERER_VERSION,
        fonts: FONT_FACES,
        settings,
      }),
    )
    .update(readFileSync(printCssPath))
    .digest('hex')
    .slice(0, 16);
}
