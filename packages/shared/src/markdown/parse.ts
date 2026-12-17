import type { Definition, List, ListItem, PhrasingContent, Root, RootContent, Table } from 'mdast';
import { parseMarkdownToMdast } from './config.js';
import { NODE, type PMMark, type PMNode, type TableAlign } from './pm.js';

type Definitions = Map<string, { url: string; title: string | null }>;

interface Ctx {
  definitions: Definitions;
}

/** Parse markdown into ProseMirror JSON for the editor. */
export function markdownToDoc(markdown: string): PMNode {
  return mdastToDoc(parseMarkdownToMdast(markdown));
}

export function mdastToDoc(root: Root): PMNode {
  const ctx: Ctx = { definitions: collectDefinitions(root) };
  const content = blocks(root.children, ctx);
  return { type: NODE.doc, content: content.length ? content : [emptyParagraph()] };
}

function collectDefinitions(root: Root): Definitions {
  const map: Definitions = new Map();
  const visit = (nodes: RootContent[]) => {
    for (const node of nodes) {
      if (node.type === 'definition') {
        const def = node as Definition;
        map.set(def.identifier.toLowerCase(), { url: def.url, title: def.title ?? null });
      } else if ('children' in node && Array.isArray(node.children)) {
        visit(node.children as RootContent[]);
      }
    }
  };
  visit(root.children);
  return map;
}

function emptyParagraph(): PMNode {
  return { type: NODE.paragraph };
}

function blocks(nodes: readonly RootContent[], ctx: Ctx): PMNode[] {
  return nodes.flatMap((node) => block(node, ctx));
}

function block(node: RootContent, ctx: Ctx): PMNode[] {
  switch (node.type) {
    case 'paragraph':
      return paragraphWithImages(node.children, ctx);
    case 'heading':
      return [
        withContent(
          { type: NODE.heading, attrs: { level: node.depth } },
          inline(node.children, ctx, []),
        ),
      ];
    case 'blockquote':
      return [{ type: NODE.blockquote, content: nonEmpty(blocks(node.children, ctx)) }];
    case 'list':
      return [list(node, ctx)];
    case 'code':
      return [
        withContent(
          { type: NODE.codeBlock, attrs: { language: node.lang ?? null } },
          node.value ? [{ type: NODE.text, text: node.value }] : [],
        ),
      ];
    case 'thematicBreak':
      return [{ type: NODE.horizontalRule }];
    case 'table':
      return [table(node, ctx)];
    case 'html':
      // Raw HTML is kept as visible text rather than silently dropped.
      return node.value.trim() ? [textParagraph(node.value)] : [];
    case 'definition':
      return [];
    case 'footnoteDefinition': {
      // Shown as its markdown (`[^label]: text`); serialize.ts turns it back into a definition.
      const content = blocks(node.children, ctx);
      const marker: PMNode = { type: NODE.text, text: `[^${node.label ?? node.identifier}]: ` };
      const first = content[0];
      if (first?.type === NODE.paragraph) {
        return [{ ...first, content: [marker, ...(first.content ?? [])] }, ...content.slice(1)];
      }
      return [{ type: NODE.paragraph, content: [marker] }, ...content];
    }
    default:
      return [];
  }
}

function textParagraph(text: string): PMNode {
  return { type: NODE.paragraph, content: [{ type: NODE.text, text }] };
}

function nonEmpty(content: PMNode[]): PMNode[] {
  return content.length ? content : [emptyParagraph()];
}

function withContent(node: PMNode, content: PMNode[]): PMNode {
  return content.length ? { ...node, content } : node;
}

/**
 * The editor treats images as blocks. A paragraph that mixes text and images is
 * split into paragraph / image / paragraph, which is stable on re-serialization.
 */
function paragraphWithImages(children: PhrasingContent[], ctx: Ctx): PMNode[] {
  const out: PMNode[] = [];
  let run: PhrasingContent[] = [];
  const flush = () => {
    const content = trimInline(inline(run, ctx, []));
    if (content.length) out.push({ type: NODE.paragraph, content });
    run = [];
  };
  for (const child of children) {
    const image = asImage(child, ctx);
    if (image) {
      flush();
      out.push(image);
    } else {
      run.push(child);
    }
  }
  flush();
  return out.length || children.length ? out : [emptyParagraph()];
}

function asImage(node: PhrasingContent, ctx: Ctx): PMNode | null {
  if (node.type === 'image') {
    return {
      type: NODE.image,
      attrs: { src: node.url, alt: node.alt ?? '', title: node.title ?? null },
    };
  }
  if (node.type === 'imageReference') {
    const def = ctx.definitions.get(node.identifier.toLowerCase());
    if (!def) return null;
    return { type: NODE.image, attrs: { src: def.url, alt: node.alt ?? '', title: def.title } };
  }
  return null;
}

