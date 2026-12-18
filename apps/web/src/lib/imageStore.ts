import { useEffect, useSyncExternalStore } from 'react';
import type { ImageRecord } from '@mse/shared';
import { imagesApi } from '../api/images';

type Entry =
  | { status: 'loading' }
  | { status: 'ready'; record: ImageRecord }
  | { status: 'error'; message: string };

/**
 * Client cache of image records (asset + edit). Node views read from it, the
 * screenshot editor writes to it after saving, so every view updates at once.
 */
const entries = new Map<string, Entry>();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function primeImageRecord(record: ImageRecord): void {
  entries.set(record.id, { status: 'ready', record });
  emit();
}

export function getImageRecord(id: string): ImageRecord | null {
  const entry = entries.get(id);
  return entry?.status === 'ready' ? entry.record : null;
}

export async function loadImageRecord(id: string, force = false): Promise<void> {
  const existing = entries.get(id);
  if (!force && existing && existing.status !== 'error') return;
  if (!existing || existing.status === 'error') {
    entries.set(id, { status: 'loading' });
    emit();
  }
  try {
    primeImageRecord(await imagesApi.meta(id));
  } catch (err) {
    entries.set(id, { status: 'error', message: (err as Error).message });
    emit();
  }
}

export function useImageEntry(id: string | null): Entry | null {
  const entry = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => (id ? (entries.get(id) ?? null) : null),
  );
  useEffect(() => {
    if (id) void loadImageRecord(id);
  }, [id]);
  return entry;
}
