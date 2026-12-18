import type { DocumentDetail, DocumentSummary } from '@mse/shared';
import { documentsApi } from '../api/documents';
import { createStore } from './store';

interface DocumentsState {
  items: DocumentSummary[] | null;
  query: string;
  error: string | null;
}

/** Sidebar list. Kept fresh by explicit refreshes and by local updates after saves. */
export const documentsStore = createStore<DocumentsState>({ items: null, query: '', error: null });

let requestSeq = 0;

export async function refreshDocuments(query = documentsStore.get().query): Promise<void> {
  const seq = ++requestSeq;
  documentsStore.set((s) => ({ ...s, query }));
  try {
    const items = await documentsApi.list(query);
    if (seq === requestSeq) documentsStore.set((s) => ({ ...s, items, error: null }));
  } catch (err) {
    if (seq === requestSeq) documentsStore.set((s) => ({ ...s, error: (err as Error).message }));
  }
}

/** Reflect a saved document in the list without refetching. */
export function upsertDocument(doc: DocumentDetail, excerpt?: string): void {
  documentsStore.set((s) => {
    if (!s.items) return s;
    const existing = s.items.find((d) => d.id === doc.id);
    const summary: DocumentSummary = {
      id: doc.id,
      title: doc.title,
      revision: doc.revision,
      updatedAt: doc.updatedAt,
      excerpt: excerpt ?? existing?.excerpt ?? '',
    };
    const others = s.items.filter((d) => d.id !== doc.id);
    if (s.query && !existing) return s;
    return {
      ...s,
      items: [summary, ...others].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    };
  });
}

export function removeDocumentLocally(id: string): void {
  documentsStore.set((s) => (s.items ? { ...s, items: s.items.filter((d) => d.id !== id) } : s));
}
