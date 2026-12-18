import type { DocumentDetail } from '@mse/shared';
import { ApiError } from '../api/client';
import { documentsApi } from '../api/documents';
import { createStore, type Store } from '../lib/store';
import { clearWal, writeWal } from './wal';

export type SaveStatus =
  | { kind: 'saved'; at: string }
  | { kind: 'dirty' }
  | { kind: 'saving' }
  | { kind: 'offline'; retryInMs: number }
  | { kind: 'conflict'; remote: DocumentDetail }
  | { kind: 'error'; message: string };

export interface SyncOptions {
  documentId: string;
  revision: number;
  savedMarkdown: string;
  updatedAt: string;
  getMarkdown: () => string;
  onSaved: (doc: DocumentDetail) => void;
  /** Another tab saved and we had no local changes: replace the editor content. */
  onRemoteChange: (doc: DocumentDetail) => void;
  /** The browser refused to store the local buffer (quota); called once per document. */
  onLocalBufferUnavailable?: () => void;
  debounceMs?: number;
}

const CHECK_THROTTLE_MS = 200;
const MAX_RETRY_MS = 30_000;
const channel =
  typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('mse-documents') : null;

/**
 * Autosave for one open document.
 *
 * - Debounced saves with optimistic concurrency (baseRevision). A stale write
 *   gets 409 and the user chooses which version wins; nothing is discarded.
 * - Each change is mirrored to the local write-ahead buffer first.
 * - Network failures keep retrying with backoff; the buffer survives reloads.
 * - Saves are announced to other tabs, which pick them up when they are clean.
 */
export class DocumentSync {
  readonly status: Store<SaveStatus>;
  private revision: number;
  private savedMarkdown: string;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private checkTimer: ReturnType<typeof setTimeout> | null = null;
  private inflight: Promise<void> | null = null;
  private pendingAfterInflight = false;
  private retryMs = 1000;
  private destroyed = false;
  private bufferWarned = false;
  private readonly debounceMs: number;

  constructor(private readonly options: SyncOptions) {
    this.revision = options.revision;
    this.savedMarkdown = options.savedMarkdown;
    this.debounceMs = options.debounceMs ?? 450;
    this.status = createStore<SaveStatus>({ kind: 'saved', at: options.updatedAt });
    window.addEventListener('online', this.onOnline);
    window.addEventListener('pagehide', this.onPageHide);
    document.addEventListener('visibilitychange', this.onVisibility);
    channel?.addEventListener('message', this.onBroadcast);
  }

  get currentRevision(): number {
    return this.revision;
  }

  /**
   * Call on every editor change. The real comparison happens on a short
   * throttle, so structural no-ops (e.g. a trailing paragraph the editor adds)
   * never flash "Saving…" or reach the server.
   */
  markDirty(): void {
    if (this.destroyed || this.checkTimer) return;
    this.checkTimer = setTimeout(() => {
      this.checkTimer = null;
      this.checkForChanges();
    }, CHECK_THROTTLE_MS);
  }

  private checkForChanges(): void {
    if (this.destroyed) return;
    const markdown = this.options.getMarkdown();
    if (markdown === this.savedMarkdown) return;
    this.bufferLocally(markdown);
    const status = this.status.get();
    if (status.kind === 'conflict') return;
    if (status.kind !== 'offline' && status.kind !== 'saving') this.status.set({ kind: 'dirty' });
    this.scheduleSave(this.debounceMs);
  }

  /** Save now and wait. Throws if the document cannot be saved (conflict, offline). */
  async flush(): Promise<void> {
    this.clearSaveTimer();
    await this.save();
    while (this.inflight) await this.inflight;
    const status = this.status.get();
    if (status.kind === 'conflict') throw new Error('Resolve the editing conflict first.');
    if (status.kind === 'offline')
      throw new Error('You are offline. Changes are kept on this device.');
    if (status.kind === 'error') throw new Error(status.message);
    if (this.options.getMarkdown() !== this.savedMarkdown) await this.flush();
  }

  /** Keep local content and overwrite the newer server version. */
  async keepMine(): Promise<void> {
    const status = this.status.get();
    if (status.kind !== 'conflict') return;
    this.revision = status.remote.revision;
    this.status.set({ kind: 'dirty' });
    await this.save();
  }

  /** Take the server version; local content is returned so the caller can preserve it. */
  takeTheirs(): string | null {
    const status = this.status.get();
    if (status.kind !== 'conflict') return null;
    const mine = this.options.getMarkdown();
    this.adoptRemote(status.remote);
    return mine;
  }

  destroy(): void {
    this.destroyed = true;
    this.clearSaveTimer();
    if (this.checkTimer) clearTimeout(this.checkTimer);
    window.removeEventListener('online', this.onOnline);
    window.removeEventListener('pagehide', this.onPageHide);
    document.removeEventListener('visibilitychange', this.onVisibility);
    channel?.removeEventListener('message', this.onBroadcast);
    // Leaving the document: push anything unsaved (the WAL already has it).
    if (this.options.getMarkdown() !== this.savedMarkdown) void this.save();
  }

