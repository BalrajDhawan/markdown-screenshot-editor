import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp } from './helpers.js';

describe('documents API', () => {
  let t: Awaited<ReturnType<typeof createTestApp>>;
  beforeEach(async () => (t = await createTestApp()));
  afterEach(async () => t.close());

  it('creates, saves and derives the title from the first heading', async () => {
    const created = (
      await t.app.inject({ method: 'POST', url: '/api/documents', payload: {} })
    ).json();
    expect(created.title).toBe('Untitled');
    const saved = await t.app.inject({
      method: 'PUT',
      url: `/api/documents/${created.id}`,
      payload: { markdown: '# Hello world\n\nBody\n', baseRevision: created.revision },
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json()).toMatchObject({ title: 'Hello world', revision: created.revision + 1 });
  });

  it('rejects stale writes with 409 and returns the current document', async () => {
    const doc = (
      await t.app.inject({ method: 'POST', url: '/api/documents', payload: { markdown: 'a\n' } })
    ).json();
    await t.app.inject({
      method: 'PUT',
      url: `/api/documents/${doc.id}`,
      payload: { markdown: 'b\n', baseRevision: 1 },
    });
    const stale = await t.app.inject({
      method: 'PUT',
      url: `/api/documents/${doc.id}`,
      payload: { markdown: 'c\n', baseRevision: 1 },
    });
    expect(stale.statusCode).toBe(409);
    expect(stale.json().current).toMatchObject({ markdown: 'b\n', revision: 2 });
  });

  it('keeps a custom title after content changes', async () => {
    const doc = (await t.app.inject({ method: 'POST', url: '/api/documents', payload: {} })).json();
    await t.app.inject({
      method: 'PATCH',
      url: `/api/documents/${doc.id}`,
      payload: { title: 'Mine' },
    });
    const saved = await t.app.inject({
      method: 'PUT',
      url: `/api/documents/${doc.id}`,
      payload: { markdown: '# Other\n', baseRevision: 1 },
    });
    expect(saved.json().title).toBe('Mine');
  });

  it('soft-deletes and restores', async () => {
    const doc = (await t.app.inject({ method: 'POST', url: '/api/documents', payload: {} })).json();
    expect(
      (await t.app.inject({ method: 'DELETE', url: `/api/documents/${doc.id}` })).statusCode,
    ).toBe(204);
    expect(
      (await t.app.inject({ method: 'GET', url: `/api/documents/${doc.id}` })).statusCode,
    ).toBe(404);
    expect((await t.app.inject({ method: 'GET', url: '/api/documents' })).json()).toHaveLength(0);
    expect(
      (await t.app.inject({ method: 'POST', url: `/api/documents/${doc.id}/restore` })).statusCode,
    ).toBe(200);
    expect((await t.app.inject({ method: 'GET', url: '/api/documents' })).json()).toHaveLength(1);
  });

  it('searches titles and content', async () => {
    await t.app.inject({
      method: 'POST',
      url: '/api/documents',
      payload: { markdown: '# Alpha\n\nwebhooks here\n' },
    });
    await t.app.inject({
      method: 'POST',
      url: '/api/documents',
      payload: { markdown: '# Beta\n' },
    });
    const hits = (await t.app.inject({ method: 'GET', url: '/api/documents?q=webhook' })).json();
    expect(hits.map((d: { title: string }) => d.title)).toEqual(['Alpha']);
  });

  it('validates input', async () => {
    const res = await t.app.inject({
      method: 'PUT',
      url: '/api/documents/doc_x',
      payload: { markdown: 1 },
    });
    expect(res.statusCode).toBe(400);
  });
});
