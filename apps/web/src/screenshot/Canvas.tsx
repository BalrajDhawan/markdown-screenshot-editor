import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import type { Annotation, ImageEdit, ImageRecord } from '@mse/shared';
import { renderEditedImage, visibleRect, type Rect } from '@mse/shared/render';
import { useMosaics } from '../lib/mosaics';
import { SvgView } from '../lib/SvgView';
import { CropLayer } from './CropLayer';
import { boundsOf, toImagePoint } from './geometry';
import type { HistoryAction } from './history';
import {
  addAnnotation,
  constrain,
  createShape,
  createText,
  findAnnotation,
  isTooSmall,
  replaceAnnotation,
  resizeAnnotation,
  resizeBox,
  setCrop,
  tidy,
  translate,
  type BoxHandle,
  type DrawTool,
  type Handle,
  type Point,
  type Style,
  type Tool,
} from './model';
import { SelectionLayer } from './SelectionLayer';
import { TextInput } from './TextInput';

type Gesture =
  | { kind: 'move'; id: string; origin: Point; original: Annotation; base: ImageEdit }
  | { kind: 'resize'; id: string; handle: Handle; original: Annotation; base: ImageEdit }
  | { kind: 'draw'; id: string; tool: DrawTool; origin: Point; base: ImageEdit }
  | { kind: 'crop-move'; origin: Point; original: Rect; base: ImageEdit }
  | { kind: 'crop-resize'; handle: BoxHandle; original: Rect; base: ImageEdit }
  | { kind: 'crop-draw'; origin: Point; base: ImageEdit };

interface Props {
  record: ImageRecord;
  edit: ImageEdit;
  tool: Tool;
  style: Style;
  unit: number;
  scale: number;
  selectedId: string | null;
  editingTextId: string | null;
  dispatch: Dispatch<HistoryAction>;
  onSelect: (id: string | null) => void;
  onEditText: (id: string | null) => void;
  onFinishText: (id: string, text: string) => void;
}

const newId = () => `a_${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`;

