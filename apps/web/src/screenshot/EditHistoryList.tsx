import type { ImageHistoryEntry } from '@mse/shared';
import { joinSummary } from '@mse/shared';
import { Icon } from '../components/Icon';
import { absoluteTime, relativeTime } from '../lib/time';

interface Props {
  /** Saved states, oldest first; null while loading. */
  entries: ImageHistoryEntry[] | null;
  error: string | null;
  /** Rev the editor opened with (the latest save). */
  currentRev: number;
  /** The canvas has unsaved changes (so it does not show the current save). */
  dirty: boolean;
  previewRev: number | null;
  onPreview: (entry: ImageHistoryEntry | null) => void;
  onClose: () => void;
}

/** Headline for a saved state: what changed in it, or where it came from. */
export function entryTitle(entry: ImageHistoryEntry): string {
  if (entry.source === 'upload' && !entry.changes.length) return 'Original screenshot';
  if (entry.source === 'copy')
    return entry.changes.length ? `Copied: ${lower(joinSummary(entry.changes, 2))}` : 'Copied';
  if (entry.source === 'version-restore') return 'Restored from document history';
  if (entry.source === 'backfill') return 'Saved before history was kept';
  return entry.changes.length ? joinSummary(entry.changes, 2) : 'Saved without visible change';
}

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/** Side list of an image's saved states; clicking one previews it on the canvas. */
export function EditHistoryList({
  entries,
  error,
  currentRev,
  dirty,
  previewRev,
  onPreview,
  onClose,
}: Props) {
  const newestFirst = entries ? [...entries].reverse() : [];
  return (
    <aside className="shot-history" aria-label="Saved versions of this screenshot">
      <div className="shot-history-head">
        <h2>History</h2>
        <button
          className="icon-btn"
          aria-label="Hide history"
          title="Hide history"
          onClick={onClose}
        >
          <Icon name="close" />
        </button>
      </div>
      {error ? (
        <p className="shot-history-empty">Could not load history: {error}</p>
      ) : !entries ? (
        <p className="shot-history-empty">Loading…</p>
      ) : (
        <ol className="shot-history-list">
          {newestFirst.map((entry) => {
            const current = entry.editRev === currentRev;
            // The state the canvas shows right now, if it is one of these saves.
            const active = previewRev === null ? current && !dirty : entry.editRev === previewRev;
            const title = entryTitle(entry);
            const full = entry.changes.join(', ');
            return (
              <li key={entry.editRev}>
                <button
                  className={`shot-history-item${active ? ' is-active' : ''}`}
                  aria-current={active ? 'true' : undefined}
                  title={entry.changes.join('\n') || undefined}
                  onClick={() => onPreview(entry)}
                >
                  <span className="shot-history-title">{title}</span>
                  {full && full !== title && <span className="sr-only">Changes: {full}.</span>}
                  <span className="shot-history-meta">
                    <time dateTime={entry.createdAt} title={absoluteTime(entry.createdAt)}>
                      {relativeTime(entry.createdAt)}
                    </time>
                    {current && <span className="shot-history-current">Current</span>}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      )}
      <p className="shot-history-hint">
        Undo also steps back through these saves. Restoring adds a new step; nothing is overwritten.
      </p>
    </aside>
  );
}
