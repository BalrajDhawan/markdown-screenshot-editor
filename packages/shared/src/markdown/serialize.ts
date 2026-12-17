import type {
  BlockContent,
  DefinitionContent,
  List,
  ListItem,
  PhrasingContent,
  Root,
  RootContent,
  Table,
  TableCell,
  TableRow,
} from 'mdast';
import { stringifyMdast } from './config.js';
import { MARK_ORDER, NODE, type PMMark, type PMNode, type TableAlign } from './pm.js';

type Block = BlockContent | DefinitionContent;
type Parent = { children: PhrasingContent[] };

/** Serialize editor ProseMirror JSON into the canonical markdown dialect. */
export function docToMarkdown(doc: PMNode): string {
  return stringifyMdast(docToMdast(doc));
}

export function docToMdast(doc: PMNode): Root {
  const children = blocks(doc.content ?? []);
  return { type: 'root', children: children as RootContent[] };
}

function blocks(nodes: PMNode[]): Block[] {
  const out: Block[] = [];
  for (const node of nodes) {
    const converted = block(node);
    if (converted) out.push(converted);
  }
  return out;
}

function block(node: PMNode): Block | null {
  switch (node.type) {
    case NODE.paragraph: {
      const children = inline(trimEdges(node.content ?? []));
      // Empty paragraphs are layout in the editor, not content in markdown.
      return children.length ? { type: 'paragraph', children } : null;
    }
    case NODE.heading: {
      const level = clampDepth(Number(node.attrs?.level ?? 1));
      return { type: 'heading', depth: level, children: inline(trimEdges(node.content ?? [])) };
    }
    case NODE.blockquote:
      return { type: 'blockquote', children: blocks(node.content ?? []) };
    case NODE.bulletList:
    case NODE.orderedList:
    case NODE.taskList:
      return list(node);
    case NODE.codeBlock: {
      const language = node.attrs?.language;
      return {
        type: 'code',
        lang: typeof language === 'string' && language ? language : null,
        meta: null,
        value: plainText(node),
      };
    }
    case NODE.horizontalRule:
      return { type: 'thematicBreak' };
    case NODE.table:
      return table(node);
    case NODE.image:
      return { type: 'paragraph', children: [image(node)] };
    default:
      // Unknown or transient nodes (e.g. upload placeholders) are not persisted.
      return null;
  }
}

function clampDepth(level: number): 1 | 2 | 3 | 4 | 5 | 6 {
  return Math.min(6, Math.max(1, Math.round(level) || 1)) as 1 | 2 | 3 | 4 | 5 | 6;
}

function image(node: PMNode): PhrasingContent {
  const title = node.attrs?.title;
  return {
    type: 'image',
    url: String(node.attrs?.src ?? ''),
    alt: String(node.attrs?.alt ?? ''),
    title: typeof title === 'string' && title ? title : null,
  };
}

function list(node: PMNode): List {
  const isTask = node.type === NODE.taskList;
  const ordered = node.type === NODE.orderedList;
  const items: ListItem[] = (node.content ?? []).map((item) => ({
    type: 'listItem',
    spread: false,
    checked: isTask ? item.attrs?.checked === true : null,
    children: blocks(item.content ?? []) as ListItem['children'],
  }));
  const start = Number(node.attrs?.start ?? 1);
  return {
    type: 'list',
    ordered,
    start: ordered ? (Number.isFinite(start) ? start : 1) : null,
    spread: false,
    children: items,
  };
}

function table(node: PMNode): Table {
  const rows = node.content ?? [];
  const firstRow = rows[0]?.content ?? [];
  const align = firstRow.map((cell) => (cell.attrs?.align ?? null) as TableAlign);
  const width = Math.max(1, ...rows.map((row) => row.content?.length ?? 0));
  const children: TableRow[] = rows.map((row) => {
    const cells: TableCell[] = (row.content ?? []).map((cell) => ({
      type: 'tableCell',
      children: cellInline(cell),
    }));
    while (cells.length < width) cells.push({ type: 'tableCell', children: [] });
    return { type: 'tableRow', children: cells };
  });
  while (align.length < width) align.push(null);
  return { type: 'table', align, children };
}

/** GFM cells hold one line of inline content; block children are joined with spaces. */
function cellInline(cell: PMNode): PhrasingContent[] {
  const parts: PhrasingContent[] = [];
  for (const child of cell.content ?? []) {
    const isTextBlock = child.type === NODE.paragraph || child.type === NODE.heading;
    const content = isTextBlock ? inline(trimEdges(child.content ?? []), true) : [];
    const text = content.length ? content : textOnly(child);
    if (!text.length) continue;
    if (parts.length) parts.push({ type: 'text', value: ' ' });
    parts.push(...text);
  }
  return parts;
}

