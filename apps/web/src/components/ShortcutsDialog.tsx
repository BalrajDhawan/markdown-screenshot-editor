import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { shortcut } from '../lib/platform';
import { Icon } from './Icon';
import './dialog.css';

const GROUPS: { title: string; items: [string, string][] }[] = [
  {
    title: 'Markdown as you type',
    items: [
      ['# ## ###', 'Heading 1–3'],
      ['- or *', 'Bulleted list'],
      ['1.', 'Numbered list'],
      ['[ ]', 'Task list'],
      ['>', 'Quote'],
      ['```', 'Code block (```ts for a language)'],
      ['---', 'Divider'],
      ['**bold** *italic* `code`', 'Inline formatting'],
      ['[text](url)', 'Link'],
      ['/', 'Insert any block'],
    ],
  },
  {
    title: 'Formatting',
    items: [
      ['Mod+B', 'Bold'],
      ['Mod+I', 'Italic'],
      ['Mod+Shift+S', 'Strikethrough'],
      ['Mod+E', 'Inline code'],
      ['Mod+K', 'Add or edit link'],
      ['Mod+Alt+1…3', 'Heading level'],
      ['Mod+Shift+7 / 8 / 9', 'Numbered, bulleted, task list'],
      ['Mod+Z / Mod+Shift+Z', 'Undo / redo'],
    ],
  },
  {
    title: 'Documents',
    items: [
      ['Mod+Alt+N', 'New document'],
      ['Mod+Shift+F', 'Search documents'],
      ['Mod+S', 'Save now'],
      ['Mod+Shift+E', 'Export PDF'],
      ['Mod+Alt+H', 'Version history'],
      ['Mod+\\', 'Toggle sidebar'],
      ['Mod+/', 'This list'],
    ],
  },
  {
    title: 'Screenshot editor',
    items: [
      ['V R O A L T B C', 'Select, rectangle, ellipse, arrow, line, text, blur, crop'],
      ['Shift + drag', 'Square, circle or 45° line'],
      ['Arrows / Shift+Arrows', 'Nudge 1 / 10 px'],
      ['Backspace', 'Delete annotation'],
      ['0 / 1', 'Fit / 100% zoom'],
      ['Mod+S', 'Save and close'],
      ['Esc', 'Deselect, leave crop, or close'],
    ],
  },
];

export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return createPortal(
    <div className="dialog-backdrop" onMouseDown={onClose}>
      <div
        className="dialog dialog-wide"
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcuts-title"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="dialog-head">
          <h2 id="shortcuts-title">Keyboard shortcuts</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close" autoFocus>
            <Icon name="close" />
          </button>
        </div>
        <div className="shortcut-grid">
          {GROUPS.map((group) => (
            <section key={group.title}>
              <h3 className="eyebrow">{group.title}</h3>
              <dl>
                {group.items.map(([keys, label]) => (
                  <div key={keys} className="shortcut-row">
                    <dt>
                      <span className="kbd">{shortcut(keys)}</span>
                    </dt>
                    <dd>{label}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  );
}
