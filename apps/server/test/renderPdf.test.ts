import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkPdf } from '../../../scripts/lib/pdfCheck.mjs';
import { captureSnapshot, exportCacheKey } from '../src/export/snapshot.js';
import { BrowserPool } from '../src/export/worker/browserPool.js';
import { renderPdf } from '../src/export/worker/renderPdf.js';
import { directoryResolver } from '../src/services/importService.js';
import { createTestApp } from './helpers.js';

/**
 * End-to-end check of the real pipeline (Chromium included) on the sample
 * documents: deterministic bytes, no split screenshots, no orphaned headings,
 * every screenshot embedded once, text extractable.
 */
describe('PDF rendering of the sample documents', () => {
  let t: Awaited<ReturnType<typeof createTestApp>>;
  const pool = new BrowserPool();
  const samplesDir = join(import.meta.dirname, '../../../samples');

  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(async () => {
    await pool.close();
    await t.close();
  });

  const render = async (documentId: string) => {
    const snapshot = captureSnapshot(t.ctx, documentId);
    const settings = {
      assetsDir: join(t.ctx.config.dataDir, 'assets'),
      fontsDir: t.ctx.config.fontsDir,
      printCssPath: t.ctx.config.printCssPath,
      concurrency: 1,
      jobTimeoutMs: 60_000,
      maxDpi: 600,
      browserIdleMs: 0,
      imageThreads: 0,
    };
    const result = await renderPdf(
      await pool.get(),
      snapshot,
      exportCacheKey(snapshot, 'test'),
      settings,
      () => {},
      new AbortController().signal,
    );
    return { snapshot, ...result };
  };

  it.each(readdirSync(samplesDir))(
    '%s',
    async (name) => {
      const { readFile } = await import('node:fs/promises');
      const markdown = await readFile(join(samplesDir, name, 'document.md'), 'utf8');
      const doc = await t.ctx.imports.importMarkdown(
        markdown,
        directoryResolver(join(samplesDir, name)),
      );

      const first = await render(doc.id);
      const second = await render(doc.id);
      expect(Buffer.from(second.bytes).equals(Buffer.from(first.bytes))).toBe(true);

      const report = await checkPdf(first.bytes);
      expect(report.splitImages).toEqual([]);
      expect(report.orphanedHeadings).toEqual([]);
      expect(report.imageCount).toBe(Object.keys(first.snapshot.images).length);
      expect(report.pages.reduce((n, p) => n + p.textLength, 0)).toBeGreaterThan(1500);
      expect(report.pages.flatMap((p) => p.headings)).toContain(doc.title);
    },
    60_000,
  );
});
