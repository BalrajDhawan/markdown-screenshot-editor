import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ImageHistoryEntry, ImageRecord } from '@mse/shared';
import { visibleRect } from '@mse/shared/render';
import { ApiError } from '../api/client';
import { imagesApi } from '../api/images';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { Icon } from '../components/Icon';
import { toast } from '../components/toasts';
import { primeImageRecord } from '../lib/imageStore';
import { relativeTime } from '../lib/time';
import { shortcut } from '../lib/platform';
import { Canvas } from './Canvas';
import { EditHistoryList } from './EditHistoryList';
import { canRedo, canUndo, historyReducer, initHistory } from './history';
import {
  applyStyle,
  DEFAULT_STYLE,
  editsEqual,
  findAnnotation,
  removeAnnotation,
  replaceAnnotation,
  scaleUnit,
  translate,
  type Style,
  type Tool,
} from './model';
import { HistoryControls, StyleControls, TOOLS, ToolPicker } from './Toolbar';
import './screenshot-editor.css';

const STYLE_KEY = 'mse.annotationStyle';

function loadStyle(): Style {
  try {
    return {
      ...DEFAULT_STYLE,
      ...(JSON.parse(localStorage.getItem(STYLE_KEY) ?? '{}') as Partial<Style>),
    };
  } catch {
    return DEFAULT_STYLE;
  }
}

interface Props {
  record: ImageRecord;
  documentId: string;
  onClose: () => void;
  /** Called after a successful save (e.g. to record a version). */
  onSaved?: (record: ImageRecord) => void;
  /**
   * Runs before the edit is sent: the document's pending autosave is flushed, so the
   * version recorded for this edit sees the document as it is (e.g. a just-pasted image).
   */
  beforeSave?: () => Promise<void>;
}

const HINTS: Record<Tool, string> = {
  select: 'Click to select. Drag to move, use handles to resize. Double-click text to edit.',
  rect: 'Drag to draw. Hold Shift for a square.',
  ellipse: 'Drag to draw. Hold Shift for a circle.',
  arrow: 'Drag from tail to tip. Hold Shift to snap to 45°.',
  line: 'Drag to draw. Hold Shift to snap to 45°.',
  text: 'Click to place text. Esc or Cmd/Ctrl+Enter to finish.',
  blur: 'Drag over sensitive details. Exported PDFs contain only the blurred pixels.',
  crop: 'Drag the handles or draw a new area. The original is kept, so crops can be reset any time.',
};

