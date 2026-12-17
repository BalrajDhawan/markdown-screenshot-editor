import type { ExportStatus } from '@mse/shared';
import type { Db } from './connection.js';

export interface ExportJobRow {
  id: string;
  document_id: string;
  document_title: string;
  revision: number;
  status: ExportStatus;
  progress: number;
  error: string | null;
  cache_key: string;
  client_id: string;
  attempts: number;
  from_cache: number;
  snapshot_json: string;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
}

export class ExportJobRepository {
  constructor(private readonly db: Db) {}

  insert(row: ExportJobRow): void {
    this.db
      .prepare(
        `INSERT INTO export_jobs (id, document_id, document_title, revision, status, progress, error, cache_key,
           client_id, attempts, from_cache, snapshot_json, created_at, started_at, finished_at)
         VALUES (@id, @document_id, @document_title, @revision, @status, @progress, @error, @cache_key,
           @client_id, @attempts, @from_cache, @snapshot_json, @created_at, @started_at, @finished_at)`,
      )
      .run(row);
  }

  get(id: string): ExportJobRow | undefined {
    return this.db.prepare('SELECT * FROM export_jobs WHERE id = ?').get(id) as
      ExportJobRow | undefined;
  }

  getMany(ids: readonly string[]): ExportJobRow[] {
    if (!ids.length) return [];
    return this.db
      .prepare(`SELECT * FROM export_jobs WHERE id IN (${ids.map(() => '?').join(',')})`)
      .all(...ids) as ExportJobRow[];
  }

  /** Oldest queued jobs first. */
  queued(): ExportJobRow[] {
    return this.db
      .prepare(`SELECT * FROM export_jobs WHERE status = 'queued' ORDER BY created_at, rowid`)
      .all() as ExportJobRow[];
  }

  countActive(): number {
    return (
      this.db
        .prepare(`SELECT COUNT(*) AS n FROM export_jobs WHERE status IN ('queued', 'running')`)
        .get() as { n: number }
    ).n;
  }

  markRunning(id: string, startedAt: string): void {
    this.db
      .prepare(
        `UPDATE export_jobs SET status = 'running', started_at = ?, attempts = attempts + 1, error = NULL WHERE id = ?`,
      )
      .run(startedAt, id);
  }

  setProgress(id: string, progress: number): void {
    this.db
      .prepare(`UPDATE export_jobs SET progress = ? WHERE id = ? AND status = 'running'`)
      .run(progress, id);
  }

  markDone(id: string, finishedAt: string, fromCache: boolean): void {
    this.db
      .prepare(
        `UPDATE export_jobs SET status = 'done', progress = 1, error = NULL, from_cache = ?, finished_at = ? WHERE id = ?`,
      )
      .run(fromCache ? 1 : 0, finishedAt, id);
  }

  markFailed(id: string, error: string, finishedAt: string): void {
    this.db
      .prepare(`UPDATE export_jobs SET status = 'failed', error = ?, finished_at = ? WHERE id = ?`)
      .run(error, finishedAt, id);
  }

  requeue(id: string): void {
    this.db.prepare(`UPDATE export_jobs SET status = 'queued', progress = 0 WHERE id = ?`).run(id);
  }

  /** Finished jobs older than `cutoffIso` (their snapshots are no longer needed). */
  pruneFinishedBefore(cutoffIso: string): number {
    return this.db
      .prepare(`DELETE FROM export_jobs WHERE status IN ('done', 'failed') AND created_at < ?`)
      .run(cutoffIso).changes;
  }

  /** After a restart nothing is running any more: put interrupted jobs back in the queue. */
  requeueInterrupted(): number {
    return this.db
      .prepare(`UPDATE export_jobs SET status = 'queued', progress = 0 WHERE status = 'running'`)
      .run().changes;
  }
}
