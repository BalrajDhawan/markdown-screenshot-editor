/**
 * Export worker process. Runs Chromium, image preparation and PDF
 * post-processing away from the API process, so exports can never block or
 * crash the editor's API. Receives render requests over IPC.
 */
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import sharp from 'sharp';
import type { FromWorker, ToWorker, WorkerSettings } from '../protocol.js';
import { BrowserPool, Semaphore } from './browserPool.js';
import { renderPdf } from './renderPdf.js';

const settings = JSON.parse(process.env.EXPORT_WORKER_SETTINGS ?? '{}') as WorkerSettings;
const pool = new BrowserPool(settings.browserIdleMs);
// Rasters are prepared once per export; libvips' operation cache would only hold memory.
sharp.cache(false);
if (settings.imageThreads > 0) sharp.concurrency(settings.imageThreads);
const pages = new Semaphore(Math.max(1, settings.concurrency));

function send(message: FromWorker): void {
  process.send?.(message);
}

const TRANSIENT =
  /Target (page, context or browser )?closed|Browser has been closed|browser has disconnected|crash|timed out|aborted|ECONNRESET|Navigation failed/i;

async function handle(request: Extract<ToWorker, { type: 'render' }>): Promise<void> {
  const { jobId } = request;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), settings.jobTimeoutMs);
  try {
    await pages.run(async () => {
      send({ type: 'progress', jobId, progress: 0.05 });
      const result = await pool.use((browser) =>
        renderPdf(
          browser,
          request.snapshot,
          request.cacheKey,
          settings,
          (progress) => send({ type: 'progress', jobId, progress }),
          controller.signal,
        ),
      );
      await mkdir(dirname(request.outputPath), { recursive: true });
      const tmp = `${request.outputPath}.${process.pid}.${jobId}.tmp`;
      await writeFile(tmp, result.bytes);
      await rename(tmp, request.outputPath);
      send({ type: 'done', jobId, pageCount: result.pageCount, bytes: result.bytes.length });
    });
  } catch (err) {
    const message = controller.signal.aborted
      ? `Export timed out after ${settings.jobTimeoutMs / 1000}s`
      : (err as Error).message;
    send({
      type: 'failed',
      jobId,
      error: message.split('\n')[0]!.slice(0, 300),
      transient: controller.signal.aborted || TRANSIENT.test(message),
    });
  } finally {
    clearTimeout(timer);
  }
}

process.on('message', (message: ToWorker) => {
  if (message.type === 'render') void handle(message);
  if (message.type === 'shutdown') void pool.close().finally(() => process.exit(0));
});
process.on('disconnect', () => void pool.close().finally(() => process.exit(0)));

send({ type: 'ready' });
