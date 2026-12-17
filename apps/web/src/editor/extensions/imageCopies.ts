import { Extension, type Editor } from '@tiptap/core';
import { Fragment, Slice, type Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { imageIdFromSrc, imageSrc } from '@mse/shared/markdown';
import { imagesApi } from '../../api/images';
import { getImageRecord, primeImageRecord } from '../../lib/imageStore';

function mapFragment(fragment: Fragment, fn: (node: PMNode) => PMNode): Fragment {
  const nodes: PMNode[] = [];
  fragment.forEach((node) => nodes.push(fn(node.copy(mapFragment(node.content, fn)))));
  return Fragment.fromArray(nodes);
}

function imageIdsIn(doc: PMNode): Set<string> {
  const ids = new Set<string>();
  doc.descendants((node) => {
    const id = node.type.name === 'image' ? imageIdFromSrc(node.attrs.src as string) : null;
    if (id) ids.add(id);
  });
  return ids;
}

/**
 * A pasted screenshot gets its own image record (same asset, same edits) so that
 * annotating the copy never changes the original. Cut-and-paste within the same
 * document keeps the original record.
 */
export const ImageCopies = Extension.create<{ documentId: string }>({
  name: 'imageCopies',
  addOptions() {
    return { documentId: '' };
  },
  addProseMirrorPlugins() {
    const editor = this.editor;
    const { documentId } = this.options;
    const inflight = new Set<string>();
    return [
      new Plugin({
        key: new PluginKey('imageCopies'),
        props: {
          transformPasted(slice, view) {
            const present = imageIdsIn(view.state.doc);
            const content = mapFragment(slice.content, (node) => {
              const id =
                node.type.name === 'image' ? imageIdFromSrc(node.attrs.src as string) : null;
              if (!id) return node;
              const record = getImageRecord(id);
              const isMove = !present.has(id) && record?.documentId === documentId;
              return isMove
                ? node
                : node.type.create({ ...node.attrs, pendingCopy: crypto.randomUUID() });
            });
            return new Slice(content, slice.openStart, slice.openEnd);
          },
        },
        view: () => ({
          update(view) {
            view.state.doc.descendants((node) => {
              const token = node.attrs.pendingCopy as string | null;
              if (node.type.name !== 'image' || !token || inflight.has(token)) return;
              inflight.add(token);
              void duplicate(editor, documentId, String(node.attrs.src), token).finally(() =>
                inflight.delete(token),
              );
            });
          },
        }),
      }),
    ];
  },
});

async function duplicate(
  editor: Editor,
  documentId: string,
  src: string,
  token: string,
): Promise<void> {
  const id = imageIdFromSrc(src);
  if (!id) return;
  let newSrc: string | null = null;
  try {
    const copy = await imagesApi.duplicate(id, documentId);
    primeImageRecord(copy);
    newSrc = imageSrc(copy.id);
  } catch {
    // Keep the shared record rather than losing the image; the copy is still visible.
  }
  if (editor.isDestroyed) return;
  const tr = editor.state.tr;
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === 'image' && node.attrs.pendingCopy === token) {
      tr.setNodeMarkup(pos, undefined, {
        ...node.attrs,
        src: newSrc ?? node.attrs.src,
        pendingCopy: null,
      });
    }
  });
  if (tr.docChanged) editor.view.dispatch(tr);
}
