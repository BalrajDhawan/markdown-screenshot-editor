import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, multipart, pngBytes } from './helpers.js';

describe('images API', () => {
  let t: Awaited<ReturnType<typeof createTestApp>>;
  beforeEach(async () => (t = await createTestApp()));
  afterEach(async () => t.close());

  async function upload(data: Buffer, type = 'image/png') {
    const body = multipart({ documentId: 'doc_test' }, { name: 'shot.png', type, data });
    return t.app.inject({ method: 'POST', url: '/api/images', ...body });
  }

  it('stores identical bytes once but creates separate placements', async () => {
    const bytes = await pngBytes(120, 80);
    const a = (await upload(bytes)).json();
    const b = (await upload(bytes)).json();
    expect(a.id).not.toBe(b.id);
    expect(a.assetUrl).toBe(b.assetUrl);
    expect(a).toMatchObject({
      width: 120,
      height: 80,
      mime: 'image/png',
      editRev: 0,
      edit: { crop: null, annotations: [] },
    });
  });

  it('refuses images above the pixel cap', async () => {
    const { AssetStore } = await import('../src/images/assetStore.js');
    const { AssetRepository } = await import('../src/db/images.js');
    const store = new AssetStore(t.ctx.config.dataDir, new AssetRepository(t.ctx.db), 10_000);
    await expect(store.put(await pngBytes(200, 100))).rejects.toThrow(/megapixels/);
  });

  it('rejects files that are not images', async () => {
    const res = await upload(Buffer.from('not an image'), 'image/png');
    expect(res.statusCode).toBe(415);
  });

  it('saves edits with optimistic concurrency and clamps the crop', async () => {
    const img = (await upload(await pngBytes(100, 50))).json();
    const edit = { crop: { x: 10, y: 10, width: 500, height: 500 }, annotations: [] };
    const ok = await t.app.inject({
      method: 'PUT',
      url: `/api/images/${img.id}/edit`,
      payload: { edit, baseEditRev: 0 },
    });
    expect(ok.json().edit.crop).toEqual({ x: 10, y: 10, width: 90, height: 40 });
    const stale = await t.app.inject({
      method: 'PUT',
      url: `/api/images/${img.id}/edit`,
      payload: { edit: { ...edit, crop: null }, baseEditRev: 0 },
    });
    expect(stale.statusCode).toBe(409);
    // A rejected save leaves no trace in the history.
    const entries = (await t.app.inject({ url: `/api/images/${img.id}/history` })).json().entries;
    expect(entries.map((e: { editRev: number }) => e.editRev)).toEqual([0, 1]);
  });

  const arrow = (id: string, x: number) => ({
    id,
    type: 'arrow',
    x1: x,
    y1: 5,
    x2: x + 20,
    y2: 25,
    stroke: '#ff0000',
    strokeWidth: 3,
  });
  const blur = {
    id: 'b',
    type: 'blur',
    x: 0,
    y: 0,
    width: 30,
    height: 10,
    mode: 'blur',
    strength: 6,
  };

  async function saveEdit(id: string, edit: unknown, baseEditRev: number) {
    const res = await t.app.inject({
      method: 'PUT',
      url: `/api/images/${id}/edit`,
      payload: { edit, baseEditRev },
    });
    expect(res.statusCode).toBe(200);
    return res.json();
  }
  const history = async (id: string) =>
    (await t.app.inject({ url: `/api/images/${id}/history` })).json().entries;

  it('appends a summarized history entry for every save', async () => {
    const img = (await upload(await pngBytes(100, 50))).json();
    await saveEdit(img.id, { crop: null, annotations: [arrow('a', 5)] }, 0);
    await saveEdit(img.id, { crop: null, annotations: [arrow('a', 40), blur] }, 1);
    await saveEdit(
      img.id,
      { crop: { x: 0, y: 0, width: 50, height: 50 }, annotations: [arrow('a', 40)] },
      2,
    );
    const entries = await history(img.id);
    expect(entries.map((e: { editRev: number }) => e.editRev)).toEqual([0, 1, 2, 3]);
    expect(entries.map((e: { changes: string[] }) => e.changes)).toEqual([
      [],
      ['Arrow added'],
      ['Blur added', 'Arrow moved'],
      ['Blur deleted', 'Image cropped'],
    ]);
    expect(entries[0].source).toBe('upload');
    expect(entries[3].edit.crop).toEqual({ x: 0, y: 0, width: 50, height: 50 });
  });

  it('does not create a rev or history entry for an unchanged save', async () => {
    const img = (await upload(await pngBytes(100, 50))).json();
    const edit = { crop: null, annotations: [arrow('a', 5)] };
    expect((await saveEdit(img.id, edit, 0)).editRev).toBe(1);
    expect((await saveEdit(img.id, edit, 1)).editRev).toBe(1);
    // Even from a stale base: the stored state is already what was asked for.
    expect((await saveEdit(img.id, edit, 0)).editRev).toBe(1);
    expect(await history(img.id)).toHaveLength(2);
  });

  it('keeps going back in time as new revs: undoing and saving never rewrites history', async () => {
    const img = (await upload(await pngBytes(100, 50))).json();
    const one = { crop: null, annotations: [arrow('a', 5)] };
    await saveEdit(img.id, one, 0);
    await saveEdit(img.id, { crop: null, annotations: [arrow('a', 5), blur] }, 1);
    const back = await saveEdit(img.id, one, 2);
    expect(back.editRev).toBe(3);
    const entries = await history(img.id);
    expect(entries).toHaveLength(4);
    expect(entries[3].changes).toEqual(['Blur deleted']);
    expect(entries[2].edit.annotations).toHaveLength(2);
  });

  it('caps history at the last 100 saved states', async () => {
    const img = (await upload(await pngBytes(100, 50))).json();
    for (let rev = 0; rev < 105; rev++)
      await saveEdit(img.id, { crop: null, annotations: [arrow('a', rev + 1)] }, rev);
    const entries = await history(img.id);
    expect(entries).toHaveLength(100);
    expect(entries[0].editRev).toBe(6);
    expect(entries[99].editRev).toBe(105);
  });

  it('gives a copied image its own history starting from the copied state', async () => {
    const img = (await upload(await pngBytes(100, 50))).json();
    await saveEdit(img.id, { crop: null, annotations: [blur] }, 0);
    const copy = (
      await t.app.inject({ method: 'POST', url: `/api/images/${img.id}/duplicate`, payload: {} })
    ).json();
    const entries = await history(copy.id);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ editRev: 0, source: 'copy', changes: ['Blur added'] });
  });

  it('ignores a crop that lies entirely outside the image', async () => {
    const img = (await upload(await pngBytes(100, 50))).json();
    const edit = { crop: { x: 500, y: 500, width: 10, height: 10 }, annotations: [] };
    const res = await t.app.inject({
      method: 'PUT',
      url: `/api/images/${img.id}/edit`,
      payload: { edit, baseEditRev: 0 },
    });
    expect(res.json().edit.crop).toBeNull();
  });

  it('serves a flattened rendering that applies the crop', async () => {
    const img = (await upload(await pngBytes(200, 100))).json();
    const edit = {
      crop: { x: 20, y: 10, width: 100, height: 60 },
      annotations: [
        {
          id: 'r',
          type: 'rect',
          x: 30,
          y: 20,
          width: 40,
          height: 20,
          stroke: '#E5484D',
          strokeWidth: 4,
          fill: null,
        },
      ],
    };
    await t.app.inject({
      method: 'PUT',
      url: `/api/images/${img.id}/edit`,
      payload: { edit, baseEditRev: 0 },
    });
    const res = await t.app.inject({ method: 'GET', url: `/api/images/${img.id}` });
    expect(res.statusCode).toBe(200);
    const meta = await sharp(res.rawPayload).metadata();
    expect([meta.width, meta.height]).toEqual([100, 60]);
  });

  it('duplicates a placement with the same asset and edit', async () => {
    const img = (await upload(await pngBytes(64, 64))).json();
    const copy = (
      await t.app.inject({
        method: 'POST',
        url: `/api/images/${img.id}/duplicate`,
        payload: { documentId: 'doc_other' },
      })
    ).json();
    expect(copy.id).not.toBe(img.id);
    expect(copy.assetUrl).toBe(img.assetUrl);
    expect(copy.documentId).toBe('doc_other');
  });

  it('imports an uploaded markdown file with its images', async () => {
    const boundary = '----import';
    const part = (name: string, type: string, data: Buffer) =>
      Buffer.concat([
        Buffer.from(
          `--${boundary}\r\nContent-Disposition: form-data; name="files"; filename="${name}"\r\nContent-Type: ${type}\r\n\r\n`,
        ),
        data,
        Buffer.from('\r\n'),
      ]);
    const payload = Buffer.concat([
      part(
        'guide.md',
        'text/markdown',
        Buffer.from('# Guide\n\n![a](./images/a.png)\n\n![missing](./images/b.png)\n'),
      ),
      part('a.png', 'image/png', await pngBytes(20, 20)),
      Buffer.from(`--${boundary}--\r\n`),
    ]);
    const res = await t.app.inject({
      method: 'POST',
      url: '/api/import',
      payload,
      headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
    });
    expect(res.statusCode).toBe(201);
    expect(res.json().title).toBe('Guide');
    expect(res.json().markdown).toMatch(/!\[a\]\(\/api\/images\/img_/);
    expect(res.json().markdown).toContain('![missing](./images/b.png)');
  });

  it('imports markdown with relative images and refuses paths outside the folder', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mse-import-'));
    mkdirSync(join(dir, 'images'));
    writeFileSync(join(dir, 'images', 'a.png'), await pngBytes(10, 10));
    const { directoryResolver } = await import('../src/services/importService.js');
    const doc = await t.ctx.imports.importMarkdown(
      '# Doc\n\n![a](./images/a.png)\n\n![b](../../etc/passwd)\n\n![c](https://example.com/x.png)\n',
      directoryResolver(dir),
    );
    expect(doc.markdown).toMatch(/!\[a\]\(\/api\/images\/img_[A-Za-z0-9]+\)/);
    expect(doc.markdown).toContain('![b](../../etc/passwd)');
    expect(doc.markdown).toContain('![c](https://example.com/x.png)');
  });
});
