/**
 * A tiny framework-neutral SVG tree. The renderer builds this tree once; the
 * server serializes it to a string and the web app maps it to React elements.
 */
export type SvgAttrs = Record<string, string | number>;

export interface SvgElement {
  tag: string;
  attrs: SvgAttrs;
  children: SvgChild[];
}

export type SvgChild = SvgElement | string;

export function h(tag: string, attrs: SvgAttrs = {}, children: SvgChild[] = []): SvgElement {
  return { tag, attrs, children };
}

const escapeMap: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
};

export function escapeXml(value: string): string {
  return value.replace(/[&<>"]/g, (c) => escapeMap[c]!);
}

/** Numbers are written with at most 3 decimals so output is stable across platforms. */
export function formatNumber(value: number): string {
  const rounded = Math.round(value * 1000) / 1000;
  return Object.is(rounded, -0) ? '0' : String(rounded);
}

export function toSvgString(node: SvgChild): string {
  if (typeof node === 'string') return escapeXml(node);
  const attrs = Object.entries(node.attrs)
    .map(([k, v]) => ` ${k}="${escapeXml(typeof v === 'number' ? formatNumber(v) : v)}"`)
    .join('');
  if (!node.children.length) return `<${node.tag}${attrs}/>`;
  return `<${node.tag}${attrs}>${node.children.map(toSvgString).join('')}</${node.tag}>`;
}