export function Canvas(props: Props) {
  const {
    record,
    edit,
    tool,
    style,
    unit,
    scale,
    selectedId,
    editingTextId,
    dispatch,
    onSelect,
    onEditText,
  } = props;
  const image = useMemo(
    () => ({ width: record.width, height: record.height }),
    [record.width, record.height],
  );
  const overlayRef = useRef<SVGSVGElement>(null);
  const baseRef = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const [textBoxes, setTextBoxes] = useState(() => new Map<string, Rect>());
  const [hover, setHover] = useState<string | null>(null);

  const cropping = tool === 'crop';
  const view = cropping ? { x: 0, y: 0, ...image } : visibleRect(edit, image);

  const mosaics = useMosaics(record, edit);
  // The base layer is the exact shared rendering; the text being typed is hidden under the input.
  const tree = useMemo(
    () =>
      renderEditedImage({
        image,
        edit: editingTextId
          ? { ...edit, annotations: edit.annotations.filter((a) => a.id !== editingTextId) }
          : edit,
        mode: 'live',
        href: record.assetUrl,
        idPrefix: `shot-${record.id}`,
        ignoreCrop: cropping,
        mosaics,
      }),
    [image, edit, editingTextId, record.assetUrl, record.id, cropping, mosaics],
  );

  // Measure rendered text so selection boxes hug the real glyphs.
  useLayoutEffect(() => {
    const root = baseRef.current;
    if (!root) return;
    const next = new Map<string, Rect>();
    root.querySelectorAll<SVGGraphicsElement>('text[data-annotation]').forEach((el) => {
      const box = el.getBBox();
      next.set(el.dataset.annotation!, {
        x: box.x,
        y: box.y,
        width: box.width,
        height: box.height,
      });
    });
    setTextBoxes(next);
  }, [tree]);

  const point = (e: ReactPointerEvent) => toImagePoint(overlayRef.current!, e.clientX, e.clientY);

  const start = (g: Gesture, e: ReactPointerEvent) => {
    gesture.current = g;
    overlayRef.current?.setPointerCapture(e.pointerId);
    dispatch({ type: 'beginGesture' });
  };

  const onPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (e.button !== 0 || editingTextId) return;
    const target = e.target as Element;
    const p = point(e);
    const handle = target.getAttribute('data-handle') as Handle | null;
    const hitId = target.closest('[data-hit]')?.getAttribute('data-hit') ?? null;

    if (cropping) {
      const crop = edit.crop ?? { x: 0, y: 0, ...image };
      if (handle)
        start({ kind: 'crop-resize', handle: handle as BoxHandle, original: crop, base: edit }, e);
      else if (target.getAttribute('data-crop') === 'inside')
        start({ kind: 'crop-move', origin: p, original: crop, base: edit }, e);
      else start({ kind: 'crop-draw', origin: p, base: edit }, e);
      return;
    }

    if (tool === 'select') {
      const selected = findAnnotation(edit, selectedId);
      if (handle && selected) {
        start({ kind: 'resize', id: selected.id, handle, original: selected, base: edit }, e);
      } else if (hitId) {
        onSelect(hitId);
        start(
          {
            kind: 'move',
            id: hitId,
            origin: p,
            original: findAnnotation(edit, hitId)!,
            base: edit,
          },
          e,
        );
      } else {
        onSelect(null);
      }
      return;
    }

    if (tool === 'text') {
      const existing = hitId ? findAnnotation(edit, hitId) : undefined;
      dispatch({ type: 'beginGesture' });
      if (existing?.type === 'text') {
        onSelect(existing.id);
        onEditText(existing.id);
      } else {
        const text = createText(newId(), p, style, unit);
        dispatch({ type: 'preview', edit: addAnnotation(edit, text) });
        onSelect(text.id);
        onEditText(text.id);
      }
      e.preventDefault();
      return;
    }

    const id = newId();
    start({ kind: 'draw', id, tool, origin: p, base: edit }, e);
    onSelect(id);
  };

  const onPointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    const g = gesture.current;
    if (!g) return;
    const p = point(e);
    switch (g.kind) {
      case 'move': {
        const moved = translate(g.original, p.x - g.origin.x, p.y - g.origin.y);
        dispatch({ type: 'preview', edit: replaceAnnotation(g.base, moved) });
        break;
      }
      case 'resize':
        dispatch({
          type: 'preview',
          edit: replaceAnnotation(g.base, resizeAnnotation(g.original, g.handle, p)),
        });
        break;
      case 'draw': {
        const end = e.shiftKey ? constrain(g.tool, g.origin, p) : p;
        dispatch({
          type: 'preview',
          edit: addAnnotation(g.base, createShape(g.tool, g.id, g.origin, end, style, unit)),
        });
        break;
      }
      case 'crop-move': {
        const x = Math.min(
          Math.max(0, g.original.x + p.x - g.origin.x),
          image.width - g.original.width,
        );
        const y = Math.min(
          Math.max(0, g.original.y + p.y - g.origin.y),
          image.height - g.original.height,
        );
        dispatch({ type: 'preview', edit: setCrop(g.base, { ...g.original, x, y }, image) });
        break;
      }
      case 'crop-resize':
        dispatch({
          type: 'preview',
          edit: setCrop(g.base, resizeBox(g.original, g.handle, p), image),
        });
        break;
      case 'crop-draw': {
        const rect = resizeBox({ ...g.origin, width: 0, height: 0 }, 'se', p);
        if (rect.width > 4 && rect.height > 4)
          dispatch({ type: 'preview', edit: setCrop(g.base, rect, image) });
        break;
      }
    }
  };

  const onPointerUp = () => {
    const g = gesture.current;
    if (!g) return;
    gesture.current = null;
    if (g.kind === 'draw') {
      const drawn = findAnnotation(edit, g.id);
      if (!drawn || isTooSmall(drawn)) {
        dispatch({ type: 'cancelGesture' });
        onSelect(null);
        return;
      }
      dispatch({ type: 'preview', edit: replaceAnnotation(edit, tidy(drawn)) });
    } else if (g.kind === 'move' || g.kind === 'resize') {
      const changed = findAnnotation(edit, g.id);
      if (changed) dispatch({ type: 'preview', edit: replaceAnnotation(edit, tidy(changed)) });
    }
    dispatch({ type: 'endGesture' });
  };

  const onDoubleClick = (e: React.MouseEvent) => {
    const hitId = (e.target as Element).closest('[data-hit]')?.getAttribute('data-hit');
    const a = hitId ? findAnnotation(edit, hitId) : undefined;
    if (a?.type === 'text' && tool === 'select') {
      dispatch({ type: 'beginGesture' });
      onSelect(a.id);
      onEditText(a.id);
    }
  };

  const width = view.width * scale;
  const height = view.height * scale;
  const editingText = editingTextId ? findAnnotation(edit, editingTextId) : undefined;
  const cursor = cropping
    ? 'crosshair'
    : tool === 'select'
      ? 'default'
      : tool === 'text'
        ? 'text'
        : 'crosshair';

  return (
    <div className="shot-canvas" style={{ width, height }}>
      <div ref={baseRef} className="shot-base">
        <SvgView tree={tree} style={{ width: '100%', height: '100%', display: 'block' }} />
      </div>
      <svg
        ref={overlayRef}
        className="shot-interaction"
        viewBox={`${view.x} ${view.y} ${view.width} ${view.height}`}
        style={{ cursor }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => {
          gesture.current = null;
          dispatch({ type: 'cancelGesture' });
        }}
        onDoubleClick={onDoubleClick}
        onPointerLeave={() => setHover(null)}
      >
        {cropping ? (
          <CropLayer image={image} crop={edit.crop} scale={scale} />
        ) : (
          <SelectionLayer
            edit={edit}
            tool={tool}
            scale={scale}
            selectedId={editingTextId ? null : selectedId}
            hoverId={hover}
            onHover={setHover}
            bounds={(a) => boundsOf(a, textBoxes)}
          />
        )}
      </svg>
      {editingText?.type === 'text' && (
        <TextInput
          annotation={editingText}
          view={view}
          scale={scale}
          onChange={(text) =>
            dispatch({ type: 'preview', edit: replaceAnnotation(edit, { ...editingText, text }) })
          }
          onDone={(text) => props.onFinishText(editingText.id, text)}
        />
      )}
    </div>
  );
}
