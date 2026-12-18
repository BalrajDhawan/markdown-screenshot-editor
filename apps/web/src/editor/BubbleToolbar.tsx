import type { Editor } from '@tiptap/core';
import { BubbleMenu } from '@tiptap/react/menus';
import { useEditorState } from '@tiptap/react';
import { NodeSelection } from '@tiptap/pm/state';
import { Icon, type IconName } from '../components/Icon';
import { shortcut } from '../lib/platform';

interface Item {
  icon: IconName;
  label: string;
  keys: string;
  active: (e: Editor) => boolean;
  run: (e: Editor) => void;
}

const MARKS: Item[] = [
  {
    icon: 'bold',
    label: 'Bold',
    keys: 'Mod+B',
    active: (e) => e.isActive('bold'),
    run: (e) => e.chain().focus().toggleBold().run(),
  },
  {
    icon: 'italic',
    label: 'Italic',
    keys: 'Mod+I',
    active: (e) => e.isActive('italic'),
    run: (e) => e.chain().focus().toggleItalic().run(),
  },
  {
    icon: 'strike',
    label: 'Strikethrough',
    keys: 'Mod+Shift+S',
    active: (e) => e.isActive('strike'),
    run: (e) => e.chain().focus().toggleStrike().run(),
  },
  {
    icon: 'code',
    label: 'Inline code',
    keys: 'Mod+E',
    active: (e) => e.isActive('code'),
    run: (e) => e.chain().focus().toggleCode().run(),
  },
];

const BLOCKS: Item[] = [
  {
    icon: 'h1',
    label: 'Heading 1',
    keys: 'Mod+Alt+1',
    active: (e) => e.isActive('heading', { level: 1 }),
    run: (e) => e.chain().focus().toggleHeading({ level: 1 }).run(),
  },
  {
    icon: 'h2',
    label: 'Heading 2',
    keys: 'Mod+Alt+2',
    active: (e) => e.isActive('heading', { level: 2 }),
    run: (e) => e.chain().focus().toggleHeading({ level: 2 }).run(),
  },
  {
    icon: 'h3',
    label: 'Heading 3',
    keys: 'Mod+Alt+3',
    active: (e) => e.isActive('heading', { level: 3 }),
    run: (e) => e.chain().focus().toggleHeading({ level: 3 }).run(),
  },
  {
    icon: 'quote',
    label: 'Quote',
    keys: 'Mod+Shift+B',
    active: (e) => e.isActive('blockquote'),
    run: (e) => e.chain().focus().toggleBlockquote().run(),
  },
];

/** Inline formatting for a text selection. */
export function BubbleToolbar({ editor, onLink }: { editor: Editor; onLink: () => void }) {
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      marks: MARKS.map((m) => m.active(e)),
      blocks: BLOCKS.map((b) => b.active(e)),
      link: e.isActive('link'),
    }),
  });

  return (
    <BubbleMenu
      editor={editor}
      pluginKey="formatting"
      options={{ placement: 'top', offset: 8 }}
      shouldShow={({ editor: e, state: s, from, to }) => {
        if (!e.isEditable || from === to) return false;
        if (s.selection instanceof NodeSelection) return false;
        if (e.isActive('codeBlock') || e.isActive('image')) return false;
        return s.doc.textBetween(from, to).trim().length > 0;
      }}
      className="bubble-toolbar"
    >
      {MARKS.map((item, i) => (
        <ToolbarButton key={item.label} item={item} active={state.marks[i]!} editor={editor} />
      ))}
      <button
        className="icon-btn"
        aria-pressed={state.link}
        title={`Link (${shortcut('Mod+K')})`}
        aria-label="Link"
        onMouseDown={(e) => e.preventDefault()}
        onClick={onLink}
      >
        <Icon name="link" />
      </button>
      <span className="toolbar-sep" />
      {BLOCKS.map((item, i) => (
        <ToolbarButton key={item.label} item={item} active={state.blocks[i]!} editor={editor} />
      ))}
    </BubbleMenu>
  );
}

function ToolbarButton({ item, active, editor }: { item: Item; active: boolean; editor: Editor }) {
  return (
    <button
      className="icon-btn"
      aria-pressed={active}
      aria-label={item.label}
      title={`${item.label} (${shortcut(item.keys)})`}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => item.run(editor)}
    >
      <Icon name={item.icon} />
    </button>
  );
}
