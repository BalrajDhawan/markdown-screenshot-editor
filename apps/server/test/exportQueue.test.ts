import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { RenderBackend } from '../src/export/exportQueue.js';
import type { FromWorker, RenderRequest } from '../src/export/protocol.js';
import { exportCacheKey, type ExportSnapshot } from '../src/export/snapshot.js';
import { RateLimiter } from '../src/export/rateLimit.js';
import { contentDisposition } from '../src/routes/exports.js';
import { loadConfig } from '../src/config.js';
import { createTestApp } from './helpers.js';

/** In-memory worker: records requests; the test decides when each finishes. */
class FakeBackend implements RenderBackend {
  available = true;
  requests: RenderRequest[] = [];
  private messageListeners: ((m: FromWorker) => void)[] = [];
  private crashListeners: (() => void)[] = [];
  render(request: RenderRequest): boolean {
    if (!this.available) return false;
    this.requests.push(request);
    return true;
  }
  onMessage(listener: (m: FromWorker) => void): void {
    this.messageListeners.push(listener);
  }
  onCrash(listener: () => void): void {
    this.crashListeners.push(listener);
  }
  finish(request: RenderRequest): void {
    mkdirSync(request.outputPath.replace(/\/[^/]+$/, ''), { recursive: true });
    writeFileSync(request.outputPath, '%PDF-1.7 fake');
    this.emit({ type: 'done', jobId: request.jobId, pageCount: 1, bytes: 13 });
  }
  emit(message: FromWorker): void {
    this.messageListeners.forEach((l) => l(message));
  }
  crash(): void {
    this.crashListeners.forEach((l) => l());
  }
}

describe('export queue', () => {
  let t: Awaited<ReturnType<typeof createTestApp>>;
  let backend: FakeBackend;
  beforeEach(async () => {
    backend = new FakeBackend();
    t = await createTestApp(
      {
        export: {
          ...loadConfig().export,
          concurrency: 2,
          jobTimeoutMs: 1000,
          maxQueued: 5,
          rateBurst: 100,
          rateRefillPerSec: 10,
        },
      },
      { renderBackend: backend },
    );
    t.ctx.start();
  });
  afterEach(async () => t.close());

  async function newDoc(markdown: string) {
    return (
      await t.app.inject({ method: 'POST', url: '/api/documents', payload: { markdown } })
    ).json();
  }
  async function exportDoc(id: string, client = 'client-a') {
    return t.app.inject({
      method: 'POST',
      url: `/api/documents/${id}/exports`,
      headers: { 'x-client-id': client },
    });
  }
  const job = async (id: string) =>
    (await t.app.inject({ method: 'GET', url: `/api/exports/${id}` })).json();

  it('runs a job to completion and serves the PDF with a safe filename', async () => {
    const doc = await newDoc('# Quarterly: plan/review\n');
    const res = await exportDoc(doc.id);
    expect(res.statusCode).toBe(202);
    expect(res.json().status).toBe('running');
    backend.finish(backend.requests[0]!);
    const done = await job(res.json().id);
    expect(done).toMatchObject({
      status: 'done',
      progress: 1,
      downloadUrl: `/api/exports/${done.id}/download`,
    });
    const pdf = await t.app.inject({ method: 'GET', url: done.downloadUrl });
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(pdf.headers['content-disposition']).toContain('filename="Quarterly- plan-review.pdf"');
  });

  it('snapshots the document at trigger time', async () => {
    const doc = await newDoc('before\n');
    await exportDoc(doc.id);
    await t.app.inject({
      method: 'PUT',
      url: `/api/documents/${doc.id}`,
      payload: { markdown: 'after\n', baseRevision: 1 },
    });
    expect(backend.requests[0]!.snapshot.markdown).toBe('before\n');
  });

  it('coalesces concurrent identical exports onto one render and reuses the cache after', async () => {
    const doc = await newDoc('# Same\n');
    const a = (await exportDoc(doc.id)).json();
    const b = (await exportDoc(doc.id)).json();
    expect(backend.requests).toHaveLength(1);
    backend.finish(backend.requests[0]!);
    expect((await job(a.id)).status).toBe('done');
    expect((await job(b.id)).status).toBe('done');
    const c = (await exportDoc(doc.id)).json();
    expect(c).toMatchObject({ status: 'done', fromCache: true });
    expect(backend.requests).toHaveLength(1);
  });

  it('bounds concurrent renders and queues the rest in order', async () => {
    const docs = await Promise.all(['a', 'b', 'c', 'd'].map((x) => newDoc(`# ${x}\n`)));
    const jobs = [];
    for (const d of docs) jobs.push((await exportDoc(d.id)).json());
    expect(backend.requests).toHaveLength(2);
    expect(await job(jobs[2].id)).toMatchObject({ status: 'queued', queuePosition: 1 });
    backend.finish(backend.requests[0]!);
    expect(backend.requests).toHaveLength(3);
    expect(backend.requests[2]!.jobId).toBe(jobs[2].id);
  });

  it('retries a transient failure once, then reports the error', async () => {
    const doc = await newDoc('# Flaky\n');
    const created = (await exportDoc(doc.id)).json();
    backend.emit({ type: 'failed', jobId: created.id, error: 'Target closed', transient: true });
    expect(backend.requests).toHaveLength(2);
    backend.emit({ type: 'failed', jobId: created.id, error: 'Target closed', transient: true });
    expect(await job(created.id)).toMatchObject({ status: 'failed', error: 'Target closed' });
  });

  it('requeues in-flight jobs when the worker crashes', async () => {
    const doc = await newDoc('# Crash\n');
    const created = (await exportDoc(doc.id)).json();
    backend.available = false;
    backend.crash();
    expect((await job(created.id)).status).toBe('queued');
    backend.available = true;
    backend.emit({ type: 'ready' });
    expect(backend.requests).toHaveLength(2);
  });

  it('rejects with 429 when the queue is full', async () => {
    backend.available = false;
    const docs = await Promise.all([1, 2, 3, 4, 5, 6].map((n) => newDoc(`# ${n}\n`)));
    const codes = [];
    for (const d of docs) codes.push((await exportDoc(d.id)).statusCode);
    expect(codes).toEqual([202, 202, 202, 202, 202, 429]);
  });

  it('returns 410 when a finished PDF is no longer on disk', async () => {
    const doc = await newDoc('# Gone\n');
    const created = (await exportDoc(doc.id)).json();
    backend.finish(backend.requests[0]!);
    const { rmSync } = await import('node:fs');
    rmSync(backend.requests[0]!.outputPath);
    expect(existsSync(backend.requests[0]!.outputPath)).toBe(false);
    expect(
      (await t.app.inject({ method: 'GET', url: `/api/exports/${created.id}/download` }))
        .statusCode,
    ).toBe(410);
  });
});

