import type { ImageEdit } from '@mse/shared';
import { editsEqual } from './model';

/**
 * Undo/redo command stack over ImageEdit snapshots. A pointer gesture (drag,
 * resize, crop adjust) previews many intermediate states but records a single
 * history entry when it ends.
 *
 * When the editor opens, the stack is seeded with the image's earlier saved
 * states (from the server), so undo keeps going back past the last save.
 */
export interface HistoryState {
  present: ImageEdit;
  past: ImageEdit[];
  future: ImageEdit[];
  /** State before the current gesture started, if one is in progress. */
  gestureBase: ImageEdit | null;
  /** Earlier saved states have been put under the session's own undo steps. */
  seeded: boolean;
}

export type HistoryAction =
  | { type: 'commit'; edit: ImageEdit }
  | { type: 'beginGesture' }
  | { type: 'preview'; edit: ImageEdit }
  | { type: 'endGesture' }
  | { type: 'cancelGesture' }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'reset'; edit: ImageEdit }
  /** Saved states older than the one the editor opened with, oldest first. */
  | { type: 'seed'; saved: ImageEdit[] };

const LIMIT = 200;

export function initHistory(edit: ImageEdit): HistoryState {
  return { present: edit, past: [], future: [], gestureBase: null, seeded: false };
}

function push(state: HistoryState, previous: ImageEdit, next: ImageEdit): HistoryState {
  if (editsEqual(previous, next)) return { ...state, present: next, gestureBase: null };
  return {
    ...state,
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
        ...state,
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
        ...state,
        present: next!,
        past: [...state.past, state.present],
        future: rest,
        gestureBase: null,
      };
    }
    case 'reset':
      return initHistory(action.edit);
    case 'seed':
      return state.seeded ? state : seed(state, action.saved);
  }
}

export const canUndo = (s: HistoryState) => s.past.length > 0 && !s.gestureBase;
export const canRedo = (s: HistoryState) => s.future.length > 0 && !s.gestureBase;

/**
 * Put saved states underneath the steps taken in this session. Consecutive
 * duplicates collapse, and a saved state equal to the session's starting point
 * is dropped, so every undo step changes something.
 */
function seed(state: HistoryState, saved: readonly ImageEdit[]): HistoryState {
  const start = state.past[0] ?? state.gestureBase ?? state.present;
  const older: ImageEdit[] = [];
  for (const edit of saved) {
    const last = older[older.length - 1];
    if (!last || !editsEqual(last, edit)) older.push(edit);
  }
  while (older.length && editsEqual(older[older.length - 1]!, start)) older.pop();
  const room = Math.max(0, LIMIT - state.past.length);
  return {
    ...state,
    past: [...older.slice(older.length - room), ...state.past],
    seeded: true,
  };
}
