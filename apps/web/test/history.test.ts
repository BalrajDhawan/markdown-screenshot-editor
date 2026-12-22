import { describe, expect, it } from 'vitest';
import type { ImageEdit } from '@mse/shared';
import {
  canRedo,
  canUndo,
  historyReducer,
  initHistory,
  type HistoryState,
} from '../src/screenshot/history';
import {
  addAnnotation,
  createShape,
  DEFAULT_STYLE,
  removeAnnotation,
  replaceAnnotation,
  setCrop,
  translate,
} from '../src/screenshot/model';

const image = { width: 1000, height: 600 };
const empty: ImageEdit = { crop: null, annotations: [] };
const rect = createShape('rect', 'a', { x: 10, y: 10 }, { x: 110, y: 60 }, DEFAULT_STYLE, 1);

function run(
  state: HistoryState,
  ...actions: Parameters<typeof historyReducer>[1][]
): HistoryState {
  return actions.reduce(historyReducer, state);
}

describe('screenshot editor history', () => {
  it('undoes and redoes commits in order', () => {
    const withRect = addAnnotation(empty, rect);
    const cropped = setCrop(withRect, { x: 0, y: 0, width: 500, height: 300 }, image);
    let s = run(
      initHistory(empty),
      { type: 'commit', edit: withRect },
      { type: 'commit', edit: cropped },
    );
    expect(s.present.crop).toEqual({ x: 0, y: 0, width: 500, height: 300 });
    s = run(s, { type: 'undo' });
    expect(s.present).toEqual(withRect);
    s = run(s, { type: 'undo' });
    expect(s.present).toEqual(empty);
    expect(canUndo(s)).toBe(false);
    s = run(s, { type: 'redo' }, { type: 'redo' });
    expect(s.present).toEqual(cropped);
    expect(canRedo(s)).toBe(false);
  });

  it('records a whole drag gesture as one entry', () => {
    const start = addAnnotation(empty, rect);
    let s = run(initHistory(start), { type: 'beginGesture' });
    for (let i = 1; i <= 20; i++)
      s = run(s, { type: 'preview', edit: replaceAnnotation(start, translate(rect, i, i)) });
    s = run(s, { type: 'endGesture' });
    expect(s.past).toHaveLength(1);
    expect(s.present.annotations[0]).toMatchObject({ x: 30, y: 30 });
    s = run(s, { type: 'undo' });
    expect(s.present).toEqual(start);
  });

  it('does not record no-op gestures or commits', () => {
    let s = run(
      initHistory(empty),
      { type: 'beginGesture' },
      { type: 'endGesture' },
      { type: 'commit', edit: empty },
    );
    expect(s.past).toHaveLength(0);
    s = run(s, { type: 'commit', edit: { crop: null, annotations: [] } });
    expect(s.past).toHaveLength(0);
  });

  it('cancels a gesture back to where it started', () => {
    const start = addAnnotation(empty, rect);
    const s = run(
      initHistory(start),
      { type: 'beginGesture' },
      { type: 'preview', edit: removeAnnotation(start, 'a') },
      { type: 'cancelGesture' },
    );
    expect(s.present).toEqual(start);
    expect(s.past).toHaveLength(0);
  });

  it('clears redo after a new change', () => {
    const one = addAnnotation(empty, rect);
    let s = run(initHistory(empty), { type: 'commit', edit: one }, { type: 'undo' });
    expect(canRedo(s)).toBe(true);
    s = run(s, {
      type: 'commit',
      edit: setCrop(empty, { x: 1, y: 1, width: 10, height: 10 }, image),
    });
    expect(canRedo(s)).toBe(false);
  });

  it('blocks undo while a gesture is in progress', () => {
    let s = run(
      initHistory(empty),
      { type: 'commit', edit: addAnnotation(empty, rect) },
      { type: 'beginGesture' },
    );
    s = run(s, { type: 'undo' });
    expect(s.present.annotations).toHaveLength(1);
  });

  describe('seeding from saved states', () => {
    const one = addAnnotation(empty, rect);
    const two = addAnnotation(one, { ...rect, id: 'b' });
    const three = setCrop(two, { x: 0, y: 0, width: 400, height: 300 }, image);

    it('undoes back past the last save and redoes forward again', () => {
      // Saved revs: empty -> one -> two -> three (the editor opened at three).
      let s = run(initHistory(three), { type: 'seed', saved: [empty, one, two, three] });
      expect(s.past).toEqual([empty, one, two]);
      s = run(s, { type: 'undo' }, { type: 'undo' }, { type: 'undo' });
      expect(s.present).toEqual(empty);
      expect(canUndo(s)).toBe(false);
      s = run(s, { type: 'redo' }, { type: 'redo' });
      expect(s.present).toEqual(two);
      expect(canRedo(s)).toBe(true);
    });

    it('keeps edits made before the saved states arrived on top of them', () => {
      const moved = replaceAnnotation(two, translate(rect, 5, 5));
      let s = run(initHistory(two), { type: 'commit', edit: moved });
      s = run(s, { type: 'seed', saved: [empty, one, two] });
      expect(s.past).toEqual([empty, one, two]);
      expect(s.present).toEqual(moved);
    });

    it('collapses repeated saved states and seeds only once', () => {
      let s = run(initHistory(two), { type: 'seed', saved: [one, one, two, two] });
      expect(s.past).toEqual([one]);
      s = run(s, { type: 'seed', saved: [empty, one, two] });
      expect(s.past).toEqual([one]);
    });

    it('seeds again after a reset (another tab saved; "Load theirs")', () => {
      let s = run(initHistory(two), { type: 'seed', saved: [empty, one, two] });
      s = run(s, { type: 'reset', edit: three }, { type: 'seed', saved: [empty, one, two, three] });
      expect(s.past).toEqual([empty, one, two]);
      expect(s.present).toEqual(three);
    });

    it('keeps the base of a gesture in progress when seeding', () => {
      const moved = replaceAnnotation(two, translate(rect, 9, 9));
      let s = run(initHistory(two), { type: 'beginGesture' }, { type: 'preview', edit: moved });
      s = run(s, { type: 'seed', saved: [empty, one, two] }, { type: 'endGesture' });
      expect(s.past).toEqual([empty, one, two]);
      expect(s.present).toEqual(moved);
    });

    it('lets an undone state be committed again as a new step (history is not rewritten)', () => {
      let s = run(initHistory(two), { type: 'seed', saved: [empty, one, two] });
      s = run(s, { type: 'undo' }, { type: 'commit', edit: removeAnnotation(one, 'a') });
      expect(s.past).toEqual([empty, one]);
      expect(s.future).toEqual([]);
    });
  });
});
