import type { DocumentDetail } from '@mse/shared';
import { clearWal, type WalEntry } from '../persistence/wal';

/**
 * none:    the server copy is current.
 * resumed: local edits based on the current revision never reached the server; replay them.
 * stale:   local edits were based on an older revision; offer them, do not apply silently.
 */
export type Recovery = { kind: 'none' } | { kind: 'resumed' } | { kind: 'stale'; draft: WalEntry };

/** Decide what to show given the server copy and any locally buffered edits. */
export function reconcile(
  doc: DocumentDetail,
  wal: WalEntry | null,
): { initialMarkdown: string; recovery: Recovery } {
  if (!wal || wal.markdown === doc.markdown) {
    if (wal) clearWal(doc.id);
    return { initialMarkdown: doc.markdown, recovery: { kind: 'none' } };
  }
  if (wal.baseRevision === doc.revision) {
    return { initialMarkdown: wal.markdown, recovery: { kind: 'resumed' } };
  }
  return { initialMarkdown: doc.markdown, recovery: { kind: 'stale', draft: wal } };
}
