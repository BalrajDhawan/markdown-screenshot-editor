import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { renderEditedImage } from '@mse/shared/render';
import { SvgView, styleObject } from '../src/lib/SvgView';

describe('SvgView', () => {
  it('turns inline CSS into a React style object', () => {
    expect(styleObject('image-rendering:pixelated; stroke-width: 2')).toEqual({
      imageRendering: 'pixelated',
      strokeWidth: '2',
    });
  });

  it('renders every annotation type, including pixelate mosaics, without throwing', () => {
    const tree = renderEditedImage({
      image: { width: 200, height: 100 },
      mode: 'live',
      href: '/a.png',
      idPrefix: 't',
      mosaics: { p: 'data:image/png;base64,AA==' },
      edit: {
        crop: { x: 10, y: 10, width: 150, height: 80 },
        annotations: [
          {
            id: 'p',
            type: 'blur',
            x: 10,
            y: 10,
            width: 40,
            height: 20,
            mode: 'pixelate',
            strength: 8,
          },
          { id: 'b', type: 'blur', x: 60, y: 10, width: 40, height: 20, mode: 'blur', strength: 4 },
          {
            id: 'r',
            type: 'rect',
            x: 1,
            y: 1,
            width: 9,
            height: 9,
            stroke: '#E5484D',
            strokeWidth: 2,
            fill: null,
          },
          {
            id: 'e',
            type: 'ellipse',
            x: 1,
            y: 1,
            width: 9,
            height: 9,
            stroke: '#E5484D',
            strokeWidth: 2,
            fill: null,
          },
          {
            id: 'a',
            type: 'arrow',
            x1: 0,
            y1: 0,
            x2: 50,
            y2: 50,
            stroke: '#E5484D',
            strokeWidth: 2,
          },
          {
            id: 'l',
            type: 'line',
            x1: 0,
            y1: 0,
            x2: 50,
            y2: 50,
            stroke: '#E5484D',
            strokeWidth: 2,
          },
          {
            id: 't',
            type: 'text',
            x: 5,
            y: 5,
            text: 'Hi\nthere',
            fontSize: 12,
            color: '#1C1A16',
            bold: true,
          },
        ],
      },
    });
    const html = renderToStaticMarkup(<SvgView tree={tree} />);
    expect(html).toContain('image-rendering:pixelated');
    expect(html).toContain('feGaussianBlur');
  });
});
