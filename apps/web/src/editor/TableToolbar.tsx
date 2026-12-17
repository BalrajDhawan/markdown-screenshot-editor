import type { Editor } from '@tiptap/core';
import { BubbleMenu } from '@tiptap/react/menus';
import { Icon, type IconName } from '../components/Icon';

const ACTIONS: { icon: IconName; label: string; run: (e: Editor) => boolean }[] = [
  {
    icon: 'rowAbove',
    label: 'Insert row above',
    run: (e) => e.chain().focus().addRowBefore().run(),
  },
  {
    icon: 'rowBelow',
    label: 'Insert row below',
    run: (e) => e.chain().focus().addRowAfter().run(),
  },
  {
    icon: 'colLeft',
    label: 'Insert column left',
    run: (e) => e.chain().focus().addColumnBefore().run(),
  },
  {
    icon: 'colRight',
    label: 'Insert column right',
    run: (e) => e.chain().focus().addColumnAfter().run(),
  },
  { icon: 'rowDelete', label: 'Delete row', run: (e) => e.chain().focus().deleteRow().run() },
  { icon: 'colDelete', label: 'Delete column', run: (e) => e.chain().focus().deleteColumn().run() },
];

function tableElement(editor: Editor): HTMLElement | null {
  const { from } = editor.state.selection;
  const dom = editor.view.domAtPos(from).node;
  const el = dom instanceof HTMLElement ? dom : dom.parentElement;
  return el?.closest('table') ?? null;
}

/** Row/column controls anchored above the table that holds the cursor. */
export function TableToolbar({ editor }: { editor: Editor }) {
  return (
    <BubbleMenu
      editor={editor}
      pluginKey="tableMenu"
      className="bubble-toolbar table-toolbar"
      options={{ placement: 'top-start', offset: 8, flip: false }}
      shouldShow={({ editor: e }) => e.isEditable && e.isActive('table')}
      getReferencedVirtualElement={() => {
        const table = tableElement(editor);
        return table ? { getBoundingClientRect: () => table.getBoundingClientRect() } : null;
      }}
    >
      <span className="toolbar-label">Table</span>
      {ACTIONS.map((a) => (
        <button
          key={a.label}
          className="icon-btn"
          title={a.label}
          aria-label={a.label}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => a.run(editor)}
        >
          <Icon name={a.icon} />
        </button>
      ))}
      <span className="toolbar-sep" />
      <button
        className="icon-btn"
        title="Delete table"
        aria-label="Delete table"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => editor.chain().focus().deleteTable().run()}
      >
        <Icon name="trash" />
      </button>
    </BubbleMenu>
  );
}
