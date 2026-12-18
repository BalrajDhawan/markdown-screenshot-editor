import type { ImageEdit, ImageHistoryEntry, ImageRecord } from '@mse/shared';
import { ApiError, api, clientId } from './client';

export const imagesApi = {
  meta: (id: string) => api<ImageRecord>(`/api/images/${id}/meta`),
  /** Saved states of the image, oldest first. */
  history: (id: string) => api<{ entries: ImageHistoryEntry[] }>(`/api/images/${id}/history`),
  saveEdit: (id: string, edit: ImageEdit, baseEditRev: number, documentId: string) =>
    api<ImageRecord>(`/api/images/${id}/edit`, {
      method: 'PUT',
      body: { edit, baseEditRev, documentId },
    }),
  duplicate: (id: string, documentId: string) =>
    api<ImageRecord>(`/api/images/${id}/duplicate`, { method: 'POST', body: { documentId } }),
  /** XHR instead of fetch so upload progress can be shown. */
  upload(
    file: Blob,
    documentId: string,
    onProgress: (fraction: number) => void,
    signal?: AbortSignal,
  ) {
    return new Promise<ImageRecord>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/images');
      xhr.setRequestHeader('X-Client-Id', clientId());
      xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
      xhr.onload = () => {
        const body = safeJson(xhr.responseText);
        if (xhr.status >= 200 && xhr.status < 300) resolve(body as unknown as ImageRecord);
        else
          reject(
            new ApiError(
              xhr.status,
              String(body.error ?? 'error'),
              String(body.message ?? 'Upload failed'),
              body,
            ),
          );
      };
      xhr.onerror = () => reject(new ApiError(0, 'network', 'Could not reach the server.', {}));
      xhr.onabort = () => reject(new DOMException('Upload cancelled', 'AbortError'));
      signal?.addEventListener('abort', () => xhr.abort());
      const form = new FormData();
      form.append('documentId', documentId);
      form.append('file', file, file instanceof File ? file.name : 'pasted.png');
      xhr.send(form);
    });
  },
};

function safeJson(text: string): Record<string, unknown> {
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return {};
  }
}
