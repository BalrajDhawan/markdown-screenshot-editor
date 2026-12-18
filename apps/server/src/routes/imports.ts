import { basename } from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../context.js';
import { AppError } from '../http/errors.js';

const MAX_FILES = 60;

/**
 * Import a markdown file together with the images it references. Relative image
 * paths (`./images/shot.png`) are matched to uploaded files by path, then by
 * file name, and turned into editable image records.
 */
export function importRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.post('/api/import', async (req, reply) => {
    if (!req.isMultipart())
      throw new AppError(415, 'unsupported_media_type', 'Expected a multipart upload.');
    let markdown: string | null = null;
    const files = new Map<string, Buffer>();
    let count = 0;
    for await (const part of req.files({
      limits: { files: MAX_FILES, fileSize: ctx.config.maxUploadBytes },
    })) {
      if (++count > MAX_FILES)
        throw new AppError(413, 'too_many_files', `Import at most ${MAX_FILES} files at once.`);
      const bytes = await part.toBuffer();
      if (part.file.truncated)
        throw new AppError(413, 'file_too_large', `“${part.filename}” is too large.`);
      const name = normalize(part.filename);
      if (/\.(md|markdown)$/i.test(name)) {
        if (markdown !== null)
          throw new AppError(400, 'bad_request', 'Import one markdown file at a time.');
        markdown = bytes.toString('utf8');
      } else {
        files.set(name, bytes);
      }
    }
    if (markdown === null)
      throw new AppError(400, 'bad_request', 'Choose a .md file (and the images it uses).');

    const doc = await ctx.imports.importMarkdown(markdown, async (relativePath) => {
      const path = normalize(relativePath);
      return files.get(path) ?? files.get(basename(path)) ?? findBySuffix(files, path);
    });
    ctx.versions.capture(doc.id, 'import');
    reply.code(201);
    return doc;
  });
}

function normalize(path: string): string {
  return path.replace(/\\/g, '/').replace(/^\.\//, '');
}

/** `images/a.png` matches an uploaded `docs/images/a.png` (folder uploads keep their prefix). */
function findBySuffix(files: Map<string, Buffer>, path: string): Buffer | null {
  for (const [name, bytes] of files) if (name.endsWith(`/${path}`)) return bytes;
  return null;
}
