import type { Options as StringifyOptions } from 'remark-stringify';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import remarkStringify from 'remark-stringify';
import { unified } from 'unified';
import type { Root } from 'mdast';

/**
 * Single place that defines which markdown dialect the app reads and writes.
 * The editor bridge, the server print pipeline and the tests all use these.
 */
export const stringifyOptions: StringifyOptions = {
  bullet: '-',
  bulletOther: '*',
  emphasis: '*',
  strong: '*',
  fence: '`',
  fences: true,
  listItemIndent: 'one',
  rule: '-',
  ruleRepetition: 3,
  incrementListMarker: true,
  setext: false,
  closeAtx: false,
  resourceLink: true,
};

export const gfmOptions = { singleTilde: false } as const;

export function parseMarkdownToMdast(markdown: string): Root {
  return unified().use(remarkParse).use(remarkGfm, gfmOptions).parse(markdown);
}

export function stringifyMdast(root: Root): string {
  return unified()
    .use(remarkGfm, gfmOptions)
    .use(remarkStringify, stringifyOptions)
    .stringify(root);
}