/** Drop whitespace-only text left at the edges after splitting out images. */
function trimInline(content: PMNode[]): PMNode[] {
  const isBlank = (n: PMNode | undefined) => n?.type === NODE.text && !n.text?.trim();
  const result = [...content];
  while (isBlank(result[0])) result.shift();
  while (isBlank(result[result.length - 1])) result.pop();
  return result;
}

function list(node: List, ctx: Ctx): PMNode {
  const isTask = node.children.some((item) => typeof item.checked === 'boolean');
  if (isTask) {
    return {
      type: NODE.taskList,
      content: node.children.map((item) =>
        listItem(item, ctx, NODE.taskItem, { checked: item.checked === true }),
      ),
    };
  }
  if (node.ordered) {
    return {
      type: NODE.orderedList,
      attrs: { start: node.start ?? 1 },
      content: node.children.map((item) => listItem(item, ctx, NODE.listItem)),
    };
  }
  return {
    type: NODE.bulletList,
    content: node.children.map((item) => listItem(item, ctx, NODE.listItem)),
  };
}

function listItem(item: ListItem, ctx: Ctx, type: string, attrs?: Record<string, unknown>): PMNode {
  let content = blocks(item.children, ctx);
  // List items must start with a paragraph in the editor schema.
  if (content[0]?.type !== NODE.paragraph) content = [emptyParagraph(), ...content];
  return attrs ? { type, attrs, content } : { type, content };
}

function table(node: Table, ctx: Ctx): PMNode {
  const align = (node.align ?? []) as TableAlign[];
  return {
    type: NODE.table,
    content: node.children.map((row, rowIndex) => ({
      type: NODE.tableRow,
      content: row.children.map((cell, colIndex) => ({
        type: rowIndex === 0 ? NODE.tableHeader : NODE.tableCell,
        attrs: { colspan: 1, rowspan: 1, colwidth: null, align: align[colIndex] ?? null },
        content: [withContent({ type: NODE.paragraph }, inline(cell.children, ctx, []))],
      })),
    })),
  };
}

function inline(nodes: readonly PhrasingContent[], ctx: Ctx, marks: PMMark[]): PMNode[] {
  const out: PMNode[] = [];
  for (const node of nodes) {
    switch (node.type) {
      case 'text':
        pushText(out, node.value, marks);
        break;
      case 'strong':
        out.push(...inline(node.children, ctx, addMark(marks, { type: 'bold' })));
        break;
      case 'emphasis':
        out.push(...inline(node.children, ctx, addMark(marks, { type: 'italic' })));
        break;
      case 'delete':
        out.push(...inline(node.children, ctx, addMark(marks, { type: 'strike' })));
        break;
      case 'inlineCode':
        pushText(out, node.value, addMark(marks, { type: 'code' }));
        break;
      case 'link':
        out.push(
          ...inline(node.children, ctx, addMark(marks, linkMark(node.url, node.title ?? null))),
        );
        break;
      case 'linkReference': {
        const def = ctx.definitions.get(node.identifier.toLowerCase());
        const childMarks = def ? addMark(marks, linkMark(def.url, def.title)) : marks;
        out.push(...inline(node.children, ctx, childMarks));
        break;
      }
      case 'break':
        out.push({ type: NODE.hardBreak });
        break;
      case 'image':
      case 'imageReference': {
        // Images nested in headings, links or table cells cannot be blocks; keep them as links.
        const image = asImage(node, ctx);
        if (image) {
          const label = String(image.attrs?.alt || 'image');
          pushText(out, label, addMark(marks, linkMark(String(image.attrs?.src ?? ''), null)));
        }
        break;
      }
      case 'html':
        pushText(out, node.value, marks);
        break;
      case 'footnoteReference':
        pushText(out, `[^${node.label ?? node.identifier}]`, marks);
        break;
      default:
        break;
    }
  }
  return out;
}

function linkMark(href: string, title: string | null): PMMark {
  return { type: 'link', attrs: { href, title } };
}

function addMark(marks: PMMark[], mark: PMMark): PMMark[] {
  return marks.some((m) => m.type === mark.type) ? marks : [...marks, mark];
}

function pushText(out: PMNode[], text: string, marks: PMMark[]): void {
  if (!text) return;
  const node: PMNode = { type: NODE.text, text };
  if (marks.length) node.marks = marks.map((m) => ({ ...m }));
  out.push(node);
}
