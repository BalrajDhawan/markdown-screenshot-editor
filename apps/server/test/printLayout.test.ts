import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkPdf } from '../../../scripts/lib/pdfCheck.mjs';
import { captureSnapshot, exportCacheKey } from '../src/export/snapshot.js';
import { BrowserPool } from '../src/export/worker/browserPool.js';
import { renderPdf } from '../src/export/worker/renderPdf.js';
import { createTestApp } from './helpers.js';

/**
 * Page-break regressions beyond the samples: stacks of headings over a very
 * tall screenshot, headings before long code and tables, unbreakable strings.
 */
describe('print layout edge cases', () => {
  let t: Awaited<ReturnType<typeof createTestApp>>;
  const pool = new BrowserPool();
  const samples = join(import.meta.dirname, '../../../samples');
  let tallImage = '';

  beforeAll(async () => {
    t = await createTestApp();
    const bytes = readFileSync(
      join(samples, '03-checkout-visual-audit/images/checkout-fullpage-tall.png'),
    );
    tallImage = (await t.ctx.images.createFromBytes(bytes, null)).id;
  });
  afterAll(async () => {
    await pool.close();
    await t.close();
  });

  async function exportMarkdown(markdown: string) {
    const doc = t.ctx.documents.create({ markdown });
    const snapshot = captureSnapshot(t.ctx, doc.id);
    const settings = {
      assetsDir: join(t.ctx.config.dataDir, 'assets'),
      fontsDir: t.ctx.config.fontsDir,
      printCssPath: t.ctx.config.printCssPath,
      concurrency: 1,
      jobTimeoutMs: 60_000,
      maxDpi: 300,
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
    return checkPdf(result.bytes);
  }

  const longTitle =
    '# A deliberately long document title that certainly wraps onto a second line in print';

  it('keeps a tall screenshot on one page under a stack of headings', async () => {
    const report = await exportMarkdown(
      `${longTitle}\n\n## Overview\n\n### Desktop capture\n\n![tall](/api/images/${tallImage})\n\nAfter.\n`,
    );
    expect(report.splitImages).toEqual([]);
    expect(report.orphanedHeadings).toEqual([]);
  }, 60_000);

  it('starts a long code block under its heading instead of leaving a blank page', async () => {
    const code = Array.from(
      { length: 300 },
      (_, i) => `line ${i + 1}: const value${i} = compute(${i});`,
    ).join('\n');
    const report = await exportMarkdown(
      `${longTitle}\n\nIntro.\n\n## Listing\n\n\`\`\`ts\n${code}\n\`\`\`\n`,
    );
    expect(report.orphanedHeadings).toEqual([]);
    expect(report.pages[0]!.headings).toContain('Listing');
    expect(report.pages[0]!.text).toContain('line 10:');
  }, 60_000);

  it('starts a long table under its heading', async () => {
    const rows = Array.from({ length: 120 }, (_, i) => `| ${i} | value ${i} | note ${i} |`).join(
      '\n',
    );
    const report = await exportMarkdown(
      `# Table doc\n\nIntro.\n\n## Results\n\n| # | Value | Note |\n| - | - | - |\n${rows}\n`,
    );
    expect(report.orphanedHeadings).toEqual([]);
    expect(report.pages[0]!.headings).toContain('Results');
    expect(report.pages[0]!.text).toContain('value 5');
  }, 60_000);

  it('wraps long unbreakable strings instead of clipping them', async () => {
    const token = `eyJ${'A1b2C3d4'.repeat(40)}END`;
    const report = await exportMarkdown(`# Token\n\nToken: ${token}\n`);
    const text = report.pages
      .map((p) => p.text)
      .join('')
      .replace(/\s+/g, '');
    expect(text).toContain(token);
  }, 60_000);

  it('keeps a tall screenshot on one page under long CJK headings', async () => {
    const h1 = '# ' + '日本語の見出しはラテン文字の約二倍の幅があります'.repeat(3);
    const h2 = '## ' + '中文标题同样很宽需要更多的行'.repeat(6);
    const report = await exportMarkdown(
      `Intro.\n\n${h1}\n\n${h2}\n\n![tall](/api/images/${tallImage})\n`,
    );
    expect(report.splitImages).toEqual([]);
    expect(report.orphanedHeadings).toEqual([]);
  }, 60_000);

  it('wraps a long token inside a table cell instead of losing columns', async () => {
    const token = `tok_${'x9Y8'.repeat(30)}`;
    const report = await exportMarkdown(
      `# Table\n\n| col1 | col2 |\n| - | - |\n| ${token} | second column |\n`,
    );
    const text = report.pages
      .map((p) => p.text)
      .join('')
      .replace(/\s+/g, '');
    expect(text).toContain('second');
    expect(text).toContain('col2');
    expect(text).toContain(token);
  }, 60_000);

  it('never orphans headings that sit between many screenshots', async () => {
    const sections = Array.from(
      { length: 6 },
      (_, i) => `## Section ${i}\n\n### Detail ${i}\n\n![tall](/api/images/${tallImage})\n`,
    ).join('\n');
    const report = await exportMarkdown(`${longTitle}\n\n${sections}`);
    expect(report.splitImages).toEqual([]);
    expect(report.orphanedHeadings).toEqual([]);
  }, 90_000);
});
