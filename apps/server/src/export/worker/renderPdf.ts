import { readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import type { Browser, Route } from 'playwright';
import { visibleRect } from '@mse/shared/render';
import { printStylesheet } from '../printStylesheet.js';
import { extensionForMime } from '../../images/assetStore.js';
import { prepareRaster } from '../../images/raster.js';
import { figureSizeMm, maxRasterWidth } from '../layout.js';
import { buildPrintHtml } from '../printHtml.js';
import type { ExportSnapshot } from '../snapshot.js';
import type { WorkerSettings } from '../protocol.js';
import { finalizePdf } from './finalizePdf.js';

const ORIGIN = 'https://print.local';
const FONT_FILE = /^[A-Za-z0-9-]+\.ttf$/;

interface Resource {
  body: Buffer;
  contentType: string;
}

/**
 * Render one snapshot to PDF bytes. Chromium loads the page from an in-memory
 * origin (no network, no API round trips) so output depends only on the snapshot.
 */
export async function renderPdf(
  browser: Browser,
  snapshot: ExportSnapshot,
  cacheKey: string,
  settings: WorkerSettings,
  onProgress: (fraction: number) => void,
  signal: AbortSignal,
): Promise<{ bytes: Uint8Array; pageCount: number }> {
  const { html, imageIds } = buildPrintHtml(snapshot, {
    mode: 'print',
    imageUrl: (id) => `/images/${id}`,
    stylesheetUrl: '/print.css',
  });
  const resources = new Map<string, Resource>();
  // Only images that actually render (the snapshot's id list is a cheap superset).
  for (const [i, id] of imageIds.entries()) {
    const image = snapshot.images[id];
    if (!image) continue;
    const view = visibleRect(image.edit, image);
    const display = figureSizeMm(view.width, view.height);
    const raster = await prepareRaster({
      path: join(
        settings.assetsDir,
        image.assetSha.slice(0, 2),
        `${image.assetSha}.${extensionForMime(image.mime)}`,
      ),
      mime: image.mime,
      image: { width: image.width, height: image.height },
      edit: image.edit,
      maxWidth: maxRasterWidth(display.width, settings.maxDpi),
    });
    resources.set(`/images/${id}`, { body: raster.buffer, contentType: raster.mime });
    onProgress(0.1 + (0.4 * (i + 1)) / Math.max(1, imageIds.length));
    if (signal.aborted) throw new Error('aborted');
  }

  resources.set('/', { body: Buffer.from(html), contentType: 'text/html; charset=utf-8' });
  resources.set('/print.css', {
    body: await printStylesheet(settings.printCssPath),
    contentType: 'text/css',
  });

  const context = await browser.newContext({
    viewport: { width: 794, height: 1123 },
    deviceScaleFactor: 1,
  });
  const abort = () => void context.close().catch(() => {});
  signal.addEventListener('abort', abort);
  try {
    const page = await context.newPage();
    await page.route('**/*', (route) => serve(route, resources, settings.fontsDir));
    await page.goto(`${ORIGIN}/`, { waitUntil: 'load' });
    onProgress(0.6);
    // Every font and image must be ready, or two exports could differ.
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all(Array.from(document.images, (img) => img.decode().catch(() => undefined)));
    });
    onProgress(0.7);
    const pdf = await page.pdf({
      preferCSSPageSize: true,
      printBackground: true,
      tagged: true,
      outline: true,
    });
    onProgress(0.9);
    return await finalizePdf(pdf, {
      title: snapshot.title,
      date: new Date(snapshot.updatedAt),
      documentKey: cacheKey,
    });
  } finally {
    signal.removeEventListener('abort', abort);
    await context.close().catch(() => {});
  }
}

async function serve(
  route: Route,
  resources: Map<string, Resource>,
  fontsDir: string,
): Promise<void> {
  const url = new URL(route.request().url());
  if (url.origin !== ORIGIN) return route.abort('blockedbyclient');
  const resource = resources.get(url.pathname);
  if (resource)
    return route.fulfill({ status: 200, body: resource.body, contentType: resource.contentType });
  if (url.pathname.startsWith('/fonts/')) {
    const name = basename(url.pathname);
    if (FONT_FILE.test(name)) {
      const body = await readFile(join(fontsDir, name)).catch(() => null);
      if (body) return route.fulfill({ status: 200, body, contentType: 'font/ttf' });
    }
  }
  return route.fulfill({ status: 404, body: '' });
}
