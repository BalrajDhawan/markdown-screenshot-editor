import { createHash } from 'node:crypto';
import {
  joinSummary,
  stableStringify,
  summarizeEdit,
  type DocumentDetail,
  type ImageEdit,
  type ImageRecord,
  type Version,
  type VersionChangeSummary,
  type VersionReason,
} from '@mse/shared';
import { collectImageRefs, imageDisplayName, markdownWords } from '@mse/shared/markdown';
import type { VersionRepository, VersionRow } from '../db/versions.js';
import { notFound } from '../http/errors.js';
import { newId, nowIso } from '../ids.js';
import type { DocumentService } from './documentService.js';
import { parseEdit, type ImageService } from './imageService.js';

/** What a version stores: the text and every image's edit state at that moment. */
export interface VersionImage {
  assetSha: string;
  edit: ImageEdit;
}

interface Snapshot {
  title: string;
  markdown: string;
  images: Record<string, VersionImage>;
}

const AUTO_KEEP_ALL_MS = 24 * 60 * 60 * 1000;

/**
 * Version history as full snapshots (text + image edit states). Assets are
 * immutable and shared, so a snapshot costs only the markdown and a few small
 * JSON edits. Identical consecutive snapshots are never stored twice.
 */
export class VersionService {
  constructor(
    private readonly repo: VersionRepository,
    private readonly documents: DocumentService,
    private readonly images: ImageService,
  ) {}

  /**
   * Record the current state of a document (or `markdown`, if given, e.g. the
   * local side of a conflict). Returns the new (or deduplicated) version.
   */
  capture(documentId: string, reason: VersionReason, label?: string, markdown?: string): Version {
    const doc = this.documents.require(documentId);
    const snapshot = this.snapshot(doc.title, markdown ?? doc.markdown);
    const hash = hashSnapshot(snapshot);
    const latest = this.repo.latest(documentId);

    if (latest && latest.snapshot_hash === hash) {
      // Same content: a manual save just names the existing version.
      if (reason === 'manual' && label) this.repo.setLabel(latest.id, label, 'manual');
      return toVersion(this.repo.get(latest.id)!);
    }

    const previous = latest ? fromRow(latest) : null;
    const autoLabel =
      reason === 'image-edit' && previous ? imageEditLabel(previous, snapshot) : null;
    const row: VersionRow = {
      id: newId('version'),
      document_id: documentId,
      created_at: nowIso(),
      reason,
      label: label?.trim() || autoLabel,
      title: snapshot.title,
      snapshot_hash: hash,
      markdown: snapshot.markdown,
      images_json: JSON.stringify(snapshot.images),
      word_count: markdownWords(snapshot.markdown).length,
      image_count: Object.keys(snapshot.images).length,
      summary_json: JSON.stringify(summarize(previous, snapshot)),
    };
    this.repo.insert(row);
    this.prune(documentId);
    return toVersion(row);
  }

  /** True if the document has changed since its latest version. */
  hasUnversionedChanges(documentId: string): boolean {
    const doc = this.documents.require(documentId);
    return (
      this.repo.latest(documentId)?.snapshot_hash !==
      hashSnapshot(this.snapshot(doc.title, doc.markdown))
    );
  }

  list(documentId: string): Version[] {
    this.documents.require(documentId);
    return this.repo.list(documentId).map(toVersion);
  }

  require(versionId: string): VersionRow {
    const row = this.repo.get(versionId);
    if (!row) throw notFound('Version');
    return row;
  }

  /** Images whose edit changed in this version, compared with the one before it. */
  changedImageIds(row: VersionRow): string[] {
    return toVersion(row).summary.changedImageIds;
  }

  /** Images of a version, with their asset metadata, for rendering a preview. */
  imagesOf(row: VersionRow): Record<string, VersionImage> {
    return JSON.parse(row.images_json) as Record<string, VersionImage>;
  }

  /**
   * Non-destructive restore: the current state is saved as a version first,
   * then text and image edits are put back, then the result is versioned too.
   */
  restore(versionId: string): {
    document: DocumentDetail;
    images: ImageRecord[];
    previousVersionId: string;
  } {
    const row = this.require(versionId);
    // May return an existing identical version; either way it holds the pre-restore state.
    const previous = this.capture(row.document_id, 'before-restore');
    const images = this.imagesOf(row);
    for (const [id, image] of Object.entries(images)) this.images.restoreEdit(id, image.edit);
    const document = this.documents.overwrite(row.document_id, row.markdown);
    this.capture(row.document_id, 'restore', `Restored version from ${row.created_at}`);
    const records = Object.keys(images).flatMap((id) =>
      this.images.find(id) ? [this.images.get(id)] : [],
    );
    return { document, images: records, previousVersionId: previous.id };
  }

  private snapshot(title: string, markdown: string): Snapshot {
    const images: Record<string, VersionImage> = {};
    for (const { id } of collectImageRefs(markdown)) {
      const row = this.images.find(id);
      if (row) images[id] = { assetSha: row.asset_sha256, edit: parseEdit(row.edit_json) };
    }
    return { title, markdown, images };
  }

