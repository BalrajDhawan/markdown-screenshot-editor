export * from './config.js';
export * from './pm.js';
export * from './parse.js';
export * from './serialize.js';
export * from './images.js';
export * from './text.js';

import { markdownToDoc } from './parse.js';
import { docToMarkdown } from './serialize.js';

/** Bring arbitrary markdown into the canonical form the editor writes. */
export function normalizeMarkdown(markdown: string): string {
  return docToMarkdown(markdownToDoc(markdown));
}