/**
 * Markdown cannot represent leading/trailing whitespace in a block, so drop it
 * instead of letting the stringifier encode it as character references.
 */
function trimEdges(nodes: PMNode[]): PMNode[] {
  const result = nodes.map((n) => ({ ...n }));
  while (result.length && isText(result[0]!)) {
    const text = result[0]!.text!.trimStart();
    if (text) {
      result[0]!.text = text;
      break;
    }
    result.shift();
  }
  while (result.length && isText(result[result.length - 1]!)) {
    const last = result[result.length - 1]!;
    const text = last.text!.trimEnd();
    if (text) {
      last.text = text;
      break;
    }
    result.pop();
  }
  return result;
}

function isText(node: PMNode): boolean {
  return node.type === NODE.text && !(node.marks ?? []).some((m) => m.type === 'code');
}

function textOnly(node: PMNode): PhrasingContent[] {
  const value = plainText(node).replace(/\s+/g, ' ').trim();
  return value ? [{ type: 'text', value }] : [];
}

function plainText(node: PMNode): string {
  if (node.type === NODE.text) return node.text ?? '';
  if (node.type === NODE.hardBreak) return '\n';
  return (node.content ?? []).map(plainText).join('');
}

/**
 * Rebuild nested mdast phrasing from ProseMirror's flat text+marks runs.
 * Marks are opened in MARK_ORDER so the same input always yields the same tree.
 */
function inline(nodes: PMNode[], inTableCell = false): PhrasingContent[] {
  const root: Parent = { children: [] };
  const stack: { mark: PMMark | null; parent: Parent }[] = [{ mark: null, parent: root }];

  for (const node of nodes) {
    const marks = sortedMarks(node.marks ?? []).filter((m) => m.type !== 'code');
    const isCode = (node.marks ?? []).some((m) => m.type === 'code');

    let keep = 0;
    while (
      keep < marks.length &&
      keep + 1 < stack.length &&
      sameMark(stack[keep + 1]!.mark, marks[keep]!)
    )
      keep++;
    stack.length = keep + 1;
    for (let i = keep; i < marks.length; i++) {
      const parentNode = markToParent(marks[i]!);
      stack[stack.length - 1]!.parent.children.push(parentNode as PhrasingContent);
      stack.push({ mark: marks[i]!, parent: parentNode });
    }

    const top = stack[stack.length - 1]!.parent;
    const leaf = inlineLeaf(node, isCode, inTableCell);
    if (leaf) appendLeaf(top, leaf);
  }
  return root.children;
}

function inlineLeaf(node: PMNode, isCode: boolean, inTableCell: boolean): PhrasingContent | null {
  if (node.type === NODE.text) {
    const value = node.text ?? '';
    return isCode ? { type: 'inlineCode', value } : { type: 'text', value };
  }
  if (node.type === NODE.hardBreak)
    return inTableCell ? { type: 'text', value: ' ' } : { type: 'break' };
  if (node.type === NODE.image) return image(node);
  return null;
}

function appendLeaf(parent: Parent, leaf: PhrasingContent): void {
  const last = parent.children[parent.children.length - 1];
  if (last && last.type === 'text' && leaf.type === 'text') {
    last.value += leaf.value;
  } else if (last && last.type === 'inlineCode' && leaf.type === 'inlineCode') {
    last.value += leaf.value;
  } else {
    parent.children.push(leaf);
  }
}

function markToParent(mark: PMMark): Parent & PhrasingContent {
  switch (mark.type) {
    case 'bold':
      return { type: 'strong', children: [] };
    case 'italic':
      return { type: 'emphasis', children: [] };
    case 'strike':
      return { type: 'delete', children: [] };
    case 'link': {
      const title = mark.attrs?.title;
      return {
        type: 'link',
        url: String(mark.attrs?.href ?? ''),
        title: typeof title === 'string' && title ? title : null,
        children: [],
      };
    }
    default:
      throw new Error(`Unsupported mark: ${mark.type}`);
  }
}

function sortedMarks(marks: PMMark[]): PMMark[] {
  return [...marks]
    .filter((m) => MARK_ORDER.includes(m.type))
    .sort((a, b) => MARK_ORDER.indexOf(a.type) - MARK_ORDER.indexOf(b.type));
}

function sameMark(a: PMMark | null, b: PMMark): boolean {
  if (!a || a.type !== b.type) return false;
  if (a.type !== 'link') return true;
  return a.attrs?.href === b.attrs?.href && (a.attrs?.title ?? null) === (b.attrs?.title ?? null);
}
