#!/usr/bin/env node
/**
 * Regenerates the screenshots in docs/images from a fresh server.
 * Requires `npm run build`. Poppler (pdftoppm) is used for the PDF preview if present.
 */
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';

const PORT = 3477;
const BASE = `http://127.0.0.1:${PORT}`;
const OUT = 'docs/images';
const dataDir = mkdtempSync(join(tmpdir(), 'mse-shots-'));
mkdirSync(OUT, { recursive: true });

const server = spawn(process.execPath, ['apps/server/dist/index.js'], {
  env: {
    ...process.env,
    PORT: String(PORT),
    HOST: '127.0.0.1',
    DATA_DIR: dataDir,
    VERSION_IDLE_MS: '800',
    LOG_LEVEL: 'warn',
  },
  stdio: 'inherit',
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
for (
  let i = 0;
  i < 100 &&
  !(await fetch(`${BASE}/api/health`).then(
    (r) => r.ok,
    () => false,
  ));
  i++
)
  await sleep(200);

const browser = await chromium.launch();
const page = await browser.newPage({
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 2,
});
const shot = (name) => page.screenshot({ path: `${OUT}/${name}.png` });

try {
  // 1. Editor
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.locator('.doc-row-link', { hasText: 'Checkout Flow' }).click();
  await page.waitForSelector('.doc-image-svg');
  await sleep(600);
  await shot('editor');

  // 2. Screenshot editor with redaction and callouts, saved in two steps so the
  //    History list has entries.
  const billing = page.locator('.doc-image-button').last();
  const openEditor = async () => {
    await billing.scrollIntoViewIfNeeded();
    await billing.click();
    await page.waitForSelector('.shot-canvas');
    await page.waitForSelector('.shot-history-item');
    await sleep(200);
  };
  const saveEditor = async () => {
    await page.keyboard.press('Control+s');
    await page.waitForSelector('.shot-overlay', { state: 'detached' });
  };
  let box;
  const at = (fx, fy) => [box.x + box.width * fx, box.y + box.height * fy];
  const drag = async (key, a, b) => {
    await page.keyboard.press(key);
    await page.mouse.move(...at(...a));
    await page.mouse.down();
    await page.mouse.move(...at(...b), { steps: 8 });
    await page.mouse.up();
  };
  await openEditor();
  box = await page.locator('.shot-interaction').boundingBox();
  await drag('b', [0.135, 0.235], [0.43, 0.345]);
  await drag('b', [0.135, 0.42], [0.43, 0.48]);
  await drag('b', [0.135, 0.71], [0.33, 0.75]);
  await saveEditor();
  await openEditor();
  box = await page.locator('.shot-interaction').boundingBox();
  await drag('r', [0.6, 0.585], [0.97, 0.66]);
  await drag('a', [0.5, 0.8], [0.6, 0.66]);
  await page.keyboard.press('t');
  await page.mouse.click(...at(0.36, 0.81));
  await page.keyboard.type('Credit applied');
  await page.keyboard.press('Escape');
  await page.keyboard.press('v');
  await page.locator('[data-hit]').nth(3).click();
  await sleep(300);
  await shot('screenshot-editor');
  await saveEditor();

  // 2b. Previewing an earlier saved state from the History list
  await openEditor();
  await page.locator('.shot-history-item').nth(1).click();
  await page.waitForSelector('.shot-preview-bar');
  await sleep(300);
  await shot('screenshot-history');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.shot-overlay', { state: 'detached' });

  // 3. Export tray (one ready, one running)
  await page.getByRole('button', { name: 'Export PDF' }).click();
  await page.waitForSelector('.export-row.is-done', { timeout: 60_000 });
  await page.locator('.doc-row-link', { hasText: 'Webhook' }).click();
  await page.waitForSelector('.doc-prose h1');
  await page.getByRole('button', { name: 'Export PDF' }).click();
  await page
    .waitForSelector('.export-row.is-running, .export-row.is-queued', { timeout: 5000 })
    .catch(() => {});
  await shot('export-tray');
  await page.waitForSelector('.export-row.is-done >> nth=1', { timeout: 60_000 });

  // 4. History with a preview
  await page.locator('.doc-row-link', { hasText: 'Checkout Flow' }).click();
  await page.waitForSelector('.doc-prose h1');
  await page.getByRole('button', { name: 'History' }).click();
  await page.waitForSelector('.history-item');
  // The latest screenshot save: labelled with the image and the change, highlighted in the preview.
  await page
    .locator('.history-item', { has: page.locator('.history-item-title', { hasText: /: / }) })
    .first()
    .click();
  await page.waitForSelector('.version-preview-frame');
  await sleep(1200);
  await shot('history');

  // 5. Exported PDF pages
  const docs = await (await fetch(`${BASE}/api/documents`)).json();
  const checkout = docs.find((d) => d.title.startsWith('Checkout'));
  let job = await (
    await fetch(`${BASE}/api/documents/${checkout.id}/exports`, { method: 'POST' })
  ).json();
  while (job.status === 'queued' || job.status === 'running') {
    await sleep(300);
    job = await (await fetch(`${BASE}/api/exports/${job.id}`)).json();
  }
  const pdfPath = join(dataDir, 'checkout.pdf');
  writeFileSync(
    pdfPath,
    Buffer.from(await (await fetch(`${BASE}${job.downloadUrl}`)).arrayBuffer()),
  );
  try {
    execFileSync('pdftoppm', ['-r', '60', '-png', pdfPath, join(dataDir, 'page')]);
    execFileSync('montage', [
      join(dataDir, 'page-*.png'),
      '-tile',
      'x1',
      '-geometry',
      '+12+12',
      '-background',
      '#F3ECE0',
      `${OUT}/pdf-pages.png`,
    ]);
  } catch {
    console.warn('pdftoppm/montage not available: skipped pdf-pages.png');
  }
  console.log(`Screenshots written to ${OUT}/`);
} finally {
  await browser.close();
  server.kill('SIGTERM');
  setTimeout(() => rmSync(dataDir, { recursive: true, force: true }), 500);
}
