import type { Image, Root } from 'mdast';
import { parseMarkdownToMdast, stringifyMdast } from './config.js';

const IMAGE_PATH = /^\/api\/images\/(img_[A-Za-z0-9_-]{6,40})(?:[?#].*)?$/;

export function imageSrc(imageId: string): string {
  return `/api/images/${imageId}`;
}

/** Returns the image record id if `src` points at an app-managed image. */
export function imageIdFromSrc(src: string | null | undefined): string | null {
  if (!src) return null;
  const match = IMAGE_PATH.exec(src);
  return match ? match[1]! : null;
}

function visitImages(root: Root, fn: (image: Image) => void): void {
  const walk = (node: { type: string; children?: unknown[] }) => {
    if (node.type === 'image') fn(node as Image);
    for (const child of (node.children ?? []) as { type: string; children?: unknown[] }[])
      walk(child);
  };
  walk(root);
}

/**
 * Fast superset of the image ids in a markdown document (a plain text scan, so
 * ids mentioned inside code also match). Cheap enough for request handlers.
 */
export function scanImageIds(markdown: string): string[] {
  return [
    ...new Set(
      Array.from(markdown.matchAll(/\/api\/images\/(img_[A-Za-z0-9_-]{6,40})/g), (m) => m[1]!),
    ),
  ];
}

/** Image record ids referenced by a markdown document, in document order, without duplicates. */
export function collectImageIds(markdown: string): string[] {
  const ids = new Set<string>();
  visitImages(parseMarkdownToMdast(markdown), (image) => {
    const id = imageIdFromSrc(image.url);
    if (id) ids.add(id);
  });
  return [...ids];
}

/**
 * Rewrite image URLs (e.g. relative sample paths to image records).
 * `rewrite` returns the new URL or null to keep the original.
 */
export async function rewriteImageUrls(
  markdown: string,
  rewrite: (url: string) => Promise<string | null>,
): Promise<string> {
  const root = parseMarkdownToMdast(markdown);
  const images: Image[] = [];
  visitImages(root, (image) => images.push(image));
  for (const image of images) {
    const next = await rewrite(image.url);
    if (next) image.url = next;
  }
  return stringifyMdast(root);
}
