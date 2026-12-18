import { EMPTY_EDIT, ImageEditSchema, summarizeEdit } from '@mse/shared';
import type { Db } from './connection.js';

/** SQL to execute, or a function for steps that need application logic (backfills). */
export type Migration = string | ((db: Db) => void);

/**
 * Ordered migrations. Each entry runs once, in a transaction; `PRAGMA user_version`
 * records progress. Append new migrations; never edit a released one.
 */
export const migrations: Migration[] = [
  `
  CREATE TABLE documents (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    title_is_custom INTEGER NOT NULL DEFAULT 0,
    markdown TEXT NOT NULL,
    revision INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );
  CREATE INDEX documents_updated ON documents(deleted_at, updated_at DESC);

  CREATE TABLE assets (
    sha256 TEXT PRIMARY KEY,
    mime TEXT NOT NULL,
    width INTEGER NOT NULL,
    height INTEGER NOT NULL,
    byte_size INTEGER NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE images (
    id TEXT PRIMARY KEY,
    asset_sha256 TEXT NOT NULL REFERENCES assets(sha256),
    document_id TEXT,
    edit_json TEXT NOT NULL,
    edit_rev INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE versions (
    id TEXT PRIMARY KEY,
    document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    reason TEXT NOT NULL,
    label TEXT,
    title TEXT NOT NULL,
    snapshot_hash TEXT NOT NULL,
    markdown TEXT NOT NULL,
    images_json TEXT NOT NULL,
    word_count INTEGER NOT NULL,
    image_count INTEGER NOT NULL,
    summary_json TEXT NOT NULL
  );
  CREATE INDEX versions_document ON versions(document_id, created_at DESC);

  CREATE TABLE export_jobs (
    id TEXT PRIMARY KEY,
    document_id TEXT NOT NULL,
    document_title TEXT NOT NULL,
    revision INTEGER NOT NULL,
    status TEXT NOT NULL,
    progress REAL NOT NULL DEFAULT 0,
    error TEXT,
    cache_key TEXT NOT NULL,
    client_id TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    from_cache INTEGER NOT NULL DEFAULT 0,
    snapshot_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    started_at TEXT,
    finished_at TEXT
  );
  CREATE INDEX export_jobs_status ON export_jobs(status, created_at);

  CREATE TABLE meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  `,
  // 2: per-image edit history. Backfills each image's current state as its first entry.
  (db) => {
    db.exec(`
      CREATE TABLE image_edit_history (
        image_id TEXT NOT NULL REFERENCES images(id) ON DELETE CASCADE,
        edit_rev INTEGER NOT NULL,
        edit_json TEXT NOT NULL,
        summary_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (image_id, edit_rev)
      ) WITHOUT ROWID;
    `);
    const insert = db.prepare(
      'INSERT INTO image_edit_history (image_id, edit_rev, edit_json, summary_json, created_at) VALUES (?, ?, ?, ?, ?)',
    );
    const rows = db
      .prepare('SELECT id, edit_rev, edit_json, updated_at FROM images')
      .all() as Array<{ id: string; edit_rev: number; edit_json: string; updated_at: string }>;
    for (const row of rows) {
      const parsed = ImageEditSchema.safeParse(JSON.parse(row.edit_json));
      const edit = parsed.success ? parsed.data : EMPTY_EDIT;
      const summary = { source: 'backfill', changes: summarizeEdit(EMPTY_EDIT, edit) };
      insert.run(row.id, row.edit_rev, row.edit_json, JSON.stringify(summary), row.updated_at);
    }
  },
];
