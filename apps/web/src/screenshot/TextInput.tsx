import { useEffect, useRef } from 'react';
import type { TextAnnotation } from '@mse/shared';
import { ANNOTATION_FONT_FAMILY, TEXT_LINE_HEIGHT, type Rect } from '@mse/shared/render';

interface Props {
  annotation: TextAnnotation;
  view: Rect;
  scale: number;
  onChange: (text: string) => void;
  onDone: (text: string) => void;
}

/**
 * Inline text editing, laid out with the same font, size and line height as the
 * SVG renderer so text does not jump when editing ends.
 */
export function TextInput({ annotation: a, view, scale, onChange, onDone }: Props) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const done = useRef(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);

  const finish = () => {
    if (done.current) return;
    done.current = true;
    onDone(ref.current?.value ?? a.text);
  };

  const lines = a.text.split('\n');
  const longest = Math.max(4, ...lines.map((l) => l.length));
  const fontSize = a.fontSize * scale;
  return (
    <textarea
      ref={ref}
      className="shot-text-input"
      value={a.text}
      aria-label="Annotation text"
      placeholder="Type…"
      rows={lines.length}
      spellCheck={false}
      style={{
        left: (a.x - view.x) * scale,
        top: (a.y - view.y) * scale,
        width: `${longest * 0.62 + 1}em`,
        height: `${lines.length * TEXT_LINE_HEIGHT}em`,
        fontSize,
        lineHeight: TEXT_LINE_HEIGHT,
        fontFamily: ANNOTATION_FONT_FAMILY,
        fontWeight: a.bold ? 700 : 500,
        color: a.color,
      }}
      onChange={(e) => onChange(e.target.value)}
      onBlur={finish}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) {
          e.preventDefault();
          finish();
        }
      }}
    />
  );
}
