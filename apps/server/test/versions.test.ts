import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, multipart, pngBytes } from './helpers.js';

describe('version history', () => {
  let t: Awaited<ReturnType<typeof createTestApp>>;
  beforeEach(async () => (t = await createTestApp()));
  afterEach(async () => t.close());

  const save = (id: string, markdown: string, baseRevision: number) =>
    t.app
      .inject({ method: 'PUT', url: `/api/documents/${id}`, payload: { markdown, baseRevision } })
      .then((r) => r.json());
  const versions = (id: string) =>
    t.app.inject({ method: 'GET', url: `/api/documents/${id}/versions` }).then((r) => r.json());

  async function docWithImage() {
    const upload = multipart(
      {},
      { name: 'a.png', type: 'image/png', data: await pngBytes(100, 80) },
    );
    const image = (await t.app.inject({ method: 'POST', url: '/api/images', ...upload })).json();
    const doc = (
      await t.app.inject({
        method: 'POST',
        url: '/api/documents',
        payload: { markdown: `# Spec\n\nFirst draft.\n\n![shot](/api/images/${image.id})\n` },
      })
    ).json();
    return { doc, image };
  }

  it('deduplicates identical snapshots and lets a manual save name the latest', async () => {
    const { doc } = await docWithImage();
    const a = t.ctx.versions.capture(doc.id, 'auto');
    const b = t.ctx.versions.capture(doc.id, 'auto');
    expect(b.id).toBe(a.id);
    const named = (
      await t.app.inject({
        method: 'POST',
        url: `/api/documents/${doc.id}/versions`,
        payload: { label: 'Ready for review' },
      })
    ).json();
    expect(named).toMatchObject({ id: a.id, label: 'Ready for review', reason: 'manual' });
    expect(await versions(doc.id)).toHaveLength(1);
  });

  it('summarizes word and image changes', async () => {
    const { doc, image } = await docWithImage();
    t.ctx.versions.capture(doc.id, 'auto');
    await save(
      doc.id,
      `# Spec\n\nSecond draft with more words.\n\n![shot](/api/images/${image.id})\n`,
      doc.revision,
    );
    await t.app.inject({
      method: 'PUT',
      url: `/api/images/${image.id}/edit`,
      payload: {
        edit: { crop: { x: 0, y: 0, width: 50, height: 40 }, annotations: [] },
        baseEditRev: 0,
        documentId: doc.id,
      },
    });
    const latest = (await versions(doc.id))[0];
    expect(latest.reason).toBe('image-edit');
    expect(latest.summary).toMatchObject({
      wordsAdded: 4,
      wordsRemoved: 1,
      imagesEdited: 1,
      imagesAdded: 0,
    });
  });

  it('restores text and image edits without losing the current state', async () => {
    const { doc, image } = await docWithImage();
    const original = t.ctx.versions.capture(doc.id, 'auto');
    await save(doc.id, '# Spec\n\nRewritten.\n', doc.revision);
    await t.app.inject({
      method: 'PUT',
      url: `/api/images/${image.id}/edit`,
      payload: {
        edit: {
          crop: null,
          annotations: [
            {
              id: 'r',
              type: 'rect',
              x: 1,
              y: 1,
              width: 9,
              height: 9,
              stroke: '#E5484D',
              strokeWidth: 2,
              fill: null,
            },
          ],
        },
        baseEditRev: 0,
      },
    });

    const restored = (
      await t.app.inject({ method: 'POST', url: `/api/versions/${original.id}/restore` })
    ).json();
    expect(restored.document.markdown).toContain('First draft.');
    expect(restored.images[0].edit.annotations).toEqual([]);

    const list = await versions(doc.id);
    expect(list[0].reason).toBe('restore');
    expect(list[1].reason).toBe('before-restore');
    const before = t.ctx.versions.require(list[1].id);
    expect(before.markdown).toContain('Rewritten.');
  });

  it('renders a read-only preview with the version content', async () => {
    const { doc } = await docWithImage();
    const v = t.ctx.versions.capture(doc.id, 'auto');
    const res = await t.app.inject({ method: 'GET', url: `/api/versions/${v.id}/preview` });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
    expect(res.body).toContain('First draft.');
    expect(res.body).toContain('<figure');
    expect((await t.app.inject({ method: 'GET', url: '/api/print.css' })).body).toContain(
      '@font-face',
    );
  });

  it('only serves bundled fonts', async () => {
    expect(
      (await t.app.inject({ method: 'GET', url: '/api/fonts/Inter-Regular.ttf' })).statusCode,
    ).toBe(200);
    expect(
      (await t.app.inject({ method: 'GET', url: '/api/fonts/..%2F..%2Fpackage.json' })).statusCode,
    ).toBe(404);
  });
});
