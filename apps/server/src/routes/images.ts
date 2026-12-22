import { createReadStream } from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { SaveImageEditSchema } from '@mse/shared';
import type { AppContext } from '../context.js';
import { AppError, notFound, parseWith } from '../http/errors.js';
import { parseEdit } from '../services/imageService.js';

const IdParams = z.object({ id: z.string().regex(/^img_[A-Za-z0-9_-]{6,40}$/) });
const ShaParams = z.object({ sha: z.string().regex(/^[a-f0-9]{64}$/) });
const DocumentRef = z.object({ documentId: z.string().max(64).nullish() });

export function imageRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.post('/api/images', async (req, reply) => {
    if (!req.isMultipart())
      throw new AppError(415, 'unsupported_media_type', 'Expected a multipart upload.');
    const file = await req.file();
    if (!file) throw new AppError(400, 'bad_request', 'No file in upload.');
    const bytes = await file.toBuffer().catch((err: unknown) => {
      if (err instanceof Error && err.message.includes('limit')) {
        throw new AppError(
          413,
          'file_too_large',
          `Images can be at most ${ctx.config.maxUploadBytes / 1024 / 1024} MB.`,
        );
      }
      throw err;
    });
    if (file.file.truncated) {
      throw new AppError(
        413,
        'file_too_large',
        `Images can be at most ${ctx.config.maxUploadBytes / 1024 / 1024} MB.`,
      );
    }
    const documentId =
      typeof file.fields.documentId === 'object' && 'value' in file.fields.documentId
        ? String(file.fields.documentId.value)
        : null;
    reply.code(201);
    return ctx.images.createFromBytes(bytes, documentId);
  });

  /** Flattened rendering so `![](/api/images/...)` is meaningful outside the app. */
  app.get('/api/images/:id', async (req, reply) => {
    const { id } = parseWith(IdParams, req.params);
    const row = ctx.images.require(id);
    const etag = `"${row.id}-${row.edit_rev}"`;
    reply.header('ETag', etag).header('Cache-Control', 'no-cache');
    if (req.headers['if-none-match'] === etag) return reply.code(304).send();
    const asset = { sha256: row.asset_sha256, mime: row.mime };
    const result = await ctx.flattener.flatten({
      assetPath: ctx.assets.pathFor(asset),
      assetSha: row.asset_sha256,
      mime: row.mime,
      image: { width: row.width, height: row.height },
      edit: parseEdit(row.edit_json),
    });
    return reply.type(result.mime).send(createReadStream(result.path));
  });

  app.get('/api/images/:id/meta', async (req) => {
    const { id } = parseWith(IdParams, req.params);
    return ctx.images.get(id);
  });

  app.get('/api/images/:id/history', async (req) => {
    const { id } = parseWith(IdParams, req.params);
    return { entries: ctx.images.history(id) };
  });

  app.put('/api/images/:id/edit', async (req) => {
    const { id } = parseWith(IdParams, req.params);
    const body = parseWith(SaveImageEditSchema.extend(DocumentRef.shape), req.body);
    return ctx.images.saveEdit(id, body.edit, body.baseEditRev, body.documentId ?? null);
  });

  app.post('/api/images/:id/duplicate', async (req, reply) => {
    const { id } = parseWith(IdParams, req.params);
    const { documentId } = parseWith(DocumentRef, req.body ?? {});
    reply.code(201);
    return ctx.images.duplicate(id, documentId ?? null);
  });

  app.get('/api/assets/:sha', async (req, reply) => {
    const { sha } = parseWith(ShaParams, req.params);
    const asset = ctx.assets.get(sha);
    if (!asset) throw notFound('Asset');
    reply.header('Cache-Control', 'public, max-age=31536000, immutable');
    return reply.type(asset.mime).send(createReadStream(ctx.assets.pathFor(asset)));
  });
}
