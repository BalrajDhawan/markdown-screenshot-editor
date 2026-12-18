import type { Annotation, ImageEdit } from '@mse/shared';
import type { Rect } from '@mse/shared/render';
import { BOX_HANDLES, HANDLE_CURSOR, handlePoint } from './geometry';
import type { Tool } from './model';

interface Props {
  edit: ImageEdit;
  tool: Tool;
  scale: number;
  selectedId: string | null;
  hoverId: string | null;
  onHover: (id: string | null) => void;
  bounds: (a: Annotation) => Rect;
}

const ACCENT = '#4C5D44';

/**
 * Invisible hit targets for every annotation plus the selection chrome.
 * Sizes are divided by `scale` so handles stay the same size on screen.
 */
export function SelectionLayer({ edit, tool, scale, selectedId, hoverId, onHover, bounds }: Props) {
  const px = (n: number) => n / scale;
  const selectable = tool === 'select' || tool === 'text';
  const selected = edit.annotations.find((a) => a.id === selectedId);
  // The hovered annotation may have just been deleted (or undone away): only outline it if it exists.
  const hovered =
    hoverId && hoverId !== selectedId ? edit.annotations.find((a) => a.id === hoverId) : undefined;

  return (
    <>
      {selectable &&
        edit.annotations.map((a) =>
          tool === 'text' && a.type !== 'text' ? null : (
            <HitTarget key={a.id} a={a} bounds={bounds(a)} hitWidth={px(14)} onHover={onHover} />
          ),
        )}
      {hovered && <Outline rect={bounds(hovered)} px={px} dashed />}
      {selected && tool === 'select' && <Selection a={selected} rect={bounds(selected)} px={px} />}
    </>
  );
}

function HitTarget({
  a,
  bounds,
  hitWidth,
  onHover,
}: {
  a: Annotation;
  bounds: Rect;
  hitWidth: number;
  onHover: (id: string | null) => void;
}) {
  const common = {
    'data-hit': a.id,
    onPointerEnter: () => onHover(a.id),
    onPointerLeave: () => onHover(null),
    style: { cursor: 'move' },
  };
  if (a.type === 'line' || a.type === 'arrow') {
    return (
      <line
        {...common}
        x1={a.x1}
        y1={a.y1}
        x2={a.x2}
        y2={a.y2}
        stroke="transparent"
        strokeWidth={Math.max(hitWidth, a.strokeWidth)}
        strokeLinecap="round"
      />
    );
  }
  return (
    <rect
      {...common}
      x={bounds.x}
      y={bounds.y}
      width={bounds.width}
      height={bounds.height}
      fill="transparent"
    />
  );
}

function Outline({
  rect,
  px,
  dashed,
}: {
  rect: Rect;
  px: (n: number) => number;
  dashed?: boolean;
}) {
  const pad = px(4);
  return (
    <rect
      x={rect.x - pad}
      y={rect.y - pad}
      width={rect.width + pad * 2}
      height={rect.height + pad * 2}
      fill="none"
      stroke={ACCENT}
      strokeWidth={px(1.5)}
      strokeDasharray={dashed ? `${px(4)} ${px(3)}` : undefined}
      pointerEvents="none"
    />
  );
}

function Handle({
  x,
  y,
  px,
  handle,
  cursor,
}: {
  x: number;
  y: number;
  px: (n: number) => number;
  handle: string;
  cursor: string;
}) {
  const size = px(10);
  return (
    <rect
      data-handle={handle}
      x={x - size / 2}
      y={y - size / 2}
      width={size}
      height={size}
      fill="#FFFDF7"
      stroke={ACCENT}
      strokeWidth={px(1.5)}
      style={{ cursor }}
    />
  );
}

function Selection({ a, rect, px }: { a: Annotation; rect: Rect; px: (n: number) => number }) {
  if (a.type === 'line' || a.type === 'arrow') {
    return (
      <>
        <Handle x={a.x1} y={a.y1} px={px} handle="start" cursor="move" />
        <Handle x={a.x2} y={a.y2} px={px} handle="end" cursor="move" />
      </>
    );
  }
  return (
    <>
      <Outline rect={rect} px={px} />
      {a.type !== 'text' &&
        BOX_HANDLES.map((h) => {
          const p = handlePoint(rect, h);
          return <Handle key={h} x={p.x} y={p.y} px={px} handle={h} cursor={HANDLE_CURSOR[h]} />;
        })}
    </>
  );
}
