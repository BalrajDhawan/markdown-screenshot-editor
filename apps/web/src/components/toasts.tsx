import { createStore, useStore } from '../lib/store';
import { Icon } from './Icon';
import './toasts.css';

export interface Toast {
  id: number;
  message: string;
  tone: 'neutral' | 'success' | 'error';
  action?: { label: string; run: () => void };
  durationMs: number;
}

const store = createStore<Toast[]>([]);
let nextId = 1;

export function toast(
  message: string,
  options: Partial<Omit<Toast, 'id' | 'message'>> = {},
): number {
  const id = nextId++;
  const item: Toast = { id, message, tone: 'neutral', durationMs: 4000, ...options };
  store.set((list) => [...list.slice(-3), item]);
  if (item.durationMs > 0) setTimeout(() => dismissToast(id), item.durationMs);
  return id;
}

export function dismissToast(id: number): void {
  store.set((list) => list.filter((t) => t.id !== id));
}

export function Toasts() {
  const toasts = useStore(store);
  return (
    <div className="toasts" role="region" aria-label="Notifications" aria-live="polite">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`toast toast-${t.tone}`}
          role={t.tone === 'error' ? 'alert' : 'status'}
        >
          <span className="toast-message">{t.message}</span>
          {t.action && (
            <button
              className="toast-action"
              onClick={() => {
                t.action!.run();
                dismissToast(t.id);
              }}
            >
              {t.action.label}
            </button>
          )}
          <button className="toast-close" aria-label="Dismiss" onClick={() => dismissToast(t.id)}>
            <Icon name="close" size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}
