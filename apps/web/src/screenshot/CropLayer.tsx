import type { Crop } from '@mse/shared';
import type { Size } from '@mse/shared/render';
import { BOX_HANDLES, HANDLE_CURSOR, handlePoint } from './geometry';

/** Darkens everything outside the crop and offers handles to adjust it. */
export function CropLayer({
  image,
  crop,
  scale,
}: {
  image: Size;
  crop: Crop | null;
  scale: number;
}) {
  const px = (n: number) => n / scale;
  const c = crop ?? { x: 0, y: 0, ...image };
  const thirds = [1, 2].map((i) => i / 3);
  return (
    <>
      <path
        d={`M0 0H${image.width}V${image.height}H0Z M${c.x} ${c.y}V${c.y + c.height}H${c.x + c.width}V${c.y}Z`}
        fill="rgba(28,26,22,0.6)"
        fillRule="evenodd"
        pointerEvents="none"
      />
      <rect
        data-crop="inside"
        x={c.x}
        y={c.y}
        width={c.width}
        height={c.height}
        fill="transparent"
        style={{ cursor: 'move' }}
      />
      {thirds.map((t) => (
        <g key={t} pointerEvents="none" stroke="rgba(255,253,247,0.45)" strokeWidth={px(1)}>
          <line x1={c.x + c.width * t} y1={c.y} x2={c.x + c.width * t} y2={c.y + c.height} />
          <line x1={c.x} y1={c.y + c.height * t} x2={c.x + c.width} y2={c.y + c.height * t} />
        </g>
      ))}
      <rect
        x={c.x}
        y={c.y}
        width={c.width}
        height={c.height}
        fill="none"
        stroke="#FFFFFF"
        strokeWidth={px(2)}
        pointerEvents="none"
      />
      {BOX_HANDLES.map((h) => {
        const p = handlePoint(c, h);
        const size = px(12);
        return (
          <rect
            key={h}
            data-handle={h}
            x={p.x - size / 2}
            y={p.y - size / 2}
            width={size}
            height={size}
            fill="#FFFFFF"
            stroke="#171717"
            strokeWidth={px(1)}
            style={{ cursor: HANDLE_CURSOR[h] }}
          />
        );
      })}
    </>
  );
}
