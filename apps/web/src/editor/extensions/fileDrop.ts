import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { insertImageFiles } from '../uploads';

function imageFiles(data: DataTransfer | null): File[] {
  return Array.from(data?.files ?? []).filter((f) => f.type.startsWith('image/'));
}

/** Paste and drop of image files insert upload placeholders at the cursor / drop point. */
export const FileDrop = Extension.create<{ documentId: string }>({
  name: 'fileDrop',
  addOptions() {
    return { documentId: '' };
  },
  addProseMirrorPlugins() {
    const editor = this.editor;
    const { documentId } = this.options;
    return [
      new Plugin({
        key: new PluginKey('fileDrop'),
        props: {
          handlePaste(_view, event) {
            const files = imageFiles(event.clipboardData);
            // HTML from inside the app (copied image nodes) is handled by ProseMirror.
            const html = event.clipboardData?.getData('text/html') ?? '';
            if (!files.length || html.includes('/api/images/')) return false;
            insertImageFiles(editor, documentId, files);
            return true;
          },
          handleDrop(view, event, _slice, moved) {
            const files = imageFiles(event.dataTransfer);
            if (moved || !files.length) return false;
            event.preventDefault();
            const coords = view.posAtCoords({ left: event.clientX, top: event.clientY });
            insertImageFiles(editor, documentId, files, coords?.pos);
            return true;
          },
        },
      }),
    ];
  },
});
