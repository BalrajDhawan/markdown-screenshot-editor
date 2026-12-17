import type { ImageEdit } from '@mse/shared';
import { editsEqual } from './model';

/**
 * Undo/redo command stack over ImageEdit snapshots. A pointer gesture (drag,
 * resize, crop adjust) previews many intermediate states but records a single
 * history entry when it ends.
 */
export interface HistoryState {
  present: ImageEdit;
  past: ImageEdit[];
  future: ImageEdit[];
  /** State before the current gesture started, if one is in progress. */
  gestureBase: ImageEdit | null;
}

export type HistoryAction =
  | { type: 'commit'; edit: ImageEdit }
  | { type: 'beginGesture' }
  | { type: 'preview'; edit: ImageEdit }
  | { type: 'endGesture' }
  | { type: 'cancelGesture' }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'reset'; edit: ImageEdit };

const LIMIT = 200;

export function initHistory(edit: ImageEdit): HistoryState {
  return { present: edit, past: [], future: [], gestureBase: null };
}

function push(state: HistoryState, previous: ImageEdit, next: ImageEdit): HistoryState {
  if (editsEqual(previous, next)) return { ...state, present: next, gestureBase: null };
  return {
    present: next,
    past: [...state.past, previous].slice(-LIMIT),
    future: [],
    gestureBase: null,
  };
}

export function historyReducer(state: HistoryState, action: HistoryAction): HistoryState {
  switch (action.type) {
    case 'commit':
      return push(state, state.gestureBase ?? state.present, action.edit);
    case 'beginGesture':
      return { ...state, gestureBase: state.gestureBase ?? state.present };
    case 'preview':
      return { ...state, present: action.edit };
    case 'endGesture':
      return state.gestureBase ? push(state, state.gestureBase, state.present) : state;
    case 'cancelGesture':
      return state.gestureBase
        ? { ...state, present: state.gestureBase, gestureBase: null }
        : state;
    case 'undo': {
      if (state.gestureBase || !state.past.length) return state;
      const previous = state.past[state.past.length - 1]!;
      return {
        present: previous,
        past: state.past.slice(0, -1),
        future: [state.present, ...state.future],
        gestureBase: null,
      };
    }
    case 'redo': {
      if (state.gestureBase || !state.future.length) return state;
      const [next, ...rest] = state.future;
      return {
        present: next!,
        past: [...state.past, state.present],
        future: rest,
        gestureBase: null,
      };
    }
    case 'reset':
      return initHistory(action.edit);
  }
}

export const canUndo = (s: HistoryState) => s.past.length > 0 && !s.gestureBase;
export const canRedo = (s: HistoryState) => s.future.length > 0 && !s.gestureBase;
