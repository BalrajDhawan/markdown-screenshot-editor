import { existsSync } from 'node:fs';
import { join } from 'node:path';
import Fastify, { type FastifyInstance } from 'fastify';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import type { AppContext } from './context.js';
import { AppError } from './http/errors.js';
import { documentRoutes } from './routes/documents.js';
import { imageRoutes } from './routes/images.js';

export interface BuildAppOptions {
  logger?: boolean;
  /** Extra route modules (exports, versions) registered by the caller. */
  routes?: ((app: FastifyInstance, ctx: AppContext) => void)[];
}

export async function buildApp(
  ctx: AppContext,
  options: BuildAppOptions = {},
): Promise<FastifyInstance> {
  const app = Fastify({
    logger: options.logger ? { level: process.env.LOG_LEVEL ?? 'info' } : false,
    bodyLimit: 8 * 1024 * 1024,
  });

  await app.register(multipart, {
    limits: { fileSize: ctx.config.maxUploadBytes, files: 1, fields: 5 },
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof AppError) {
      return reply
        .code(error.statusCode)
        .send({ error: error.code, message: error.message, ...error.details });
    }
    const status = (error as { statusCode?: number }).statusCode;
    if (status && status >= 400 && status < 500) {
      return reply.code(status).send({ error: 'bad_request', message: (error as Error).message });
    }
    request.log.error(error);
    return reply
      .code(500)
      .send({ error: 'internal', message: 'Something went wrong on the server.' });
  });

  // Liveness for load balancers (Render health check): cheap, never touches the worker.
  const health = async () => ({ ok: true, uptimeSeconds: Math.round(process.uptime()) });
  app.get('/healthz', health);
  app.get('/api/health', health);
  documentRoutes(app, ctx);
  imageRoutes(app, ctx);
  for (const register of options.routes ?? []) register(app, ctx);

  registerSpa(app, ctx.config.webDistDir);
  return app;
}

/** In production the server also serves the built SPA, so the app is one process on one port. */
function registerSpa(app: FastifyInstance, distDir: string): void {
  const hasBuild = existsSync(join(distDir, 'index.html'));
  if (hasBuild) {
    void app.register(fastifyStatic, {
      root: distDir,
      index: 'index.html',
      cacheControl: false,
      // Hashed build assets never change; the HTML shell must always be revalidated.
      setHeaders: (reply, path) =>
        reply.header(
          'Cache-Control',
          path.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
        ),
    });
  }
  app.setNotFoundHandler((request, reply) => {
    if (request.url.startsWith('/api/') || request.method !== 'GET') {
      return reply.code(404).send({ error: 'not_found', message: 'Not found' });
    }
    if (!hasBuild) {
      return reply
        .code(503)
        .type('text/plain')
        .send('Web app not built. Run `npm run build` or use `npm run dev`.');
    }
    return reply.header('Cache-Control', 'no-cache').sendFile('index.html');
  });
}
