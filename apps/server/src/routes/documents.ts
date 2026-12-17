import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { CreateDocumentSchema, RenameDocumentSchema, SaveDocumentSchema } from '@mse/shared';
import type { AppContext } from '../context.js';
import { parseWith } from '../http/errors.js';

const IdParams = z.object({ id: z.string().min(1).max(64) });
const ListQuery = z.object({ q: z.string().max(200).optional() });

export function documentRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.get('/api/documents', async (req) => {
    const { q } = parseWith(ListQuery, req.query);
    return ctx.documents.list(q);
  });

  app.post('/api/documents', async (req, reply) => {
    const body = parseWith(CreateDocumentSchema, req.body ?? {});
    reply.code(201);
    return ctx.documents.create(body);
  });

  app.get('/api/documents/:id', async (req) => {
    const { id } = parseWith(IdParams, req.params);
    return ctx.documents.get(id);
  });

  app.put('/api/documents/:id', async (req) => {
    const { id } = parseWith(IdParams, req.params);
    const body = parseWith(SaveDocumentSchema, req.body);
    return ctx.documents.save(id, body.markdown, body.baseRevision);
  });

  app.patch('/api/documents/:id', async (req) => {
    const { id } = parseWith(IdParams, req.params);
    const { title } = parseWith(RenameDocumentSchema, req.body);
    return ctx.documents.rename(id, title);
  });

  app.delete('/api/documents/:id', async (req, reply) => {
    const { id } = parseWith(IdParams, req.params);
    ctx.documents.remove(id);
    reply.code(204);
  });

  app.post('/api/documents/:id/restore', async (req) => {
    const { id } = parseWith(IdParams, req.params);
    return ctx.documents.restore(id);
  });
}
