import type { Editor } from '@tiptap/core';
import { imageSrc } from '@mse/shared/markdown';
import { imagesApi } from '../api/images';
import { toast } from '../components/toasts';
import { primeImageRecord } from '../lib/imageStore';
import { createStore } from '../lib/store';

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
const ACCEPTED = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];

export interface UploadState {
  progress: number;
  status: 'uploading' | 'error';
  message?: string;
  name: string;
}

/** Transient upload state, keyed by the placeholder node's uploadId. Never persisted. */
export const uploadsStore = createStore<Record<string, UploadState>>({});
const files = new Map<string, File>();

function setUpload(id: string, patch: Partial<UploadState> | null): void {
  uploadsStore.set((all) => {
    const next = { ...all };
    if (patch === null) delete next[id];
    else next[id] = { ...(all[id] ?? { progress: 0, status: 'uploading', name: '' }), ...patch };
    return next;
  });
}

export function isAcceptedImage(file: File): boolean {
  return ACCEPTED.includes(file.type);
}

/** Validate, insert a placeholder at `pos` (or the selection) and upload. */
export function insertImageFiles(
  editor: Editor,
  documentId: string,
  list: File[],
  pos?: number,
): void {
  const accepted: File[] = [];
  for (const file of list) {
    if (!isAcceptedImage(file))
      toast(`“${file.name}” is not a PNG, JPEG, WebP or GIF image.`, { tone: 'error' });
    else if (file.size > MAX_UPLOAD_BYTES)
      toast(`“${file.name}” is larger than 25 MB.`, { tone: 'error' });
    else accepted.push(file);
  }
  if (!accepted.length) return;

  const nodes = accepted.map((file) => {
    const uploadId = `up_${crypto.randomUUID()}`;
    files.set(uploadId, file);
    setUpload(uploadId, { progress: 0, status: 'uploading', name: file.name });
    return { uploadId, file };
  });
  const content = nodes.map(({ uploadId }) => ({ type: 'imageUpload', attrs: { uploadId } }));
  const chain = editor.chain().focus();
  (pos === undefined ? chain : chain.setTextSelection(pos)).insertContent(content).run();
  for (const { uploadId } of nodes) void runUpload(editor, documentId, uploadId);
}

export async function runUpload(
  editor: Editor,
  documentId: string,
  uploadId: string,
): Promise<void> {
  const file = files.get(uploadId);
  if (!file) return;
  setUpload(uploadId, { status: 'uploading', progress: 0, message: undefined });
  try {
    const record = await imagesApi.upload(file, documentId, (progress) =>
      setUpload(uploadId, { progress }),
    );
    primeImageRecord(record);
    const alt = file.name
      .replace(/\.[a-z0-9]+$/i, '')
      .replace(/[-_]+/g, ' ')
      .trim();
    replacePlaceholder(editor, uploadId, {
      type: 'image',
      attrs: { src: imageSrc(record.id), alt: alt === 'image' ? '' : alt },
    });
    files.delete(uploadId);
    setUpload(uploadId, null);
  } catch (err) {
    setUpload(uploadId, { status: 'error', message: (err as Error).message });
  }
}

export function removeUpload(editor: Editor, uploadId: string): void {
  replacePlaceholder(editor, uploadId, null);
  files.delete(uploadId);
  setUpload(uploadId, null);
}

function replacePlaceholder(
  editor: Editor,
  uploadId: string,
  node: { type: string; attrs: Record<string, unknown> } | null,
): void {
  if (editor.isDestroyed) return;
  let target: { pos: number; size: number } | null = null;
  editor.state.doc.descendants((n, pos) => {
    if (n.type.name === 'imageUpload' && n.attrs.uploadId === uploadId)
      target = { pos, size: n.nodeSize };
    return !target;
  });
  if (!target) return;
  const { pos, size } = target;
  const tr = editor.state.tr;
  if (node) tr.replaceWith(pos, pos + size, editor.schema.nodeFromJSON(node));
  else tr.delete(pos, pos + size);
  editor.view.dispatch(tr);
}
