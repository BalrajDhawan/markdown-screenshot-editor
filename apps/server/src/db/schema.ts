/**
 * Ordered migrations. Each entry runs once; `PRAGMA user_version` records progress.
 * Append new migrations; never edit a released one.
 */
export const migrations: string[] = [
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
];
