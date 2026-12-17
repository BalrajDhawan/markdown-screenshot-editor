import type { Annotation, BlurAnnotation, ImageEdit, TextAnnotation } from '../schemas.js';
import {
  arrowGeometry,
  pixelRect,
  expandRect,
  TEXT_FIRST_BASELINE,
  TEXT_LINE_HEIGHT,
  visibleRect,
  type Rect,
  type Size,
} from './geometry.js';
import { h, type SvgChild, type SvgElement } from './svgTree.js';

/**
 * Bump when the visual output of this renderer changes. It is part of the PDF
 * cache key, so stale cached PDFs are never served after a rendering change.
 */
export const RENDERER_VERSION = 3;

export const ANNOTATION_FONT_FAMILY = "Inter, 'Inter Variable', Arial, sans-serif";

export interface RenderInput {
  /** Natural size of the ORIGINAL image. */
  image: Size;
  edit: ImageEdit;
  /**
   * live:  `href` is the original image; crop is a viewBox and blur is an SVG filter.
   * baked: `href` is a raster that already has crop and blur applied (server
   *        prepared), so redacted pixels never reach the output. Only vector
   *        annotations are drawn on top.
   */
  mode: 'live' | 'baked';
  href: string;
  /** Unique per rendered instance; used to namespace filter/clip ids in a shared DOM. */
  idPrefix: string;
  /** Title for accessibility (image alt text). */
  title?: string;
  /** Hide the crop (show the full image) — used by the crop tool in the editor. */
  ignoreCrop?: boolean;
  /**
   * Baked mode only: leave out the raster so callers can place it themselves
   * (as an <img> in print HTML, or a composite in the flattener) under the vectors.
   */
  omitImage?: boolean;
  /**
   * Live mode: precomputed mosaics (image URLs) for pixelate annotations, by
   * annotation id, made with `pixelateRegion` so they match exported pixels.
   * Without one, a pixelate region falls back to an approximate SVG filter.
   */
  mosaics?: Readonly<Record<string, string>>;
}

/**
 * Builds the SVG for an edited image. This one function decides how an edited
 * screenshot looks in the editor, in the flattened image endpoint and in PDFs.
 */
export function renderEditedImage(input: RenderInput): SvgElement {
  const { image, edit, mode, href, idPrefix } = input;
  const view = input.ignoreCrop ? { x: 0, y: 0, ...image } : visibleRect(edit, image);
  const defs: SvgElement[] = [];
  const layers: SvgChild[] = [];

  if (mode === 'live') {
    layers.push(imageElement(href, { x: 0, y: 0, ...image }));
    for (const blur of edit.annotations.filter(isBlur)) {
      const mosaic = blur.mode === 'pixelate' ? input.mosaics?.[blur.id] : undefined;
      layers.push(
        mosaic
          ? mosaicImage(mosaic, pixelRect(blur, image))
          : liveBlur(blur, href, image, `${idPrefix}-${blur.id}`, defs),
      );
    }
  } else if (!input.omitImage) {
    layers.push(imageElement(href, view));
  }

  for (const annotation of edit.annotations) {
    const shape = renderShape(annotation);
    if (shape) {
      shape.attrs['data-annotation'] = annotation.id;
      layers.push(shape);
    }
  }

  const children: SvgChild[] = [];
  if (input.title) children.push(h('title', {}, [input.title]));
  if (defs.length) children.push(h('defs', {}, defs));
  children.push(...layers);

  return h(
    'svg',
    {
      xmlns: 'http://www.w3.org/2000/svg',
      'xmlns:xlink': 'http://www.w3.org/1999/xlink',
      viewBox: `${view.x} ${view.y} ${view.width} ${view.height}`,
      width: view.width,
      height: view.height,
      role: 'img',
    },
    children,
  );
}

function isBlur(a: Annotation): a is BlurAnnotation {
  return a.type === 'blur';
}

function imageElement(href: string, rect: Rect): SvgElement {
  return h('image', {
    href,
    'xlink:href': href,
    x: rect.x,
    y: rect.y,
    width: rect.width,
    height: rect.height,
    preserveAspectRatio: 'none',
  });
}

/**
 * Live blur: a copy of the image, filtered inside a region expanded by 3 sigma
 * (so edges sample real neighbours), then clipped to the blur rectangle.
 */
function mosaicImage(href: string, rect: Rect): SvgElement {
  const element = imageElement(href, rect);
  element.attrs.style = 'image-rendering:pixelated';
  return element;
}

