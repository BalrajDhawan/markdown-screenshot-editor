import { useEffect, useMemo, useRef, useState } from 'react';
import type { Editor } from '@tiptap/core';
import { EditorContent, useEditor } from '@tiptap/react';
import { markdownToDoc } from '@mse/shared/markdown';
import { BubbleToolbar } from './BubbleToolbar';
import { EditorHostContext, type EditorHost } from './editorContext';
import { createExtensions } from './extensions';
import { LinkPopover } from './LinkPopover';
import { TableToolbar } from './TableToolbar';
import './editor.css';

interface Props {
  documentId: string;
  initialMarkdown: string;
  readOnly?: boolean;
  openImageEditor?: (imageId: string) => void;
  onChange?: () => void;
  onReady?: (editor: Editor) => void;
}

/** The single-surface markdown editor. Content in/out is markdown via the shared bridge. */
export function DocumentEditor({
  documentId,
  initialMarkdown,
  readOnly = false,
  openImageEditor,
  onChange,
  onReady,
}: Props) {
  const [linkOpen, setLinkOpen] = useState(false);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const extensions = useMemo(
    () => createExtensions({ documentId, onOpenLink: () => setLinkOpen(true) }),
    [documentId],
  );

  const editor = useEditor({
    extensions,
    content: markdownToDoc(initialMarkdown),
    editable: !readOnly,
    immediatelyRender: true,
    shouldRerenderOnTransaction: false,
    editorProps: {
      attributes: {
        class: 'doc-prose',
        spellcheck: 'true',
        'aria-label': 'Document body',
      },
    },
    onUpdate: () => onChangeRef.current?.(),
  });

  useEffect(() => {
    if (editor) onReady?.(editor);
    // onReady is intentionally only called once per editor instance.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor]);

  const host = useMemo<EditorHost>(
    () => ({ documentId, readOnly, openImageEditor: openImageEditor ?? (() => {}) }),
    [documentId, readOnly, openImageEditor],
  );

  return (
    <EditorHostContext.Provider value={host}>
      <EditorContent editor={editor} className="doc-editor" />
      {editor && !readOnly && (
        <>
          <BubbleToolbar editor={editor} onLink={() => setLinkOpen(true)} />
          <TableToolbar editor={editor} />
          {linkOpen && <LinkPopover editor={editor} onClose={() => setLinkOpen(false)} />}
        </>
      )}
    </EditorHostContext.Provider>
  );
}
