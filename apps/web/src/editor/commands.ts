import type { Editor, Range } from '@tiptap/core';
import type { IconName } from '../components/Icon';
import { insertImageFiles } from './uploads';

export interface BlockCommand {
  id: string;
  label: string;
  hint: string;
  icon: IconName;
  keywords: string[];
  run: (editor: Editor, range: Range, documentId: string) => void;
}

export function pickImageFiles(editor: Editor, documentId: string): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/png,image/jpeg,image/webp,image/gif';
  input.multiple = true;
  input.onchange = () => insertImageFiles(editor, documentId, Array.from(input.files ?? []));
  input.click();
}

/** Blocks offered by the slash menu. Add an entry here to expose a new block type. */
export const BLOCK_COMMANDS: BlockCommand[] = [
  {
    id: 'text',
    label: 'Text',
    hint: 'Plain paragraph',
    icon: 'text',
    keywords: ['paragraph', 'p'],
    run: (e, r) => e.chain().focus().deleteRange(r).setParagraph().run(),
  },
  ...([1, 2, 3] as const).map<BlockCommand>((level) => ({
    id: `h${level}`,
    label: `Heading ${level}`,
    hint: `${'#'.repeat(level)} space`,
    icon: `h${level}`,
    keywords: ['heading', 'title', `h${level}`],
    run: (e, r) => e.chain().focus().deleteRange(r).setNode('heading', { level }).run(),
  })),
  {
    id: 'bullet',
    label: 'Bulleted list',
    hint: '- space',
    icon: 'list',
    keywords: ['ul', 'unordered', 'bullet'],
    run: (e, r) => e.chain().focus().deleteRange(r).toggleBulletList().run(),
  },
  {
    id: 'ordered',
    label: 'Numbered list',
    hint: '1. space',
    icon: 'listOrdered',
    keywords: ['ol', 'ordered', 'number'],
    run: (e, r) => e.chain().focus().deleteRange(r).toggleOrderedList().run(),
  },
  {
    id: 'task',
    label: 'Task list',
    hint: '[ ] space',
    icon: 'tasks',
    keywords: ['todo', 'checkbox', 'check'],
    run: (e, r) => e.chain().focus().deleteRange(r).toggleTaskList().run(),
  },
  {
    id: 'quote',
    label: 'Quote',
    hint: '> space',
    icon: 'quote',
    keywords: ['blockquote', 'callout'],
    run: (e, r) => e.chain().focus().deleteRange(r).toggleBlockquote().run(),
  },
  {
    id: 'code',
    label: 'Code block',
    hint: '``` space',
    icon: 'code',
    keywords: ['fence', 'snippet', 'pre'],
    run: (e, r) => e.chain().focus().deleteRange(r).setCodeBlock().run(),
  },
  {
    id: 'table',
    label: 'Table',
    hint: '3 × 3',
    icon: 'table',
    keywords: ['grid', 'columns'],
    run: (e, r) =>
      e.chain().focus().deleteRange(r).insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
  },
  {
    id: 'image',
    label: 'Image',
    hint: 'Upload a screenshot',
    icon: 'image',
    keywords: ['picture', 'screenshot', 'upload', 'photo'],
    run: (e, r, documentId) => {
      e.chain().focus().deleteRange(r).run();
      pickImageFiles(e, documentId);
    },
  },
  {
    id: 'divider',
    label: 'Divider',
    hint: '--- ',
    icon: 'divider',
    keywords: ['hr', 'rule', 'separator', 'line'],
    run: (e, r) => e.chain().focus().deleteRange(r).setHorizontalRule().run(),
  },
];

export function filterCommands(query: string): BlockCommand[] {
  const q = query.toLowerCase().trim();
  if (!q) return BLOCK_COMMANDS;
  return BLOCK_COMMANDS.filter(
    (c) => c.label.toLowerCase().includes(q) || c.keywords.some((k) => k.startsWith(q)),
  );
}
