import type { EventBus } from './events.js';
import type { VersionService } from './versionService.js';

/**
 * Creates automatic versions at meaningful moments:
 * - after `idleMs` without further saves (a pause in writing),
 * - at least every `maxIntervalMs` during continuous editing,
 * - right after a screenshot edit is saved.
 * Identical snapshots are deduplicated by VersionService.
 */
export class VersionScheduler {
  private readonly idleTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly lastCapture = new Map<string, number>();

  constructor(
    private readonly versions: VersionService,
    private readonly options: { idleMs: number; maxIntervalMs: number },
  ) {}

  attach(events: EventBus): void {
    events.on('document:saved', ({ documentId }) => this.onSave(documentId));
    events.on('image:edited', ({ documentId }) => {
      if (documentId) this.capture(documentId, 'image-edit');
    });
  }

  /** Version documents whose latest state was never captured (e.g. server stopped mid-pause). */
  catchUp(documentIds: string[]): void {
    for (const id of documentIds) {
      if (this.versions.hasUnversionedChanges(id)) this.capture(id, 'auto');
    }
  }

  stop(): void {
    this.idleTimers.forEach(clearTimeout);
    this.idleTimers.clear();
  }

  private onSave(documentId: string): void {
    const last = this.lastCapture.get(documentId);
    if (last === undefined) this.lastCapture.set(documentId, Date.now());
    else if (Date.now() - last >= this.options.maxIntervalMs) this.capture(documentId, 'auto');
    clearTimeout(this.idleTimers.get(documentId));
    this.idleTimers.set(
      documentId,
      setTimeout(() => {
        this.idleTimers.delete(documentId);
        this.capture(documentId, 'auto');
      }, this.options.idleMs),
    );
  }

  private capture(documentId: string, reason: 'auto' | 'image-edit'): void {
    try {
      this.versions.capture(documentId, reason);
      this.lastCapture.set(documentId, Date.now());
    } catch {
      // The document may have been deleted in the meantime; nothing to version.
    }
  }
}
