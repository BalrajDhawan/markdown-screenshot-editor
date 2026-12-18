import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { checkPdf } from '../scripts/lib/pdfCheck.mjs';
import { caretToEnd, openDocument } from './helpers';

test('exports in the background while typing, and the PDF passes the hard-case checks', async ({
  page,
}) => {
  await openDocument(page, 'Webhook Delivery');
  await caretToEnd(page.locator('.doc-prose h1'));
  await page.keyboard.type(' v2');

  await page.getByRole('button', { name: 'Export PDF' }).click();
  // Keep typing while the export runs: focus is back in the document.
  await page.keyboard.type(' (typed during export)');
  await expect(page.locator('.doc-prose h1')).toContainText('v2 (typed during export)');

  const row = page.locator('.export-row').first();
  await expect(row.getByRole('button', { name: 'Download' })).toBeVisible({ timeout: 60_000 });
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    row.getByRole('button', { name: 'Download' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('Webhook Delivery & Retry Architecture Runbook v2.pdf');

  const report = await checkPdf(await readFile((await download.path())!));
  expect(report.pageCount).toBeGreaterThanOrEqual(5);
  expect(report.pageCount).toBeLessThanOrEqual(10);
  expect(report.imageCount).toBe(4);
  expect(report.splitImages).toEqual([]);
  expect(report.orphanedHeadings).toEqual([]);
  const headings = report.pages.flatMap((p) => p.headings);
  expect(headings).toContain('Webhook Delivery & Retry Architecture Runbook v2');
  expect(headings.join(' ')).not.toContain('typed during export');
});

test('repeated exports of unchanged content are identical', async ({ page, request }) => {
  await openDocument(page, 'Setting Up SAML');
  const id = page.url().split('/d/')[1]!;
  const run = async () => {
    let job = await (await request.post(`/api/documents/${id}/exports`)).json();
    while (job.status === 'queued' || job.status === 'running') {
      await new Promise((r) => setTimeout(r, 300));
      job = await (await request.get(`/api/exports/${job.id}`)).json();
    }
    return Buffer.from(await (await request.get(job.downloadUrl)).body());
  };
  const [a, b] = [await run(), await run()];
  expect(a.equals(b)).toBe(true);
});