  /**
   * Keep every version from the last day; older automatic versions are thinned
   * to one per hour. Manual, restore and image-edit versions are always kept.
   */
  private prune(documentId: string): void {
    const cutoff = new Date(Date.now() - AUTO_KEEP_ALL_MS).toISOString();
    const old = this.repo.autoVersionsBefore(documentId, cutoff);
    const newestPerHour = new Map<string, string>();
    for (const v of old) newestPerHour.set(v.created_at.slice(0, 13), v.id);
    const keep = new Set(newestPerHour.values());
    this.repo.deleteMany(old.filter((v) => !keep.has(v.id)).map((v) => v.id));
  }
}

function hashSnapshot(snapshot: Snapshot): string {
  return createHash('sha256').update(stableStringify(snapshot)).digest('hex');
}

function fromRow(row: VersionRow): Snapshot {
  return {
    title: row.title,
    markdown: row.markdown,
    images: JSON.parse(row.images_json) as Record<string, VersionImage>,
  };
}

/** Word-level and image-level change summary relative to the previous version. */
export function summarize(previous: Snapshot | null, next: Snapshot): VersionChangeSummary {
  // The first version has nothing to compare with; the UI shows totals instead.
  if (!previous)
    return {
      wordsAdded: 0,
      wordsRemoved: 0,
      imagesAdded: 0,
      imagesRemoved: 0,
      imagesEdited: 0,
      changedImageIds: [],
    };
  const count = (words: string[]) =>
    words
      .map(normalizeWord)
      .filter(Boolean)
      .reduce((m, w) => m.set(w, (m.get(w) ?? 0) + 1), new Map<string, number>());
  const before = count(markdownWords(previous.markdown));
  const after = count(markdownWords(next.markdown));
  let wordsAdded = 0;
  let wordsRemoved = 0;
  for (const [word, n] of after) wordsAdded += Math.max(0, n - (before.get(word) ?? 0));
  for (const [word, n] of before) wordsRemoved += Math.max(0, n - (after.get(word) ?? 0));

  const prevImages = previous.images;
  const ids = new Set([...Object.keys(prevImages), ...Object.keys(next.images)]);
  let imagesAdded = 0;
  let imagesRemoved = 0;
  const changedImageIds: string[] = [];
  for (const id of ids) {
    const a = prevImages[id];
    const b = next.images[id];
    if (!a) imagesAdded++;
    else if (!b) imagesRemoved++;
    else if (stableStringify(a.edit) !== stableStringify(b.edit)) changedImageIds.push(id);
  }
  return {
    wordsAdded,
    wordsRemoved,
    imagesAdded,
    imagesRemoved,
    imagesEdited: changedImageIds.length,
    changedImageIds,
  };
}

/**
 * Label for a version created by a screenshot save, naming the image and the
 * change: "Checkout screenshot: blur added, crop changed". Null if no existing
 * image's edit changed (the generic label is used then).
 */
export function imageEditLabel(previous: Snapshot, next: Snapshot): string | null {
  const parts: string[] = [];
  collectImageRefs(next.markdown).forEach(({ id, alt }, index) => {
    const a = previous.images[id];
    const b = next.images[id];
    if (!a || !b) return;
    const lines = summarizeEdit(a.edit, b.edit);
    if (!lines.length) return;
    parts.push(`${imageDisplayName(alt, index)}: ${lowerFirstPhrase(joinSummary(lines))}`);
  });
  if (!parts.length) return null;
  const label = parts.slice(0, 2).join('; ');
  return parts.length > 2 ? `${label}; ${parts.length - 2} more screenshots` : label;
}

function lowerFirstPhrase(phrase: string): string {
  return phrase.charAt(0).toLowerCase() + phrase.slice(1);
}

/** Compare words, not punctuation or case: "Draft." and "draft" are the same word. */
function normalizeWord(word: string): string {
  return word.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
}

/** Versions stored before a field existed read it as empty. */
function withDefaults(summary: Partial<VersionChangeSummary>): VersionChangeSummary {
  return {
    wordsAdded: summary.wordsAdded ?? 0,
    wordsRemoved: summary.wordsRemoved ?? 0,
    imagesAdded: summary.imagesAdded ?? 0,
    imagesRemoved: summary.imagesRemoved ?? 0,
    imagesEdited: summary.imagesEdited ?? 0,
    changedImageIds: summary.changedImageIds ?? [],
  };
}

function toVersion(row: VersionRow): Version {
  return {
    id: row.id,
    documentId: row.document_id,
    createdAt: row.created_at,
    label: row.label,
    reason: row.reason,
    title: row.title,
    wordCount: row.word_count,
    imageCount: row.image_count,
    summary: withDefaults(JSON.parse(row.summary_json) as Partial<VersionChangeSummary>),
  };
}
