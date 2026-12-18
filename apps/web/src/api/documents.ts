import type { DocumentDetail, DocumentSummary } from '@mse/shared';
import { api } from './client';

export const documentsApi = {
  list: (q?: string) =>
    api<DocumentSummary[]>(`/api/documents${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  get: (id: string) => api<DocumentDetail>(`/api/documents/${id}`),
  create: (input: { title?: string; markdown?: string } = {}) =>
    api<DocumentDetail>('/api/documents', { method: 'POST', body: input }),
  save: (
    id: string,
    markdown: string,
    baseRevision: number,
    options: { keepalive?: boolean } = {},
  ) =>
    api<DocumentDetail>(`/api/documents/${id}`, {
      method: 'PUT',
      body: { markdown, baseRevision },
      keepalive: options.keepalive,
    }),
  rename: (id: string, title: string) =>
    api<DocumentDetail>(`/api/documents/${id}`, { method: 'PATCH', body: { title } }),
  remove: (id: string) => api<void>(`/api/documents/${id}`, { method: 'DELETE' }),
  restore: (id: string) => api<DocumentDetail>(`/api/documents/${id}/restore`, { method: 'POST' }),
  /** A .md file plus the images it references (matched by relative path or file name). */
  importFiles: (files: File[]) => {
    const form = new FormData();
    for (const file of files) form.append('files', file, file.webkitRelativePath || file.name);
    return api<DocumentDetail>('/api/import', { method: 'POST', body: form });
  },
};
