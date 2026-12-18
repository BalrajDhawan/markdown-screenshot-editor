import { useCallback, useEffect, useState } from 'react';
import type { Version } from '@mse/shared';
import { versionsApi } from '../api/versions';
import { Icon } from '../components/Icon';
import { toast } from '../components/toasts';
import { relativeTime } from '../lib/time';
import './history.css';

interface Props {
  documentId: string;
  selectedId: string | null;
  /** Bumped by the page when something worth re-listing happens (save, restore). */
  refreshKey: number;
  onSelect: (version: Version) => void;
  onClose: () => void;
  /** Flush pending edits so a manual version captures what is on screen. */
  flush: () => Promise<void>;
}

const REASON_LABEL: Record<Version['reason'], string> = {
  auto: 'Autosaved',
  manual: 'Saved version',
  'image-edit': 'Screenshot edited',
  'before-restore': 'Before restore',
  restore: 'Restored an earlier version',
  conflict: 'Kept from an editing conflict',
  import: 'Imported',
};

export function versionTitle(v: Version): string {
  // Manual versions carry the user's name; screenshot saves name the image and the change.
  return (v.reason === 'manual' || v.reason === 'image-edit') && v.label
    ? v.label
    : REASON_LABEL[v.reason];
}

function dayLabel(iso: string): string {
  const date = new Date(iso);
  const today = new Date();
  const yesterday = new Date(Date.now() - 86_400_000);
  if (date.toDateString() === today.toDateString()) return 'Today';
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return date.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
}

/** Side panel listing versions with what changed; selecting one opens a preview. */
export function HistoryPanel({
  documentId,
  selectedId,
  refreshKey,
  onSelect,
  onClose,
  flush,
}: Props) {
  const [versions, setVersions] = useState<Version[] | null>(null);
  const [labeling, setLabeling] = useState(false);
  const [label, setLabel] = useState('');

  const load = useCallback(async () => {
    try {
      setVersions(await versionsApi.list(documentId));
    } catch (err) {
      toast(`Could not load history: ${(err as Error).message}`, { tone: 'error' });
    }
  }, [documentId]);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 15_000);
    return () => clearInterval(timer);
  }, [load, refreshKey]);

  const saveVersion = async () => {
    try {
      await flush();
      await versionsApi.create(documentId, { label: label.trim() || undefined });
      setLabeling(false);
      setLabel('');
      toast('Version saved', { tone: 'success' });
      void load();
    } catch (err) {
      toast(`Could not save version: ${(err as Error).message}`, { tone: 'error' });
    }
  };

  const groups = new Map<string, Version[]>();
  for (const v of versions ?? []) {
    const key = dayLabel(v.createdAt);
    groups.set(key, [...(groups.get(key) ?? []), v]);
  }

  return (
    <aside className="history-panel" aria-label="Version history">
      <header className="history-header">
        <h2>History</h2>
        <button
          className="icon-btn"
          onClick={onClose}
          aria-label="Close history"
          title="Close (Esc)"
        >
          <Icon name="close" />
        </button>
      </header>
      <div className="history-save">
        {labeling ? (
          <form
            className="history-label-form"
            onSubmit={(e) => {
              e.preventDefault();
              void saveVersion();
            }}
          >
            <input
              className="input"
              autoFocus
              placeholder="Name this version (optional)"
              value={label}
              maxLength={120}
              onChange={(e) => setLabel(e.target.value)}
              onKeyDown={(e) => e.key === 'Escape' && setLabeling(false)}
            />
            <button className="btn btn-primary btn-sm" type="submit">
              Save
            </button>
          </form>
        ) : (
          <button
            className="btn btn-secondary history-save-button"
            onClick={() => setLabeling(true)}
          >
            <Icon name="save" /> Save version
          </button>
        )}
        <p className="history-hint">
          Versions are also saved automatically when you pause, after screenshot edits and before
          restores.
        </p>
      </div>
      <div className="history-list">
        {versions === null && <div className="skeleton" style={{ height: 48, margin: 12 }} />}
        {versions?.length === 0 && (
          <p className="history-empty">
            No versions yet. Keep writing; one is saved when you pause.
          </p>
        )}
        {[...groups].map(([day, items]) => (
          <section key={day}>
            <h3 className="eyebrow history-day">{day}</h3>
            <ul>
              {items.map((v) => (
                <li key={v.id}>
                  <button
                    className={`history-item${v.id === selectedId ? ' is-selected' : ''}`}
                    onClick={() => onSelect(v)}
                    aria-current={v.id === selectedId}
                  >
                    <span className="history-item-top">
                      <span className="history-item-title">{versionTitle(v)}</span>
                      <time dateTime={v.createdAt} title={new Date(v.createdAt).toLocaleString()}>
                        {new Date(v.createdAt).toLocaleTimeString(undefined, {
                          hour: 'numeric',
                          minute: '2-digit',
                        })}
                      </time>
                    </span>
                    <ChangeSummary version={v} />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </aside>
  );
}

function ChangeSummary({ version: v }: { version: Version }) {
  const { wordsAdded, wordsRemoved, imagesAdded, imagesRemoved, imagesEdited } = v.summary;
  const parts: { text: string; tone: 'add' | 'remove' | 'neutral' }[] = [];
  const words = (n: number) => `${n} word${n === 1 ? '' : 's'}`;
  if (wordsAdded) parts.push({ text: `+${words(wordsAdded)}`, tone: 'add' });
  if (wordsRemoved) parts.push({ text: `−${words(wordsRemoved)}`, tone: 'remove' });
  if (imagesAdded)
    parts.push({ text: `+${imagesAdded} image${imagesAdded > 1 ? 's' : ''}`, tone: 'add' });
  if (imagesRemoved)
    parts.push({ text: `−${imagesRemoved} image${imagesRemoved > 1 ? 's' : ''}`, tone: 'remove' });
  if (imagesEdited)
    parts.push({
      text: `${imagesEdited} screenshot${imagesEdited > 1 ? 's' : ''} edited`,
      tone: 'neutral',
    });
  return (
    <span className="history-item-meta">
      {parts.length ? (
        parts.map((p) => (
          <span key={p.text} className={`chip chip-${p.tone}`}>
            {p.text}
          </span>
        ))
      ) : (
        <span className="chip chip-neutral">
          {v.wordCount} words
          {v.imageCount ? ` · ${v.imageCount} image${v.imageCount === 1 ? '' : 's'}` : ''}
        </span>
      )}
      <span className="history-item-ago">{relativeTime(v.createdAt)}</span>
    </span>
  );
}
