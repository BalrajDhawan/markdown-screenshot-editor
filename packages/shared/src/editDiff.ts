import type { Annotation, Crop, ImageEdit } from './schemas.js';

/**
 * Human-readable description of what changed between two screenshot edits:
 * "Blur added", "Arrow moved", "Text changed to "Pay now"", "Crop reset".
 * Used for the per-image edit history and for document version labels.
 */
export type EditChangeKind =
  | 'added'
  | 'deleted'
  | 'moved'
  | 'resized'
  | 'restyled'
  | 'text'
  | 'reordered'
  | 'crop-added'
  | 'crop-changed'
  | 'crop-reset';

export interface EditChange {
  kind: EditChangeKind;
  /** Annotation noun ("Arrow", "Blur"); empty for crop and reorder changes. */
  noun: string;
  /** New text, for `text` changes. */
  text?: string;
}

const NOUNS: Record<Annotation['type'], string> = {
  rect: 'Rectangle',
  ellipse: 'Ellipse',
  line: 'Line',
  arrow: 'Arrow',
  text: 'Text',
  blur: 'Blur',
};

export function annotationNoun(a: Annotation): string {
  return a.type === 'blur' && a.mode === 'pixelate' ? 'Pixelation' : NOUNS[a.type];
}

const GEOMETRY_KEYS = ['x', 'y', 'width', 'height', 'x1', 'y1', 'x2', 'y2'] as const;

function geometryChange(a: Annotation, b: Annotation): 'moved' | 'resized' | null {
  const av = a as unknown as Record<string, number | undefined>;
  const bv = b as unknown as Record<string, number | undefined>;
  if (GEOMETRY_KEYS.every((k) => av[k] === bv[k])) return null;
  if (a.type === 'line' || a.type === 'arrow') {
    const l = b as typeof a;
    const dx1 = l.x1 - a.x1;
    const dy1 = l.y1 - a.y1;
    return near(dx1, l.x2 - a.x2) && near(dy1, l.y2 - a.y2) ? 'moved' : 'resized';
  }
  if ('width' in a && 'width' in b) {
    return near(a.width, b.width) && near(a.height, b.height) ? 'moved' : 'resized';
  }
  return 'moved';
}

const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;

function styleChanged(a: Annotation, b: Annotation): boolean {
  const skip = new Set<string>(['id', 'text', 'fontSize', ...GEOMETRY_KEYS]);
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) {
    if (skip.has(k)) continue;
    if ((a as Record<string, unknown>)[k] !== (b as Record<string, unknown>)[k]) return true;
  }
  return false;
}

function cropChange(a: Crop | null, b: Crop | null): EditChange | null {
  if (!a && !b) return null;
  if (!a) return { kind: 'crop-added', noun: '' };
  if (!b) return { kind: 'crop-reset', noun: '' };
  const same = a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
  return same ? null : { kind: 'crop-changed', noun: '' };
}

/** Structured list of changes from `prev` to `next`, in a stable order. */
export function describeEditChanges(prev: ImageEdit, next: ImageEdit): EditChange[] {
  const changes: EditChange[] = [];
  const before = new Map(prev.annotations.map((a) => [a.id, a]));
  const after = new Map(next.annotations.map((a) => [a.id, a]));

  for (const a of next.annotations) {
    if (!before.has(a.id)) changes.push({ kind: 'added', noun: annotationNoun(a) });
  }
  for (const a of prev.annotations) {
    if (!after.has(a.id)) changes.push({ kind: 'deleted', noun: annotationNoun(a) });
  }
  for (const b of next.annotations) {
    const a = before.get(b.id);
    if (!a) continue;
    // Every kind of change to an annotation is reported: text, geometry, style.
    const noun = annotationNoun(b);
    if (a.type === 'text' && b.type === 'text') {
      if (a.text !== b.text) changes.push({ kind: 'text', noun: 'Text', text: b.text });
      // A text's size is its font size: bigger text reads as "resized", not "restyled".
      if (a.fontSize !== b.fontSize) changes.push({ kind: 'resized', noun });
    }
    const geometry = a.type === b.type ? geometryChange(a, b) : 'resized';
    if (geometry) changes.push({ kind: geometry, noun });
    if (styleChanged(a, b)) changes.push({ kind: 'restyled', noun });
  }

  const crop = cropChange(prev.crop, next.crop);
  if (crop) changes.push(crop);

  // Stacking order matters for overlapping marks: compare the order of the marks kept.
  const common = (list: Annotation[], other: Map<string, Annotation>) =>
    list.filter((a) => other.has(a.id)).map((a) => a.id);
  const orderBefore = common(prev.annotations, after);
  const orderAfter = common(next.annotations, before);
  if (orderBefore.some((id, i) => orderAfter[i] !== id))
    changes.push({ kind: 'reordered', noun: '' });

  return changes;
}

const VERBS: Record<EditChangeKind, string> = {
  added: 'added',
  deleted: 'deleted',
  moved: 'moved',
  resized: 'resized',
  restyled: 'restyled',
  text: 'changed',
  reordered: 'Annotations reordered',
  'crop-added': 'Image cropped',
  'crop-changed': 'Crop changed',
  'crop-reset': 'Crop reset',
};

function plural(noun: string, n: number): string {
  const lower = noun.toLowerCase();
  if (n === 1) return noun;
  if (lower === 'text') return `${n} texts`;
  if (lower === 'blur') return `${n} blurs`;
  return `${n} ${lower}s`;
}

export function quoteSnippet(text: string, max = 28): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return `"${flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat}"`;
}

/**
 * Sentence-case lines, grouping repeats: ["Blur added", "3 arrows moved",
 * "Text changed to "Pay now"", "Crop changed"].
 */
export function formatEditChanges(changes: readonly EditChange[]): string[] {
  const groups = new Map<string, { change: EditChange; count: number }>();
  for (const c of changes) {
    const key = `${c.kind}:${c.noun}`;
    const g = groups.get(key);
    if (g) {
      g.count++;
      g.change = c;
    } else groups.set(key, { change: c, count: 1 });
  }
  const lines: string[] = [];
  for (const { change, count } of groups.values()) {
    const verb = VERBS[change.kind];
    if (!change.noun) lines.push(verb);
    else if (change.kind === 'text')
      lines.push(
        count === 1
          ? `Text changed to ${quoteSnippet(change.text ?? '')}`
          : `${count} texts changed`,
      );
    else lines.push(`${plural(change.noun, count)} ${verb}`);
  }
  return lines;
}

/** Convenience: formatted lines for the change from `prev` to `next`. */
export function summarizeEdit(prev: ImageEdit, next: ImageEdit): string[] {
  return formatEditChanges(describeEditChanges(prev, next));
}

/**
 * Join lines into one phrase for a label: "Blur added, crop changed".
 * Long lists are shortened to the first `max` items plus a count.
 */
export function joinSummary(lines: readonly string[], max = 3): string {
  if (!lines.length) return 'no visible change';
  const shown = lines.slice(0, max).map((l, i) => (i === 0 ? l : lowerFirst(l)));
  const rest = lines.length - shown.length;
  return rest > 0 ? `${shown.join(', ')} and ${rest} more` : shown.join(', ');
}

/** Lower-case the first letter, for lines that continue a sentence. */
export function lowerFirst(line: string): string {
  return line.charAt(0).toLowerCase() + line.slice(1);
}
