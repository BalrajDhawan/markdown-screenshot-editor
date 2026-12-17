import type { VersionReason } from '@mse/shared';
import type { Db } from './connection.js';

export interface VersionRow {
  id: string;
  document_id: string;
  created_at: string;
  reason: VersionReason;
  label: string | null;
  title: string;
  snapshot_hash: string;
  markdown: string;
  images_json: string;
  word_count: number;
  image_count: number;
  summary_json: string;
}

export class VersionRepository {
  constructor(private readonly db: Db) {}

  insert(row: VersionRow): void {
    this.db
      .prepare(
        `INSERT INTO versions (id, document_id, created_at, reason, label, title, snapshot_hash, markdown,
           images_json, word_count, image_count, summary_json)
         VALUES (@id, @document_id, @created_at, @reason, @label, @title, @snapshot_hash, @markdown,
           @images_json, @word_count, @image_count, @summary_json)`,
      )
      .run(row);
  }

  get(id: string): VersionRow | undefined {
    return this.db.prepare('SELECT * FROM versions WHERE id = ?').get(id) as VersionRow | undefined;
  }

  latest(documentId: string): VersionRow | undefined {
    return this.db
      .prepare(
        'SELECT * FROM versions WHERE document_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1',
      )
      .get(documentId) as VersionRow | undefined;
  }

  list(documentId: string, limit = 200): VersionRow[] {
    return this.db
      .prepare(
        'SELECT * FROM versions WHERE document_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?',
      )
      .all(documentId, limit) as VersionRow[];
  }

  setLabel(id: string, label: string, reason: VersionReason): void {
    this.db
      .prepare('UPDATE versions SET label = ?, reason = ? WHERE id = ?')
      .run(label, reason, id);
  }

  /** Automatic versions older than `before`, oldest first. */
  autoVersionsBefore(documentId: string, before: string): Pick<VersionRow, 'id' | 'created_at'>[] {
    return this.db
      .prepare(
        `SELECT id, created_at FROM versions WHERE document_id = ? AND reason = 'auto' AND created_at < ? ORDER BY created_at`,
      )
      .all(documentId, before) as Pick<VersionRow, 'id' | 'created_at'>[];
  }

  deleteMany(ids: readonly string[]): void {
    if (!ids.length) return;
    this.db
      .prepare(`DELETE FROM versions WHERE id IN (${ids.map(() => '?').join(',')})`)
      .run(...ids);
  }
}
