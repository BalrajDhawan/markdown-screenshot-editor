import type { Annotation } from '@mse/shared';
import { Icon, type IconName } from '../components/Icon';
import { shortcut } from '../lib/platform';
import { BLUR_STRENGTHS, COLORS, FONT_SIZES, STROKE_SIZES, type Style, type Tool } from './model';

export const TOOLS: { id: Tool; icon: IconName; label: string; key: string }[] = [
  { id: 'select', icon: 'cursor', label: 'Select and move', key: 'V' },
  { id: 'rect', icon: 'square', label: 'Rectangle', key: 'R' },
  { id: 'ellipse', icon: 'circle', label: 'Ellipse', key: 'O' },
  { id: 'arrow', icon: 'arrow', label: 'Arrow', key: 'A' },
  { id: 'line', icon: 'line', label: 'Line', key: 'L' },
  { id: 'text', icon: 'text', label: 'Text', key: 'T' },
  { id: 'blur', icon: 'blur', label: 'Blur or pixelate', key: 'B' },
  { id: 'crop', icon: 'crop', label: 'Crop', key: 'C' },
];

export function ToolPicker({ tool, onTool }: { tool: Tool; onTool: (t: Tool) => void }) {
  return (
    <div className="shot-group" role="toolbar" aria-label="Tools">
      {TOOLS.map((t) => (
        <button
          key={t.id}
          className="icon-btn"
          aria-pressed={tool === t.id}
          aria-label={t.label}
          title={`${t.label} (${t.key})`}
          data-tool={t.id}
          onClick={() => onTool(t.id)}
        >
          <Icon name={t.icon} />
        </button>
      ))}
    </div>
  );
}

/** Style controls for the active tool, or for the selected annotation. */
export function StyleControls({
  kind,
  style,
  onStyle,
}: {
  kind: Annotation['type'] | 'none';
  style: Style;
  onStyle: (s: Partial<Style>) => void;
}) {
  if (kind === 'none') return null;
  if (kind === 'blur') {
    return (
      <div className="shot-group" aria-label="Blur style">
        <Segmented
          value={style.blurMode}
          options={[
            { value: 'blur', label: 'Blur' },
            { value: 'pixelate', label: 'Pixelate' },
          ]}
          onChange={(blurMode) => onStyle({ blurMode })}
        />
        <Segmented
          value={style.blur}
          options={BLUR_STRENGTHS.map((_, i) => ({
            value: i,
            label: ['Light', 'Medium', 'Strong'][i]!,
          }))}
          onChange={(blur) => onStyle({ blur })}
        />
      </div>
    );
  }
  return (
    <div className="shot-group" aria-label="Style">
      <div className="swatches" role="radiogroup" aria-label="Color">
        {COLORS.map((c) => (
          <button
            key={c}
            role="radio"
            aria-checked={style.color === c}
            aria-label={`Color ${c}`}
            className="swatch"
            style={{ background: c }}
            onClick={() => onStyle({ color: c })}
          />
        ))}
      </div>
      {kind === 'text' ? (
        <>
          <Segmented
            value={style.font}
            options={FONT_SIZES.map((_, i) => ({ value: i, label: ['S', 'M', 'L', 'XL'][i]! }))}
            onChange={(font) => onStyle({ font })}
            label="Font size"
          />
          <button
            className="icon-btn"
            aria-pressed={style.bold}
            aria-label="Bold"
            title="Bold"
            onClick={() => onStyle({ bold: !style.bold })}
          >
            <Icon name="bold" />
          </button>
        </>
      ) : (
        <Segmented
          value={style.stroke}
          options={STROKE_SIZES.map((_, i) => ({ value: i, label: <StrokeSample index={i} /> }))}
          onChange={(stroke) => onStyle({ stroke })}
          label="Stroke width"
        />
      )}
    </div>
  );
}

function StrokeSample({ index }: { index: number }) {
  return (
    <svg width="18" height="12" aria-label={['Thin', 'Medium', 'Thick'][index]}>
      <line
        x1="2"
        y1="6"
        x2="16"
        y2="6"
        stroke="currentColor"
        strokeWidth={[1.5, 3, 5][index]}
        strokeLinecap="round"
      />
    </svg>
  );
}

function Segmented<T extends string | number>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: React.ReactNode }[];
  onChange: (v: T) => void;
  label?: string;
}) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={String(o.value)}
          role="radio"
          aria-checked={o.value === value}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function HistoryControls({
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  canDelete,
  onDelete,
}: {
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  canDelete: boolean;
  onDelete: () => void;
}) {
  return (
    <div className="shot-group">
      <button
        className="icon-btn"
        disabled={!canUndo}
        onClick={onUndo}
        aria-label="Undo"
        title={`Undo (${shortcut('Mod+Z')})`}
      >
        <Icon name="undo" />
      </button>
      <button
        className="icon-btn"
        disabled={!canRedo}
        onClick={onRedo}
        aria-label="Redo"
        title={`Redo (${shortcut('Mod+Shift+Z')})`}
      >
        <Icon name="redo" />
      </button>
      <button
        className="icon-btn"
        disabled={!canDelete}
        onClick={onDelete}
        aria-label="Delete annotation"
        title="Delete (Backspace)"
      >
        <Icon name="trash" />
      </button>
    </div>
  );
}
