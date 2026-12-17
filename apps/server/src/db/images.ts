import type { Db } from './connection.js';

export interface AssetRow {
  sha256: string;
  mime: string;
  width: number;
  height: number;
  byte_size: number;
  created_at: string;
}

export interface ImageRow {
  id: string;
  asset_sha256: string;
  document_id: string | null;
  edit_json: string;
  edit_rev: number;
  created_at: string;
  updated_at: string;
}

export type ImageWithAsset = ImageRow & Pick<AssetRow, 'mime' | 'width' | 'height'>;

export class AssetRepository {
  constructor(private readonly db: Db) {}

  get(sha256: string): AssetRow | undefined {
    return this.db.prepare('SELECT * FROM assets WHERE sha256 = ?').get(sha256) as
      AssetRow | undefined;
  }

  insertIfMissing(row: AssetRow): void {
    this.db
      .prepare(
        `INSERT OR IGNORE INTO assets (sha256, mime, width, height, byte_size, created_at)
         VALUES (@sha256, @mime, @width, @height, @byte_size, @created_at)`,
      )
      .run(row);
  }
}

export class ImageRepository {
  constructor(private readonly db: Db) {}

  get(id: string): ImageWithAsset | undefined {
    return this.db
      .prepare(
        `SELECT images.*, assets.mime, assets.width, assets.height
         FROM images JOIN assets ON assets.sha256 = images.asset_sha256 WHERE images.id = ?`,
      )
      .get(id) as ImageWithAsset | undefined;
  }

  getMany(ids: readonly string[]): ImageWithAsset[] {
    if (!ids.length) return [];
    const placeholders = ids.map(() => '?').join(',');
    return this.db
      .prepare(
        `SELECT images.*, assets.mime, assets.width, assets.height
         FROM images JOIN assets ON assets.sha256 = images.asset_sha256 WHERE images.id IN (${placeholders})`,
      )
      .all(...ids) as ImageWithAsset[];
  }

  insert(row: ImageRow): void {
    this.db
      .prepare(
        `INSERT INTO images (id, asset_sha256, document_id, edit_json, edit_rev, created_at, updated_at)
         VALUES (@id, @asset_sha256, @document_id, @edit_json, @edit_rev, @created_at, @updated_at)`,
      )
      .run(row);
  }

  /** Compare-and-swap on edit_rev. Returns false on a stale write. */
  updateEdit(id: string, baseEditRev: number, editJson: string, updatedAt: string): boolean {
    return (
      this.db
        .prepare(
          'UPDATE images SET edit_json = ?, edit_rev = edit_rev + 1, updated_at = ? WHERE id = ? AND edit_rev = ?',
        )
        .run(editJson, updatedAt, id, baseEditRev).changes === 1
    );
  }

  /** Unconditional write, used by version restore. */
  forceEdit(id: string, editJson: string, updatedAt: string): void {
    this.db
      .prepare(
        'UPDATE images SET edit_json = ?, edit_rev = edit_rev + 1, updated_at = ? WHERE id = ?',
      )
      .run(editJson, updatedAt, id);
  }
}
