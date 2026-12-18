// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DocumentDetail } from '@mse/shared';
import { DocumentSync } from '../src/persistence/documentSync';
import { readWal } from '../src/persistence/wal';

const doc = (revision: number, markdown: string): DocumentDetail => ({
  id: 'doc_1',
  title: 'T',
  titleIsCustom: false,
  markdown,
  revision,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
});

function response(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('DocumentSync', () => {
  let content = 'v0\n';
  let fetchMock: ReturnType<typeof vi.fn>;
  let sync: DocumentSync;

  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    content = 'v0\n';
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    sync = new DocumentSync({
      documentId: 'doc_1',
      revision: 1,
      savedMarkdown: 'v0\n',
      updatedAt: '2026-01-01T00:00:00.000Z',
      getMarkdown: () => content,
      onSaved: () => {},
      onRemoteChange: (d) => (content = d.markdown),
    });
  });

  afterEach(() => {
    sync.destroy();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const bodyOf = (call: unknown[]) => JSON.parse((call[1] as RequestInit).body as string);

  it('debounces typing into one save of the latest content and clears the local buffer', async () => {
    fetchMock.mockImplementation(async () => response(200, doc(2, 'v3\n')));
    for (const v of ['v1\n', 'v2\n', 'v3\n']) {
      content = v;
      sync.markDirty();
      await vi.advanceTimersByTimeAsync(250);
    }
    expect(readWal('doc_1')?.markdown).toBe('v3\n');
    await vi.advanceTimersByTimeAsync(1000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(bodyOf(fetchMock.mock.calls[0]!)).toEqual({ markdown: 'v3\n', baseRevision: 1 });
    expect(sync.status.get().kind).toBe('saved');
    expect(readWal('doc_1')).toBeNull();
  });

  it('ignores changes that do not alter the markdown', async () => {
    sync.markDirty();
    await vi.advanceTimersByTimeAsync(2000);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(sync.status.get().kind).toBe('saved');
  });

  it('surfaces a conflict on 409 and can keep the local version', async () => {
    fetchMock.mockResolvedValueOnce(
      response(409, { error: 'conflict', current: doc(5, 'theirs\n') }),
    );
    content = 'mine\n';
    sync.markDirty();
    await vi.advanceTimersByTimeAsync(1000);
    expect(sync.status.get().kind).toBe('conflict');
    expect(readWal('doc_1')?.markdown).toBe('mine\n');

    fetchMock.mockResolvedValueOnce(response(200, doc(6, 'mine\n')));
    await sync.keepMine();
    expect(bodyOf(fetchMock.mock.calls[1]!)).toEqual({ markdown: 'mine\n', baseRevision: 5 });
    expect(sync.status.get().kind).toBe('saved');
  });

  it('keeps edits locally while offline and retries until the server is back', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    content = 'offline edit\n';
    sync.markDirty();
    await vi.advanceTimersByTimeAsync(800);
    expect(sync.status.get().kind).toBe('offline');
    expect(readWal('doc_1')).toMatchObject({ markdown: 'offline edit\n', baseRevision: 1 });

    fetchMock.mockResolvedValueOnce(response(200, doc(2, 'offline edit\n')));
    await vi.advanceTimersByTimeAsync(1500);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(sync.status.get().kind).toBe('saved');
    expect(readWal('doc_1')).toBeNull();
  });

  it('can take the other version, returning the local text to preserve', async () => {
    fetchMock.mockResolvedValueOnce(
      response(409, { error: 'conflict', current: doc(3, 'theirs\n') }),
    );
    content = 'mine\n';
    sync.markDirty();
    await vi.advanceTimersByTimeAsync(1000);
    expect(sync.takeTheirs()).toBe('mine\n');
    expect(content).toBe('theirs\n');
    expect(sync.currentRevision).toBe(3);
    expect(readWal('doc_1')).toBeNull();
  });
});
