/**
 * Minimal ProseMirror JSON shape (compatible with TipTap's JSONContent).
 * Node and mark names here MUST match the editor's TipTap extensions.
 */
export interface PMMark {
  type: MarkName;
  attrs?: Record<string, unknown>;
}

export interface PMNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: PMNode[];
  marks?: PMMark[];
  text?: string;
}

export const NODE = {
  doc: 'doc',
  paragraph: 'paragraph',
  text: 'text',
  heading: 'heading',
  blockquote: 'blockquote',
  bulletList: 'bulletList',
  orderedList: 'orderedList',
  listItem: 'listItem',
  taskList: 'taskList',
  taskItem: 'taskItem',
  codeBlock: 'codeBlock',
  horizontalRule: 'horizontalRule',
  hardBreak: 'hardBreak',
  table: 'table',
  tableRow: 'tableRow',
  tableHeader: 'tableHeader',
  tableCell: 'tableCell',
  image: 'image',
} as const;

export type MarkName = 'bold' | 'italic' | 'strike' | 'code' | 'link';

/** Outer-to-inner nesting order used when turning flat marks back into a tree. */
export const MARK_ORDER: readonly MarkName[] = ['link', 'bold', 'italic', 'strike', 'code'];

export type TableAlign = 'left' | 'center' | 'right' | null;
