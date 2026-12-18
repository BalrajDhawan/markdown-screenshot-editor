import { describe, expect, it } from 'vitest';
import {
  EMPTY_EDIT,
  joinSummary,
  summarizeEdit,
  type Annotation,
  type ImageEdit,
} from '../src/index.js';

const arrow = (id: string, x = 10): Annotation => ({
  id,
  type: 'arrow',
  x1: x,
  y1: 10,
  x2: x + 50,
  y2: 60,
  stroke: '#ff0000',
  strokeWidth: 4,
});
const blur = (id: string, mode: 'blur' | 'pixelate' = 'blur'): Annotation => ({
  id,
  type: 'blur',
  x: 0,
  y: 0,
  width: 40,
  height: 20,
  mode,
  strength: 8,
});
const rect = (id: string, width = 30): Annotation => ({
  id,
  type: 'rect',
  x: 5,
  y: 5,
  width,
  height: 30,
  stroke: '#000000',
  strokeWidth: 2,
  fill: null,
});
const text = (id: string, value: string): Annotation => ({
  id,
  type: 'text',
  x: 1,
  y: 1,
  text: value,
  fontSize: 20,
  color: '#111111',
  bold: false,
});
const edit = (annotations: Annotation[], crop: ImageEdit['crop'] = null): ImageEdit => ({
  crop,
  annotations,
});

describe('summarizeEdit', () => {
  it('reports nothing for identical edits', () => {
    expect(summarizeEdit(edit([arrow('a')]), edit([arrow('a')]))).toEqual([]);
  });

  it('names added and deleted annotations', () => {
    expect(summarizeEdit(EMPTY_EDIT, edit([blur('b')]))).toEqual(['Blur added']);
    expect(summarizeEdit(EMPTY_EDIT, edit([blur('b', 'pixelate')]))).toEqual(['Pixelation added']);
    expect(summarizeEdit(edit([rect('r')]), EMPTY_EDIT)).toEqual(['Rectangle deleted']);
  });

  it('groups repeats into counts', () => {
    expect(summarizeEdit(EMPTY_EDIT, edit([arrow('a'), arrow('b'), arrow('c')]))).toEqual([
      '3 arrows added',
    ]);
  });

  it('tells moves from resizes', () => {
    expect(summarizeEdit(edit([arrow('a')]), edit([arrow('a', 40)]))).toEqual(['Arrow moved']);
    expect(summarizeEdit(edit([rect('r')]), edit([rect('r', 80)]))).toEqual(['Rectangle resized']);
    const bent = { ...arrow('a'), x2: 300 } as Annotation;
    expect(summarizeEdit(edit([arrow('a')]), edit([bent]))).toEqual(['Arrow resized']);
  });

  it('reports style-only changes', () => {
    const red = { ...rect('r'), stroke: '#ff0000' } as Annotation;
    expect(summarizeEdit(edit([rect('r')]), edit([red]))).toEqual(['Rectangle restyled']);
  });

  it('quotes changed text and truncates long text', () => {
    expect(summarizeEdit(edit([text('t', 'Old')]), edit([text('t', 'Pay now')]))).toEqual([
      'Text changed to "Pay now"',
    ]);
    const long = summarizeEdit(edit([text('t', 'a')]), edit([text('t', 'x'.repeat(80))]))[0]!;
    expect(long.length).toBeLessThan(50);
    expect(long).toMatch(/…"$/);
  });

  it('describes crop changes', () => {
    const crop = { x: 0, y: 0, width: 10, height: 10 };
    expect(summarizeEdit(EMPTY_EDIT, edit([], crop))).toEqual(['Image cropped']);
    expect(summarizeEdit(edit([], crop), edit([], { ...crop, width: 20 }))).toEqual([
      'Crop changed',
    ]);
    expect(summarizeEdit(edit([], crop), EMPTY_EDIT)).toEqual(['Crop reset']);
  });

  it('reports a pure reorder', () => {
    expect(summarizeEdit(edit([arrow('a'), rect('r')]), edit([rect('r'), arrow('a')]))).toEqual([
      'Annotations reordered',
    ]);
  });

  it('reports every kind of change to one annotation', () => {
    const movedRed = { ...rect('r'), x: 50, stroke: '#ff0000' } as Annotation;
    expect(summarizeEdit(edit([rect('r')]), edit([movedRed]))).toEqual([
      'Rectangle moved',
      'Rectangle restyled',
    ]);
    const t = text('t', 'Old');
    const movedText = { ...t, x: 40, text: 'New' } as Annotation;
    expect(summarizeEdit(edit([t]), edit([movedText]))).toEqual([
      'Text changed to "New"',
      'Text moved',
    ]);
    const bigger = { ...t, fontSize: 40 } as Annotation;
    expect(summarizeEdit(edit([t]), edit([bigger]))).toEqual(['Text resized']);
  });

  it('combines several kinds of change in a stable order', () => {
    const before = edit([arrow('a'), rect('r')]);
    const after = edit([{ ...arrow('a', 90) }, blur('b')], { x: 1, y: 1, width: 5, height: 5 });
    expect(summarizeEdit(before, after)).toEqual([
      'Blur added',
      'Rectangle deleted',
      'Arrow moved',
      'Image cropped',
    ]);
  });
});

describe('joinSummary', () => {
  it('joins lines into one phrase and shortens long lists', () => {
    expect(joinSummary(['Blur added', 'Crop changed'])).toBe('Blur added, crop changed');
    expect(joinSummary(['A', 'B', 'C', 'D', 'E'])).toBe('A, b, c and 2 more');
    expect(joinSummary([])).toBe('no visible change');
  });
});
