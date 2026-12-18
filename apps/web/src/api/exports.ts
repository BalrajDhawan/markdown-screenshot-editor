import type { ExportJob } from '@mse/shared';
import { api } from './client';

export const exportsApi = {
  start: (documentId: string) =>
    api<ExportJob>(`/api/documents/${documentId}/exports`, { method: 'POST' }),
  list: (ids: string[]) =>
    api<ExportJob[]>(`/api/exports?ids=${ids.map(encodeURIComponent).join(',')}`),
};
