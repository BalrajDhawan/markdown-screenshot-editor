import type { DocumentDetail, ImageRecord, Version } from '@mse/shared';
import { api } from './client';

export const versionsApi = {
  list: (documentId: string) => api<Version[]>(`/api/documents/${documentId}/versions`),
  create: (documentId: string, body: { label?: string; markdown?: string } = {}) =>
    api<Version>(`/api/documents/${documentId}/versions`, { method: 'POST', body }),
  restore: (versionId: string) =>
    api<{ document: DocumentDetail; images: ImageRecord[]; previousVersionId: string }>(
      `/api/versions/${versionId}/restore`,
      { method: 'POST' },
    ),
  /** With `focusImageId`, the preview opens scrolled to that (edited) figure. */
  previewUrl: (versionId: string, focusImageId?: string) =>
    `/api/versions/${versionId}/preview${focusImageId ? `#edited-${focusImageId}` : ''}`,
};
