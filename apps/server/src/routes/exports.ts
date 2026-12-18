import { createReadStream } from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../context.js';
import { clientIdOf } from '../http/clientId.js';
import { parseWith } from '../http/errors.js';
import { captureSnapshot } from '../export/snapshot.js';

const DocParams = z.object({ id: z.string().min(1).max(64) });
const JobParams = z.object({ id: z.string().regex(/^exp_[A-Za-z0-9]+$/) });
const ListQuery = z.object({ ids: z.string().max(4000) });

/** `<title>.pdf`, safe on every OS; non-ASCII kept via RFC 5987 `filename*`. */
export function contentDisposition(title: string): string {
  const printable = Array.from(title, (c) => (c.charCodeAt(0) < 32 ? ' ' : c)).join('');
  const base =
    printable
      .replace(/[\\/:*?"<>|]+/g, '-')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 120) || 'document';
  const ascii = base.replace(/[^\x20-\x7e]/g, '_').replace(/'/g, '');
  return `attachment; filename="${ascii}.pdf"; filename*=UTF-8''${encodeURIComponent(`${base}.pdf`)}`;
}

export function exportRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.post('/api/documents/:id/exports', async (req, reply) => {
    const { id } = parseWith(DocParams, req.params);
    const snapshot = captureSnapshot(ctx, id);
    const job = ctx.exports.enqueue(snapshot, clientIdOf(req));
    reply.code(202);
    return job;
  });

  app.get('/api/exports', async (req) => {
    const { ids } = parseWith(ListQuery, req.query);
    return ctx.exports.list(ids.split(',').filter(Boolean).slice(0, 100));
  });

  app.get('/api/exports/:id', async (req) => {
    const { id } = parseWith(JobParams, req.params);
    return ctx.exports.get(id);
  });

  app.get('/api/exports/:id/download', async (req, reply) => {
    const { id } = parseWith(JobParams, req.params);
    const job = ctx.exports.requireDone(id);
    reply.header('Content-Type', 'application/pdf');
    reply.header('Content-Disposition', contentDisposition(job.document_title));
    reply.header('Cache-Control', 'private, max-age=3600');
    return reply.send(createReadStream(ctx.exports.pdfPath(job.cache_key)));
  });
}
