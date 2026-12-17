// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { reconcile } from '../src/document/reconcile';
import { readWal, writeWal } from '../src/persistence/wal';

const doc = {
  id: 'doc_r',
  title: 'T',
  titleIsCustom: false,
  markdown: 'server\n',
  revision: 4,
  createdAt: '',
  updatedAt: '',
};

describe('reconcile local buffer with the server copy on load', () => {
  it('uses the server copy when there is no buffer', () => {
    expect(reconcile(doc, null)).toEqual({
      initialMarkdown: 'server\n',
      recovery: { kind: 'none' },
    });
  });

  it('drops a buffer that matches the server', () => {
    writeWal(doc.id, { markdown: 'server\n', baseRevision: 3, savedAt: 1 });
    expect(reconcile(doc, readWal(doc.id)).recovery.kind).toBe('none');
    expect(readWal(doc.id)).toBeNull();
  });

  it('replays unsent edits made on the current revision', () => {
    const wal = { markdown: 'local\n', baseRevision: 4, savedAt: 1 };
    expect(reconcile(doc, wal)).toEqual({
      initialMarkdown: 'local\n',
      recovery: { kind: 'resumed' },
    });
  });

  it('offers, but does not apply, edits made on an older revision', () => {
    const wal = { markdown: 'old local\n', baseRevision: 2, savedAt: 1 };
    expect(reconcile(doc, wal)).toEqual({
      initialMarkdown: 'server\n',
      recovery: { kind: 'stale', draft: wal },
    });
  });
});
