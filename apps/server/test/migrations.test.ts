import Database from 'better-sqlite3';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openDatabase } from '../src/db/connection.js';
import { migrations } from '../src/db/schema.js';

describe('migrations', () => {
  const dirs: string[] = [];
  afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

  it('backfills the image edit history from existing images', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mse-migrate-'));
    dirs.push(dir);
    const file = join(dir, 'app.db');

    // A database as the first release left it: schema v1 with one edited image.
    const old = new Database(file);
    old.exec(migrations[0] as string);
    old.pragma('user_version = 1');
    old
      .prepare("INSERT INTO assets VALUES ('a'||hex(randomblob(31)), 'image/png', 10, 10, 1, 'x')")
      .run();
    const sha = (old.prepare('SELECT sha256 FROM assets').get() as { sha256: string }).sha256;
    const edit = {
      crop: { x: 0, y: 0, width: 5, height: 5 },
      annotations: [
        {
          id: 't',
          type: 'text',
          x: 1,
          y: 1,
          text: 'Pay now',
          fontSize: 9,
          color: '#000000',
          bold: false,
        },
      ],
    };
    old
      .prepare('INSERT INTO images VALUES (?, ?, NULL, ?, 4, ?, ?)')
      .run(
        'img_backfill1',
        sha,
        JSON.stringify(edit),
        '2026-01-01T00:00:00.000Z',
        '2026-01-02T00:00:00.000Z',
      );
    old.close();

    const db = openDatabase(file);
    expect(db.pragma('user_version', { simple: true })).toBe(migrations.length);
    const rows = db.prepare('SELECT * FROM image_edit_history').all() as {
      image_id: string;
      edit_rev: number;
      edit_json: string;
      summary_json: string;
      created_at: string;
    }[];
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      image_id: 'img_backfill1',
      edit_rev: 4,
      created_at: '2026-01-02T00:00:00.000Z',
    });
    expect(JSON.parse(rows[0]!.edit_json)).toEqual(edit);
    expect(JSON.parse(rows[0]!.summary_json)).toEqual({
      source: 'backfill',
      changes: ['Text added', 'Image cropped'],
    });
    db.close();
  });
});