function liveBlur(
  blur: BlurAnnotation,
  href: string,
  image: Size,
  id: string,
  defs: SvgElement[],
): SvgElement {
  const rect = { x: blur.x, y: blur.y, width: blur.width, height: blur.height };
  const region = expandRect(rect, blur.mode === 'blur' ? blur.strength * 3 : 0);
  const filterId = `${id}-f`;
  const clipId = `${id}-c`;
  const regionAttrs = {
    id: filterId,
    filterUnits: 'userSpaceOnUse',
    x: region.x,
    y: region.y,
    width: region.width,
    height: region.height,
  };
  const filter =
    blur.mode === 'blur'
      ? h('filter', regionAttrs, [h('feGaussianBlur', { stdDeviation: blur.strength })])
      : h(
          'filter',
          { ...regionAttrs, primitiveUnits: 'userSpaceOnUse' },
          pixelatePrimitives(rect, blur.strength),
        );
  defs.push(filter, h('clipPath', { id: clipId }, [h('rect', { ...rect })]));
  return h('g', { 'clip-path': `url(#${clipId})` }, [
    h('g', { filter: `url(#${filterId})` }, [imageElement(href, { x: 0, y: 0, ...image })]),
  ]);
}

/** Classic SVG mosaic: sample one pixel per block, then dilate it to fill the block. */
function pixelatePrimitives(rect: Rect, block: number): SvgElement[] {
  const size = Math.max(2, Math.round(block));
  const half = Math.floor(size / 2);
  return [
    h('feFlood', {
      x: rect.x + half,
      y: rect.y + half,
      width: 1,
      height: 1,
      'flood-color': '#000',
    }),
    h('feComposite', { x: rect.x, y: rect.y, width: size, height: size }),
    h('feTile', { result: 'grid' }),
    h('feComposite', { in: 'SourceGraphic', in2: 'grid', operator: 'in' }),
    h('feMorphology', { operator: 'dilate', radius: half }),
  ];
}

function renderShape(a: Annotation): SvgElement | null {
  switch (a.type) {
    case 'rect':
      return h('rect', {
        x: a.x,
        y: a.y,
        width: a.width,
        height: a.height,
        fill: a.fill ?? 'none',
        stroke: a.stroke,
        'stroke-width': a.strokeWidth,
        'stroke-linejoin': 'round',
      });
    case 'ellipse':
      return h('ellipse', {
        cx: a.x + a.width / 2,
        cy: a.y + a.height / 2,
        rx: a.width / 2,
        ry: a.height / 2,
        fill: a.fill ?? 'none',
        stroke: a.stroke,
        'stroke-width': a.strokeWidth,
      });
    case 'line':
      return h('line', {
        x1: a.x1,
        y1: a.y1,
        x2: a.x2,
        y2: a.y2,
        stroke: a.stroke,
        'stroke-width': a.strokeWidth,
        'stroke-linecap': 'round',
      });
    case 'arrow': {
      const { shaftEnd, head } = arrowGeometry(a.x1, a.y1, a.x2, a.y2, a.strokeWidth);
      return h('g', {}, [
        h('line', {
          x1: a.x1,
          y1: a.y1,
          x2: shaftEnd.x,
          y2: shaftEnd.y,
          stroke: a.stroke,
          'stroke-width': a.strokeWidth,
          'stroke-linecap': 'round',
        }),
        h('polygon', {
          points: head.map((p) => `${round(p.x)},${round(p.y)}`).join(' '),
          fill: a.stroke,
          stroke: a.stroke,
          'stroke-width': Math.max(1, a.strokeWidth / 3),
          'stroke-linejoin': 'round',
        }),
      ]);
    }
    case 'text':
      return renderText(a);
    case 'blur':
      return null;
  }
}

function renderText(a: TextAnnotation): SvgElement {
  const lines = a.text.split('\n');
  return h(
    'text',
    {
      x: a.x,
      y: a.y,
      fill: a.color,
      'font-family': ANNOTATION_FONT_FAMILY,
      'font-size': a.fontSize,
      'font-weight': a.bold ? 700 : 500,
      'xml:space': 'preserve',
    },
    lines.map((line, i) =>
      h('tspan', { x: a.x, y: a.y + a.fontSize * (TEXT_FIRST_BASELINE + i * TEXT_LINE_HEIGHT) }, [
        line || ' ',
      ]),
    ),
  );
}

function round(n: number): number {
  return Math.round(n * 1000) / 1000;
}
