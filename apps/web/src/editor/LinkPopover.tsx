import { useEffect, useRef, useState } from 'react';
import type { Editor } from '@tiptap/core';

interface Props {
  editor: Editor;
  onClose: () => void;
}

/** Cmd/Ctrl+K: add, edit or remove a link on the selection. */
export function LinkPopover({ editor, onClose }: Props) {
  const current = (editor.getAttributes('link').href as string | undefined) ?? '';
  const [href, setHref] = useState(current);
  const inputRef = useRef<HTMLInputElement>(null);
  const [pos] = useState(() => {
    const { from, to } = editor.state.selection;
    const start = editor.view.coordsAtPos(from);
    const end = editor.view.coordsAtPos(to);
    return {
      left: Math.min(start.left, window.innerWidth - 380),
      top: Math.max(start.bottom, end.bottom) + 8,
    };
  });

  useEffect(() => inputRef.current?.focus(), []);

  const apply = () => {
    const value = href.trim();
    const chain = editor.chain().focus().extendMarkRange('link');
    if (!value) chain.unsetLink().run();
    else {
      const normalized = /^([a-z][a-z0-9+.-]*:|\/|#)/i.test(value) ? value : `https://${value}`;
      if (editor.state.selection.empty && !editor.isActive('link')) {
        editor
          .chain()
          .focus()
          .insertContent({
            type: 'text',
            text: value,
            marks: [{ type: 'link', attrs: { href: normalized } }],
          })
          .run();
      } else {
        chain.setLink({ href: normalized }).run();
      }
    }
    onClose();
  };

  return (
    <div
      className="link-popover"
      style={{ left: pos.left, top: pos.top }}
      role="dialog"
      aria-label="Edit link"
    >
      <input
        ref={inputRef}
        className="input"
        placeholder="Paste or type a link"
        value={href}
        onChange={(e) => setHref(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            apply();
          }
          if (e.key === 'Escape') {
            e.preventDefault();
            onClose();
            editor.commands.focus();
          }
        }}
        onBlur={onClose}
      />
      <button
        className="btn btn-sm btn-primary"
        onMouseDown={(e) => e.preventDefault()}
        onClick={apply}
      >
        {href.trim() ? 'Apply' : 'Remove'}
      </button>
    </div>
  );
}
