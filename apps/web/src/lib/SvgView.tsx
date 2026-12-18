import { createElement, type ReactElement } from 'react';
import type { SvgChild, SvgElement } from '@mse/shared/render';

/** `stroke-width` -> `strokeWidth`, `xlink:href` -> `xlinkHref` (React's SVG prop names). */
function reactProp(name: string): string {
  return name.replace(/[-:]([a-z])/g, (_, c: string) => c.toUpperCase());
}

/** `"image-rendering:pixelated"` -> `{ imageRendering: 'pixelated' }` (React needs an object). */
export function styleObject(css: string): Record<string, string> {
  const style: Record<string, string> = {};
  for (const declaration of css.split(';')) {
    const colon = declaration.indexOf(':');
    if (colon < 1) continue;
    const property = declaration.slice(0, colon).trim();
    style[property.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase())] = declaration
      .slice(colon + 1)
      .trim();
  }
  return style;
}

function toReact(node: SvgChild, key: number): ReactElement | string {
  if (typeof node === 'string') return node;
  const props: Record<string, unknown> = { key };
  for (const [name, value] of Object.entries(node.attrs)) {
    if (name === 'xmlns' || name === 'xmlns:xlink') continue;
    props[reactProp(name)] = name === 'style' ? styleObject(String(value)) : value;
  }
  return createElement(node.tag, props, ...node.children.map(toReact));
}

/** Renders a shared-renderer SVG tree as React elements (so React can diff it while editing). */
export function SvgView({
  tree,
  className,
  style,
}: {
  tree: SvgElement;
  className?: string;
  style?: React.CSSProperties;
}) {
  const element = toReact(tree, 0) as ReactElement<Record<string, unknown>>;
  return createElement('svg', { ...element.props, key: undefined, className, style });
}
