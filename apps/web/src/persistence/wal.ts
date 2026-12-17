/**
 * Write-ahead buffer in localStorage. Every local change is written here before
 * the server acknowledges it, so a reload, crash or offline period loses nothing.
 */
export interface WalEntry {
  markdown: string;
  /** Server revision the local edits were based on. */
  baseRevision: number;
  savedAt: number;
}

const key = (documentId: string) => `mse.wal.${documentId}`;

export function readWal(documentId: string): WalEntry | null {
  try {
    const raw = localStorage.getItem(key(documentId));
    if (!raw) return null;
    const entry = JSON.parse(raw) as WalEntry;
    return typeof entry.markdown === 'string' && typeof entry.baseRevision === 'number'
      ? entry
      : null;
  } catch {
    return null;
  }
}

/** Returns false if the browser refused to store (quota), so the caller can warn. */
export function writeWal(documentId: string, entry: WalEntry): boolean {
  try {
    localStorage.setItem(key(documentId), JSON.stringify(entry));
    return true;
  } catch {
    return false;
  }
}

export function clearWal(documentId: string): void {
  try {
    localStorage.removeItem(key(documentId));
  } catch {
    // Storage unavailable: nothing to clear.
  }
}