describe('export cache key', () => {
  const base: ExportSnapshot = {
    documentId: 'doc_1',
    title: 'T',
    revision: 3,
    updatedAt: '2026-01-01T00:00:00.000Z',
    markdown: '# T\n',
    images: {
      img_aaaaaaaa: {
        assetSha: 'x',
        mime: 'image/png',
        width: 10,
        height: 10,
        edit: { crop: null, annotations: [] },
      },
    },
  };
  it('ignores revision and timestamps but not content, edits or pipeline', () => {
    const key = exportCacheKey(base, 'p1');
    expect(
      exportCacheKey({ ...base, revision: 9, updatedAt: '2027-01-01T00:00:00.000Z' }, 'p1'),
    ).toBe(key);
    expect(exportCacheKey({ ...base, markdown: '# T!\n' }, 'p1')).not.toBe(key);
    const edited = structuredClone(base);
    edited.images.img_aaaaaaaa!.edit.crop = { x: 0, y: 0, width: 5, height: 5 };
    expect(exportCacheKey(edited, 'p1')).not.toBe(key);
    expect(exportCacheKey(base, 'p2')).not.toBe(key);
  });
});

describe('rate limiter', () => {
  it('allows a burst, then refills over time', () => {
    let now = 0;
    const limiter = new RateLimiter(2, 1, () => now);
    expect([limiter.take('a'), limiter.take('a'), limiter.take('a')]).toEqual([0, 0, 1]);
    expect(limiter.take('b')).toBe(0);
    now = 1000;
    expect(limiter.take('a')).toBe(0);
  });
});

describe('download filename', () => {
  it('strips characters that are unsafe in filenames and keeps unicode in filename*', () => {
    expect(contentDisposition('Q3: "plan" / review')).toContain(
      'filename="Q3- -plan- - review.pdf"',
    );
    expect(contentDisposition('Résumé')).toContain("filename*=UTF-8''R%C3%A9sum%C3%A9.pdf");
    expect(contentDisposition('   ')).toContain('filename="document.pdf"');
  });
});
