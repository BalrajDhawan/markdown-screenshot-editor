import type { Db } from './connection.js';

export interface DocumentRow {
  id: string;
  title: string;
  title_is_custom: number;
  markdown: string;
  revision: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export class DocumentRepository {
  constructor(private readonly db: Db) {}

  get(id: string, includeDeleted = false): DocumentRow | undefined {
    const row = this.db.prepare('SELECT * FROM documents WHERE id = ?').get(id) as
      DocumentRow | undefined;
    return row && (includeDeleted || !row.deleted_at) ? row : undefined;
  }

  list(query: string | undefined): DocumentRow[] {
    if (query?.trim()) {
      const like = `%${query.trim().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      return this.db
        .prepare(
          `SELECT * FROM documents WHERE deleted_at IS NULL
           AND (title LIKE ? ESCAPE '\\' OR markdown LIKE ? ESCAPE '\\')
           ORDER BY updated_at DESC`,
        )
        .all(like, like) as DocumentRow[];
    }
    return this.db
      .prepare('SELECT * FROM documents WHERE deleted_at IS NULL ORDER BY updated_at DESC')
      .all() as DocumentRow[];
  }

  listAllIds(): string[] {
    return (
      this.db.prepare('SELECT id FROM documents WHERE deleted_at IS NULL').all() as { id: string }[]
    ).map((r) => r.id);
  }

  insert(row: DocumentRow): void {
    this.db
      .prepare(
        `INSERT INTO documents (id, title, title_is_custom, markdown, revision, created_at, updated_at, deleted_at)
         VALUES (@id, @title, @title_is_custom, @markdown, @revision, @created_at, @updated_at, @deleted_at)`,
      )
      .run(row);
  }

  /** Compare-and-swap on revision. Returns false if the stored revision moved on. */
  updateContent(
    id: string,
    baseRevision: number,
    patch: { markdown: string; title: string; updatedAt: string },
  ): boolean {
    const result = this.db
      .prepare(
        `UPDATE documents SET markdown = ?, title = ?, revision = revision + 1, updated_at = ?
         WHERE id = ? AND revision = ? AND deleted_at IS NULL`,
      )
      .run(patch.markdown, patch.title, patch.updatedAt, id, baseRevision);
    return result.changes === 1;
  }

  /** Unconditional write (version restore). Still bumps the revision so open editors notice. */
  overwriteContent(
    id: string,
    patch: { markdown: string; title: string; updatedAt: string },
  ): void {
    this.db
      .prepare(
        'UPDATE documents SET markdown = ?, title = ?, revision = revision + 1, updated_at = ? WHERE id = ?',
      )
      .run(patch.markdown, patch.title, patch.updatedAt, id);
  }

  rename(id: string, title: string, updatedAt: string): void {
    this.db
      .prepare('UPDATE documents SET title = ?, title_is_custom = 1, updated_at = ? WHERE id = ?')
      .run(title, updatedAt, id);
  }

  setDeleted(id: string, deletedAt: string | null): boolean {
    return (
      this.db.prepare('UPDATE documents SET deleted_at = ? WHERE id = ?').run(deletedAt, id)
        .changes === 1
    );
  }

  purgeDeletedBefore(cutoffIso: string): number {
    return this.db
      .prepare('DELETE FROM documents WHERE deleted_at IS NOT NULL AND deleted_at < ?')
      .run(cutoffIso).changes;
  }

  count(): number {
    return (this.db.prepare('SELECT COUNT(*) AS n FROM documents').get() as { n: number }).n;
  }
}
