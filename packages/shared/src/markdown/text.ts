import { parseMarkdownToMdast } from './config.js';

interface AnyNode {
  type: string;
  value?: unknown;
  alt?: unknown;
  depth?: number;
  children?: AnyNode[];
}

function parse(markdown: string): AnyNode {
  return parseMarkdownToMdast(markdown) as unknown as AnyNode;
}

/** Visible words of a markdown document (code included, URLs and syntax excluded). */
export function markdownWords(markdown: string): string[] {
  const parts: string[] = [];
  const walk = (node: AnyNode) => {
    if (typeof node.value === 'string' && node.type !== 'html') parts.push(node.value);
    if (node.type === 'image' && typeof node.alt === 'string') parts.push(node.alt);
    node.children?.forEach(walk);
  };
  walk(parse(markdown));
  return parts.join(' ').split(/\s+/).filter(Boolean);
}

/** First level-1 heading text, used to derive a document title. */
export function firstHeadingText(markdown: string): string | null {
  for (const node of parse(markdown).children ?? []) {
    if (node.type === 'heading' && node.depth === 1) return collectText(node).trim() || null;
  }
  return null;
}

function collectText(node: AnyNode): string {
  if (typeof node.value === 'string') return node.value;
  return (node.children ?? []).map(collectText).join('');
}
