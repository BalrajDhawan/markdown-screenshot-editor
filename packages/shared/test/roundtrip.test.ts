import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { docToMarkdown, markdownToDoc, parseMarkdownToMdast } from '../src/markdown/index.js';

const samplesDir = join(import.meta.dirname, '../../../samples');
const samples = readdirSync(samplesDir).map((name) => ({
  name,
  markdown: readFileSync(join(samplesDir, name, 'document.md'), 'utf8'),
}));

/** Structural fingerprint of a markdown document, ignoring formatting choices. */
function fingerprint(markdown: string): unknown {
  const strip = (node: Record<string, unknown>): unknown => {
    const { position: _p, spread: _s, ...rest } = node;
    if (Array.isArray(rest.children)) {
      rest.children = (rest.children as Record<string, unknown>[]).map(strip);
    }
    return rest;
  };
  return strip(parseMarkdownToMdast(markdown) as unknown as Record<string, unknown>);
}

describe.each(samples)('markdown round-trip: $name', ({ markdown }) => {
  const once = docToMarkdown(markdownToDoc(markdown));

  it('is idempotent after the first normalization', () => {
    expect(docToMarkdown(markdownToDoc(once))).toBe(once);
  });

  it('loses no content', () => {
    expect(fingerprint(once)).toEqual(fingerprint(markdown));
  });
});

describe('markdown round-trip: constructs', () => {
  const cases: Record<string, string> = {
    'nested lists': '- a\n  - b\n    1. c\n    2. d\n- e\n',
    'ordered start': '3. three\n4. four\n',
    'task list': '- [x] done\n- [ ] todo\n',
    'inline marks': 'a **bold *both*** and `code` and ~~gone~~ [link](https://x.y "T")\n',
    'code fence with language': '```ts\nconst a = 1;\n```\n',
    'code fence containing fences': '````md\n```js\nx\n```\n````\n',
    'table with alignment and pipes': '| a | b |\n| :- | -: |\n| `x \\| y` | **z** |\n',
    blockquote: '> quote\n>\n> - item\n',
    'hard break': 'line one\\\nline two\n',
    image: '![alt text](/api/images/img_abcdef12 "title")\n',
    'image between text': 'before ![a](/x.png) after\n',
    footnotes:
      'Text with a note[^1] and another[^note].\n\n[^1]: The first note.\n\n[^note]: Second, with **bold**.\n',
  };
  it.each(Object.entries(cases))('%s', (_name, input) => {
    const once = docToMarkdown(markdownToDoc(input));
    expect(docToMarkdown(markdownToDoc(once))).toBe(once);
    if (_name !== 'image between text') expect(fingerprint(once)).toEqual(fingerprint(input));
  });

  it('splits images out of paragraphs as blocks', () => {
    expect(docToMarkdown(markdownToDoc('before ![a](/x.png) after\n'))).toBe(
      'before\n\n![a](/x.png)\n\nafter\n',
    );
  });
});
