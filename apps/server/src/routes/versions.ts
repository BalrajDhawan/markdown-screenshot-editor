import { createReadStream } from 'node:fs';
import { basename, join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { CreateVersionSchema, FONT_FACES } from '@mse/shared';
import type { AppContext } from '../context.js';
import { notFound, parseWith } from '../http/errors.js';
import { buildPrintHtml } from '../export/printHtml.js';
import { printStylesheet } from '../export/printStylesheet.js';
import type { SnapshotImage } from '../export/snapshot.js';

const DocParams = z.object({ id: z.string().min(1).max(64) });
const VersionParams = z.object({ id: z.string().regex(/^ver_[A-Za-z0-9]+$/) });
const FontParams = z.object({ file: z.string().max(80) });
const FONT_FILES = new Set(FONT_FACES.map((f) => f.file));

export function versionRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.get('/api/documents/:id/versions', async (req) => {
    const { id } = parseWith(DocParams, req.params);
    return ctx.versions.list(id);
  });

  app.post('/api/documents/:id/versions', async (req, reply) => {
    const { id } = parseWith(DocParams, req.params);
    const { label, markdown } = parseWith(CreateVersionSchema, req.body ?? {});
    reply.code(201);
    return ctx.versions.capture(
      id,
      markdown === undefined ? 'manual' : 'conflict',
      label,
      markdown,
    );
  });

  app.post('/api/versions/:id/restore', async (req) => {
    const { id } = parseWith(VersionParams, req.params);
    return ctx.versions.restore(id);
  });

  /** Read-only rendering of a version, using the same pipeline as PDF export (screen styles). */
  app.get('/api/versions/:id/preview', async (req, reply) => {
    const { id } = parseWith(VersionParams, req.params);
    const row = ctx.versions.require(id);
    const images: Record<string, SnapshotImage> = {};
    for (const [imageId, image] of Object.entries(ctx.versions.imagesOf(row))) {
      const asset = ctx.assets.get(image.assetSha);
      if (asset)
        images[imageId] = {
          assetSha: asset.sha256,
          mime: asset.mime,
          width: asset.width,
          height: asset.height,
          edit: image.edit,
        };
    }
    const { html } = buildPrintHtml(
      {
        documentId: row.document_id,
        title: row.title,
        revision: 0,
        updatedAt: row.created_at,
        markdown: row.markdown,
        images,
      },
      {
        mode: 'preview',
        imageUrl: (_id, image) => `/api/assets/${image.assetSha}`,
        stylesheetUrl: '/api/print.css',
        highlightImageIds: ctx.versions.changedImageIds(row),
      },
    );
    reply.header('Cache-Control', 'private, max-age=3600');
    reply.header(
      'Content-Security-Policy',
      "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; script-src 'none'",
    );
    return reply.type('text/html; charset=utf-8').send(html);
  });

  app.get('/api/print.css', async (_req, reply) => {
    reply.header('Cache-Control', 'no-cache');
    return reply
      .type('text/css')
      .send(await printStylesheet(ctx.config.printCssPath, '/api/fonts/'));
  });

  app.get('/api/fonts/:file', async (req, reply) => {
    const { file } = parseWith(FontParams, req.params);
    if (!FONT_FILES.has(file)) throw notFound('Font');
    reply.header('Cache-Control', 'public, max-age=31536000, immutable');
    // The version preview is a sandboxed (opaque-origin) iframe; fonts need CORS there.
    reply.header('Access-Control-Allow-Origin', '*');
    return reply.type('font/ttf').send(createReadStream(join(ctx.config.fontsDir, basename(file))));
  });
}