/** Full-screen workspace over the document (which stays mounted underneath). */
export function ScreenshotEditor({
  record: initial,
  documentId,
  onClose,
  onSaved,
  beforeSave,
}: Props) {
  const [record, setRecord] = useState(initial);
  const [history, dispatch] = useReducer(historyReducer, initial.edit, initHistory);
  const [tool, setToolState] = useState<Tool>('select');
  const [style, setStyleState] = useState(loadStyle);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const [zoom, setZoom] = useState<'fit' | number>('fit');
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 });
  const [saving, setSaving] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const [conflict, setConflict] = useState<ImageRecord | null>(null);
  const [savedStates, setSavedStates] = useState<ImageHistoryEntry[] | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(() => window.innerWidth >= 960);
  /** A saved state shown read-only on the canvas, from the History list. */
  const [previewing, setPreviewing] = useState<ImageHistoryEntry | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  // Leaving a preview (Restore, Back to editing, Esc, a list click) removes the focused
  // control; keep focus inside the dialog so keys never reach the document underneath.
  const wasPreviewing = useRef(false);
  useEffect(() => {
    if (wasPreviewing.current && !previewing) rootRef.current?.focus({ preventScroll: true });
    wasPreviewing.current = Boolean(previewing);
  }, [previewing]);

  // Load the image's saved states: they feed the History list and extend undo
  // back past the last save. Reloaded if the record is replaced (conflict).
  useEffect(() => {
    let live = true;
    setPreviewing(null);
    setSavedStates(null);
    setHistoryError(null);
    imagesApi.history(record.id).then(
      ({ entries }) => {
        if (!live) return;
        setSavedStates(entries);
        dispatch({
          type: 'seed',
          saved: entries.filter((e) => e.editRev <= record.editRev).map((e) => e.edit),
        });
      },
      (err: Error) => live && setHistoryError(err.message),
    );
    return () => {
      live = false;
    };
  }, [record.id, record.editRev]);

  // Take focus away from the document so no keystroke can reach it while editing.
  useEffect(() => {
    rootRef.current?.focus({ preventScroll: true });
  }, []);

  const edit = history.present;
  /** What the canvas shows: the working state, or a saved state being previewed. */
  const shown = previewing?.edit ?? edit;
  const image = { width: record.width, height: record.height };
  const unit = scaleUnit(image);
  const dirty = !editsEqual(edit, record.edit);
  const selected = findAnnotation(edit, selectedId);

  const view = tool === 'crop' ? { x: 0, y: 0, ...image } : visibleRect(shown, image);
  const fitScale = stageSize.width
    ? Math.min((stageSize.width - 64) / view.width, (stageSize.height - 64) / view.height, 2)
    : 0;
  const scale = zoom === 'fit' ? fitScale : zoom;

  useLayoutEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() =>
      setStageSize({ width: el.clientWidth, height: el.clientHeight }),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const setTool = useCallback((next: Tool) => {
    setToolState(next);
    setEditingTextId(null);
    if (next !== 'select') setSelectedId(null);
  }, []);

  const setStyle = (patch: Partial<Style>) => {
    const next = { ...style, ...patch };
    setStyleState(next);
    localStorage.setItem(STYLE_KEY, JSON.stringify(next));
    if (selected)
      dispatch({
        type: 'commit',
        edit: replaceAnnotation(edit, applyStyle(selected, patch, unit)),
      });
  };

  const deleteSelected = useCallback(() => {
    if (!selectedId) return;
    dispatch({ type: 'commit', edit: removeAnnotation(edit, selectedId) });
    setSelectedId(null);
  }, [edit, selectedId]);

  const finishText = (id: string, text: string) => {
    const a = findAnnotation(edit, id);
    if (a?.type === 'text') {
      const next = text.trim()
        ? replaceAnnotation(edit, { ...a, text: text.replace(/\s+$/, '') })
        : removeAnnotation(edit, id);
      dispatch({ type: 'preview', edit: next });
      if (!text.trim()) setSelectedId(null);
    }
    dispatch({ type: 'endGesture' });
    setEditingTextId(null);
  };

  const save = useCallback(
    async (baseEditRev = record.editRev) => {
      if (saving) return;
      setSaving(true);
      try {
        // Best effort: if the text cannot be saved (offline, conflict) the edit is still saved.
        await beforeSave?.().catch(() => {});
        const saved = await imagesApi.saveEdit(record.id, edit, baseEditRev, documentId);
        primeImageRecord(saved);
        onSaved?.(saved);
        onClose();
      } catch (err) {
        if (err instanceof ApiError && err.status === 409 && err.body.current)
          setConflict(err.body.current as ImageRecord);
        else toast(`Could not save the screenshot: ${(err as Error).message}`, { tone: 'error' });
      } finally {
        setSaving(false);
      }
    },
    [saving, record, edit, documentId, onSaved, onClose, beforeSave],
  );

  const preview = useCallback(
    (entry: ImageHistoryEntry | null) => {
      // Previewing what is already on the canvas is just editing.
      setPreviewing(entry && !editsEqual(entry.edit, edit) ? entry : null);
      setSelectedId(null);
      setEditingTextId(null);
      if (entry && tool === 'crop') setToolState('select');
    },
    [tool, edit],
  );

  /** Apply a saved state as a new, undoable step. Only this image changes. */
  const restorePreview = () => {
    if (!previewing) return;
    dispatch({ type: 'commit', edit: previewing.edit });
    setPreviewing(null);
    toast('Earlier state restored. Save to keep it, or undo.', { tone: 'success' });
  };

  const requestClose = useCallback(
    () => (dirty ? setConfirmClose(true) : onClose()),
    [dirty, onClose],
  );

  // Keyboard: tools, undo/redo, delete, nudge, save, close. Captured so the document never sees them.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (confirmClose || editingTextId) return;
      const mod = e.metaKey || e.ctrlKey;
      if (previewing) {
        // Read-only while previewing: Esc goes back to editing; editing shortcuts do nothing
        // (and must not reach the browser, e.g. Ctrl+S "Save page").
        const key = e.key.toLowerCase();
        if (e.key === 'Escape' || (mod && ['s', 'z', 'y', 'enter'].includes(key))) {
          e.preventDefault();
          e.stopPropagation();
          if (e.key === 'Escape') setPreviewing(null);
        }
        return;
      }
      const key = e.key.toLowerCase();
      const inField = (e.target as HTMLElement).closest('input, textarea, select');
      if (mod && key === 'z') {
        e.preventDefault();
        dispatch({ type: e.shiftKey ? 'redo' : 'undo' });
      } else if (mod && key === 'y') {
        e.preventDefault();
        dispatch({ type: 'redo' });
      } else if (mod && (key === 's' || key === 'enter')) {
        e.preventDefault();
        void save();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        if (tool === 'crop') setTool('select');
        else if (selectedId) setSelectedId(null);
        else requestClose();
      } else if (e.key === 'Enter' && tool === 'crop') {
        e.preventDefault();
        setTool('select');
      } else if ((e.key === 'Backspace' || e.key === 'Delete') && selectedId && !inField) {
        e.preventDefault();
        deleteSelected();
      } else if (e.key.startsWith('Arrow') && selected && !inField) {
        e.preventDefault();
        const step = (e.shiftKey ? 10 : 1) * unit;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        dispatch({ type: 'commit', edit: replaceAnnotation(edit, translate(selected, dx, dy)) });
      } else if (!mod && !e.altKey && !inField) {
        const match = TOOLS.find((t) => t.key.toLowerCase() === key);
        if (match) setTool(match.id);
        else if (key === '0') setZoom('fit');
        else if (key === '1') setZoom(1);
        else return;
        e.preventDefault();
      } else {
        return;
      }
      e.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [
    confirmClose,
    previewing,
    editingTextId,
    tool,
    selectedId,
    selected,
    edit,
    unit,
    save,
    requestClose,
    deleteSelected,
    setTool,
  ]);

  const styleKind = selected ? selected.type : tool === 'select' || tool === 'crop' ? 'none' : tool;
  const zoomBy = (factor: number) => setZoom(Math.min(4, Math.max(0.05, scale * factor)));

  return createPortal(
    <div
      ref={rootRef}
      tabIndex={-1}
      className="shot-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Screenshot editor"
    >
      <header className="shot-toolbar">
        {/* Editing is paused while a saved state is previewed: the controls would act on hidden work. */}
        <fieldset className="shot-edit-controls" disabled={Boolean(previewing)}>
          <ToolPicker tool={tool} onTool={setTool} />
          {tool === 'crop' ? (
            <div className="shot-group">
              <button
                className="btn btn-sm btn-outline"
                disabled={!edit.crop}
                onClick={() => dispatch({ type: 'commit', edit: { ...edit, crop: null } })}
              >
                Reset crop
              </button>
              <button className="btn btn-sm btn-secondary" onClick={() => setTool('select')}>
                Done <span className="kbd">Enter</span>
              </button>
            </div>
          ) : (
            <StyleControls kind={styleKind} style={style} onStyle={setStyle} />
          )}
          <HistoryControls
            canUndo={canUndo(history)}
            canRedo={canRedo(history)}
            onUndo={() => dispatch({ type: 'undo' })}
            onRedo={() => dispatch({ type: 'redo' })}
            canDelete={Boolean(selected)}
            onDelete={deleteSelected}
          />
        </fieldset>
        <div className="shot-spacer" />
        <button
          className={`btn btn-sm btn-ghost shot-history-toggle${showHistory ? ' is-on' : ''}`}
          aria-pressed={showHistory}
          onClick={() => setShowHistory((v) => !v)}
          title="Saved versions of this screenshot"
        >
          <Icon name="history" /> History
        </button>
        <div className="shot-group shot-zoom">
          <button
            className="icon-btn"
            aria-label="Zoom out"
            title="Zoom out"
            onClick={() => zoomBy(1 / 1.25)}
          >
            −
          </button>
          <button className="btn btn-sm btn-ghost" onClick={() => setZoom('fit')} title="Fit (0)">
            {Math.round(scale * 100)}%
          </button>
          <button
            className="icon-btn"
            aria-label="Zoom in"
            title="Zoom in"
            onClick={() => zoomBy(1.25)}
          >
            +
          </button>
        </div>
        <button className="btn btn-outline" onClick={requestClose}>
          Cancel
        </button>
        <button
          className="btn btn-primary"
          onClick={() => void save()}
          disabled={saving || Boolean(previewing)}
          title={`Save (${shortcut('Mod+S')})`}
        >
          {saving ? 'Saving…' : 'Save'}
        </button>
      </header>

      {conflict && (
        <div className="banner banner-warn" role="alert">
          <Icon name="alert" />
          <span>This screenshot was changed in another tab while you were editing.</span>
          <button
            className="btn btn-sm btn-outline"
            onClick={() => {
              setConflict(null);
              void save(conflict.editRev);
            }}
          >
            Overwrite with mine
          </button>
          <button
            className="btn btn-sm btn-ghost"
            onClick={() => {
              setRecord(conflict);
              primeImageRecord(conflict);
              dispatch({ type: 'reset', edit: conflict.edit });
              setConflict(null);
            }}
          >
            Load theirs
          </button>
        </div>
      )}

      {previewing && (
        <div className="banner banner-info shot-preview-bar" role="status">
          <Icon name="eye" />
          <span>
            Previewing the version saved {relativeTime(previewing.createdAt)}. Your current work is
            kept.
          </span>
          <button className="btn btn-sm btn-primary" onClick={restorePreview}>
            Restore this
          </button>
          <button className="btn btn-sm btn-ghost" onClick={() => preview(null)}>
            Back to editing <span className="kbd">Esc</span>
          </button>
        </div>
      )}

      <div className="shot-body">
        <div
          className={`shot-stage${zoom === 'fit' ? ' is-fit' : ''}${previewing ? ' is-previewing' : ''}`}
          ref={stageRef}
        >
          {scale > 0 && (
            <Canvas
              record={record}
              edit={shown}
              tool={tool}
              style={style}
              unit={unit}
              scale={scale}
              selectedId={selectedId}
              editingTextId={editingTextId}
              dispatch={dispatch}
              onSelect={setSelectedId}
              onEditText={setEditingTextId}
              onFinishText={finishText}
            />
          )}
        </div>
        {showHistory && (
          <EditHistoryList
            entries={savedStates}
            error={historyError}
            currentRev={record.editRev}
            dirty={dirty}
            previewRev={previewing?.editRev ?? null}
            onPreview={preview}
            onClose={() => setShowHistory(false)}
          />
        )}
      </div>
      <footer className="shot-footer">
        <span>{HINTS[tool]}</span>
        <span className="shot-footer-meta">
          {view.width} × {view.height}px {shown.crop ? '(cropped)' : ''} ·{' '}
          {shown.annotations.length} annotation
          {shown.annotations.length === 1 ? '' : 's'}
        </span>
      </footer>

      {confirmClose && (
        <ConfirmDialog
          title="Discard changes?"
          body="Your annotations on this screenshot have not been saved."
          confirmLabel="Discard"
          cancelLabel="Keep editing"
          tone="danger"
          onCancel={() => setConfirmClose(false)}
          onConfirm={onClose}
        />
      )}
    </div>,
    document.body,
  );
}