  /** Replace local state with a server document (remote change, conflict, version restore). */
  adoptRemote(doc: DocumentDetail): void {
    this.revision = doc.revision;
    this.savedMarkdown = doc.markdown;
    clearWal(this.options.documentId);
    this.options.onRemoteChange(doc);
    // The editor may normalize the markdown; treat its output as the saved state.
    this.savedMarkdown = this.options.getMarkdown();
    this.status.set({ kind: 'saved', at: doc.updatedAt });
  }

  private scheduleSave(delay: number): void {
    this.clearSaveTimer();
    this.saveTimer = setTimeout(() => void this.save(), delay);
  }

  private clearSaveTimer(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
  }

  /** Write the local buffer; tell the user once if the browser refuses (storage quota). */
  private bufferLocally(markdown: string): void {
    const stored = writeWal(this.options.documentId, {
      markdown,
      baseRevision: this.revision,
      savedAt: Date.now(),
    });
    if (!stored && !this.bufferWarned) {
      this.bufferWarned = true;
      this.options.onLocalBufferUnavailable?.();
    }
  }

  private writeWalNow(): void {
    const markdown = this.options.getMarkdown();
    if (markdown === this.savedMarkdown) return;
    this.bufferLocally(markdown);
  }

  private save(): Promise<void> {
    if (this.inflight) {
      this.pendingAfterInflight = true;
      return this.inflight;
    }
    if (this.status.get().kind === 'conflict') return Promise.resolve();
    const markdown = this.options.getMarkdown();
    if (markdown === this.savedMarkdown) {
      clearWal(this.options.documentId);
      const status = this.status.get();
      if (status.kind !== 'saved') this.status.set({ kind: 'saved', at: new Date().toISOString() });
      return Promise.resolve();
    }
    this.writeWalNow();
    this.inflight = this.performSave(markdown).finally(() => {
      this.inflight = null;
      if (this.pendingAfterInflight && !this.destroyed) {
        this.pendingAfterInflight = false;
        this.scheduleSave(0);
      }
    });
    return this.inflight;
  }

  private async performSave(markdown: string): Promise<void> {
    this.status.set({ kind: 'saving' });
    try {
      const doc = await documentsApi.save(this.options.documentId, markdown, this.revision);
      this.revision = doc.revision;
      this.savedMarkdown = markdown;
      this.retryMs = 1000;
      this.options.onSaved(doc);
      channel?.postMessage({ documentId: doc.id, revision: doc.revision });
      if (this.options.getMarkdown() === markdown) {
        clearWal(this.options.documentId);
        this.status.set({ kind: 'saved', at: doc.updatedAt });
      } else {
        this.status.set({ kind: 'dirty' });
        this.pendingAfterInflight = true;
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && err.body.current) {
        this.status.set({ kind: 'conflict', remote: err.body.current as DocumentDetail });
      } else if (
        err instanceof ApiError &&
        (err.isNetwork || err.status >= 500 || err.status === 429)
      ) {
        const retryInMs = this.retryMs;
        this.retryMs = Math.min(MAX_RETRY_MS, this.retryMs * 2);
        this.status.set({ kind: 'offline', retryInMs });
        if (!this.destroyed) this.scheduleSave(retryInMs);
      } else {
        this.status.set({ kind: 'error', message: (err as Error).message });
      }
    }
  }

  private readonly onOnline = () => {
    if (this.status.get().kind === 'offline') this.scheduleSave(0);
  };

  private readonly onVisibility = () => {
    if (document.visibilityState === 'hidden') {
      this.writeWalNow();
      if (this.options.getMarkdown() !== this.savedMarkdown) void this.save();
    }
  };

  /** The page is going away: persist locally and fire a keepalive request. */
  private readonly onPageHide = () => {
    const markdown = this.options.getMarkdown();
    if (markdown === this.savedMarkdown || this.status.get().kind === 'conflict') return;
    this.writeWalNow();
    if (markdown.length < 60_000) {
      void documentsApi
        .save(this.options.documentId, markdown, this.revision, { keepalive: true })
        .catch(() => {});
    }
  };

  private readonly onBroadcast = async (
    event: MessageEvent<{ documentId: string; revision: number }>,
  ) => {
    const { documentId, revision } = event.data;
    if (documentId !== this.options.documentId || revision <= this.revision) return;
    if (this.status.get().kind !== 'saved') return; // local edits: the next save surfaces a conflict
    try {
      const doc = await documentsApi.get(documentId);
      if (doc.revision > this.revision && this.status.get().kind === 'saved') this.adoptRemote(doc);
    } catch {
      // Ignore; the next save will reconcile.
    }
  };
}
