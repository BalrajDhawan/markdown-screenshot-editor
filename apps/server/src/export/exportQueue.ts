import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { ExportJob } from '@mse/shared';
import type { ExportJobRepository, ExportJobRow } from '../db/exportJobs.js';
import { AppError, notFound } from '../http/errors.js';
import { newId, nowIso } from '../ids.js';
import type { FromWorker, RenderRequest } from './protocol.js';
import type { RateLimiter } from './rateLimit.js';
import { exportCacheKey, type ExportSnapshot } from './snapshot.js';

/** Where rendering happens. The real one is a child process; tests use a fake. */
export interface RenderBackend {
  readonly available: boolean;
  render(request: RenderRequest): boolean;
  onMessage(listener: (message: FromWorker) => void): void;
  onCrash(listener: () => void): void;
}

export interface ExportQueueOptions {
  repo: ExportJobRepository;
  backend: RenderBackend;
  cacheDir: string;
  /** Distinct renders in flight at once (also bounded inside the worker). */
  concurrency: number;
  maxActive: number;
  limiter: RateLimiter;
  /** Part of every cache key; changes when print CSS, fonts or renderer change. */
  pipelineFingerprint: string;
}

const MAX_ATTEMPTS = 2;

/**
 * Durable export queue (rows in SQLite: queued -> running -> done | failed).
 *
 * - Content-addressed cache: a finished PDF for the same cache key is reused.
 * - Coalescing: jobs for a key that is already rendering attach to that render.
 * - Transient failures (browser crash, timeout) are retried once.
 * - On startup, jobs interrupted by a restart are queued again.
 */
export class ExportQueue {
  /** cacheKey -> job ids waiting on that render (the first is the one sent to the worker). */
  private readonly renders = new Map<string, Set<string>>();
  private readonly lastProgress = new Map<string, number>();

  constructor(private readonly options: ExportQueueOptions) {
    options.backend.onMessage((message) => this.onMessage(message));
    options.backend.onCrash(() => this.onCrash());
  }

  start(): void {
    const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    this.options.repo.pruneFinishedBefore(weekAgo);
    this.options.repo.requeueInterrupted();
    this.pump();
  }

  pdfPath(cacheKey: string): string {
    return join(this.options.cacheDir, `${cacheKey}.pdf`);
  }

  enqueue(snapshot: ExportSnapshot, clientId: string): ExportJob {
    const wait = this.options.limiter.take(clientId);
    if (wait > 0) {
      throw new AppError(429, 'rate_limited', `Too many exports at once. Try again in ${wait}s.`, {
        retryAfter: wait,
      });
    }
    if (this.options.repo.countActive() >= this.options.maxActive) {
      throw new AppError(
        429,
        'queue_full',
        'The export queue is full right now. Try again in a minute.',
        { retryAfter: 30 },
      );
    }
    const cacheKey = exportCacheKey(snapshot, this.options.pipelineFingerprint);
    const now = nowIso();
    const row: ExportJobRow = {
      id: newId('exportJob'),
      document_id: snapshot.documentId,
      document_title: snapshot.title,
      revision: snapshot.revision,
      status: 'queued',
      progress: 0,
      error: null,
      cache_key: cacheKey,
      client_id: clientId,
      attempts: 0,
      from_cache: 0,
      snapshot_json: JSON.stringify(snapshot),
      created_at: now,
      started_at: null,
      finished_at: null,
    };
    this.options.repo.insert(row);
    this.pump();
    return this.get(row.id);
  }

  get(id: string): ExportJob {
    const row = this.options.repo.get(id);
    if (!row) throw notFound('Export');
    return this.toDto(row, this.queuePositions());
  }

  list(ids: readonly string[]): ExportJob[] {
    const positions = this.queuePositions();
    return this.options.repo.getMany(ids).map((row) => this.toDto(row, positions));
  }

  requireDone(id: string): ExportJobRow {
    const row = this.options.repo.get(id);
    if (!row) throw notFound('Export');
    if (row.status !== 'done')
      throw new AppError(409, 'not_ready', 'This export is not finished yet.');
    if (!existsSync(this.pdfPath(row.cache_key))) {
      throw new AppError(
        410,
        'expired',
        'This export is no longer available. Export the document again.',
      );
    }
    return row;
  }

  private pump(): void {
    const { repo, backend, concurrency } = this.options;
    for (const job of repo.queued()) {
      const attached = this.renders.get(job.cache_key);
      if (attached) {
        repo.markRunning(job.id, nowIso());
        attached.add(job.id);
        continue;
      }
      if (existsSync(this.pdfPath(job.cache_key))) {
        repo.markDone(job.id, nowIso(), true);
        continue;
      }
      if (this.renders.size >= concurrency || !backend.available) continue;
      const snapshot = JSON.parse(job.snapshot_json) as ExportSnapshot;
      const request: RenderRequest = {
        type: 'render',
        jobId: job.id,
        cacheKey: job.cache_key,
        snapshot,
        outputPath: this.pdfPath(job.cache_key),
      };
      if (!backend.render(request)) continue;
      repo.markRunning(job.id, nowIso());
      this.renders.set(job.cache_key, new Set([job.id]));
    }
  }

  private findRender(jobId: string): [string, Set<string>] | undefined {
    for (const entry of this.renders) if (entry[1].has(jobId)) return entry;
    return undefined;
  }

  private onMessage(message: FromWorker): void {
    if (message.type === 'ready') return this.pump();
    const render = this.findRender(message.jobId);
    if (!render) return;
    const [cacheKey, jobs] = render;
    const { repo } = this.options;

    if (message.type === 'progress') {
      // Throttle writes: progress is cosmetic.
      const last = this.lastProgress.get(cacheKey) ?? 0;
      if (message.progress - last < 0.05) return;
      this.lastProgress.set(cacheKey, message.progress);
      for (const id of jobs) repo.setProgress(id, message.progress);
      return;
    }

    this.renders.delete(cacheKey);
    this.lastProgress.delete(cacheKey);
    const finishedAt = nowIso();
    if (message.type === 'done') {
      for (const id of jobs) repo.markDone(id, finishedAt, false);
    } else {
      this.fail(jobs, message.error, message.transient);
    }
    this.pump();
  }

  /** The worker died: every in-flight render failed transiently. */
  private onCrash(): void {
    for (const [cacheKey, jobs] of this.renders) {
      this.renders.delete(cacheKey);
      this.fail(jobs, 'The export worker stopped unexpectedly.', true);
    }
    this.lastProgress.clear();
  }

  private fail(jobs: Set<string>, error: string, transient: boolean): void {
    const { repo } = this.options;
    for (const id of jobs) {
      const row = repo.get(id);
      if (row && transient && row.attempts < MAX_ATTEMPTS) repo.requeue(id);
      else repo.markFailed(id, error, nowIso());
    }
  }

  private queuePositions(): Map<string, number> {
    return new Map(this.options.repo.queued().map((row, index) => [row.id, index + 1]));
  }

  private toDto(row: ExportJobRow, positions: Map<string, number>): ExportJob {
    return {
      id: row.id,
      documentId: row.document_id,
      documentTitle: row.document_title,
      revision: row.revision,
      status: row.status,
      progress: row.progress,
      error: row.error,
      fromCache: row.from_cache === 1,
      createdAt: row.created_at,
      finishedAt: row.finished_at,
      downloadUrl: row.status === 'done' ? `/api/exports/${row.id}/download` : null,
      queuePosition: positions.get(row.id) ?? null,
    };
  }
}
