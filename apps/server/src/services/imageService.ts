import {
  EMPTY_EDIT,
  ImageEditSchema,
  stableStringify,
  summarizeEdit,
  type ImageEdit,
  type ImageHistoryEntry,
  type ImageHistorySource,
  type ImageRecord,
} from '@mse/shared';
import { clampRect } from '@mse/shared/render';
import type { ImageRepository, ImageWithAsset } from '../db/images.js';
import { AppError, notFound } from '../http/errors.js';
import { newId, nowIso } from '../ids.js';
import type { AssetStore } from '../images/assetStore.js';
import type { EventBus } from './events.js';

export class ImageService {
  constructor(
    private readonly repo: ImageRepository,
    private readonly assets: AssetStore,
    private readonly events: EventBus,
  ) {}

  /** Store an upload (deduplicated) and create a new placement for it. */
  async createFromBytes(bytes: Buffer, documentId: string | null): Promise<ImageRecord> {
    const asset = await this.assets.put(bytes);
    const now = nowIso();
    const id = newId('image');
    const editJson = JSON.stringify(EMPTY_EDIT);
    this.repo.transaction(() => {
      this.repo.insert({
        id,
        asset_sha256: asset.sha256,
        document_id: documentId,
        edit_json: editJson,
        edit_rev: 0,
        created_at: now,
        updated_at: now,
      });
      this.record(id, 0, EMPTY_EDIT, EMPTY_EDIT, 'upload', now);
    });
    return this.get(id);
  }

  /** New placement sharing the asset and current edit (used when an image is copied). */
  duplicate(id: string, documentId: string | null): ImageRecord {
    const source = this.require(id);
    const now = nowIso();
    const copyId = newId('image');
    // The copy starts its own history from the source's current state.
    this.repo.transaction(() => {
      this.repo.insert({
        id: copyId,
        asset_sha256: source.asset_sha256,
        document_id: documentId ?? source.document_id,
        edit_json: source.edit_json,
        edit_rev: 0,
        created_at: now,
        updated_at: now,
      });
      this.record(copyId, 0, EMPTY_EDIT, parseEdit(source.edit_json), 'copy', now);
    });
    return this.get(copyId);
  }

  get(id: string): ImageRecord {
    return toRecord(this.require(id));
  }

  /** Write an edit unconditionally (version restore); no-op if the edit is unchanged. */
  restoreEdit(id: string, edit: ImageEdit): void {
    const row = this.repo.get(id);
    if (!row) return;
    const current = parseEdit(row.edit_json);
    if (sameEdit(current, edit)) return;
    const now = nowIso();
    this.repo.transaction(() => {
      this.repo.forceEdit(id, JSON.stringify(edit), now);
      this.record(id, row.edit_rev + 1, current, edit, 'version-restore', now);
    });
  }

  /** Saved states of an image, oldest first (at most the last 100). */
  history(id: string): ImageHistoryEntry[] {
    this.require(id);
    return this.repo.listHistory(id).map((row) => {
      const summary = JSON.parse(row.summary_json) as {
        source?: ImageHistorySource;
        changes?: string[];
      };
      return {
        editRev: row.edit_rev,
        edit: parseEdit(row.edit_json),
        changes: summary.changes ?? [],
        source: summary.source ?? 'edit',
        createdAt: row.created_at,
      };
    });
  }

  private record(
    id: string,
    rev: number,
    previous: ImageEdit,
    edit: ImageEdit,
    source: ImageHistorySource,
    at: string,
  ): void {
    this.repo.appendHistory({
      image_id: id,
      edit_rev: rev,
      edit_json: JSON.stringify(edit),
      summary_json: JSON.stringify({ source, changes: summarizeEdit(previous, edit) }),
      created_at: at,
    });
  }

  find(id: string): ImageWithAsset | undefined {
    return this.repo.get(id);
  }

  require(id: string): ImageWithAsset {
    const row = this.repo.get(id);
    if (!row) throw notFound('Image');
    return row;
  }

  /** `documentId` is the document the edit was made from (images can be shared by copies). */
  saveEdit(
    id: string,
    edit: ImageEdit,
    baseEditRev: number,
    documentId: string | null,
  ): ImageRecord {
    const row = this.require(id);
    const sanitized = sanitizeEdit(edit, row);
    const current = parseEdit(row.edit_json);
    // Saving what is already stored changes nothing: no new rev, history entry or version.
    if (sameEdit(current, sanitized)) return toRecord(row);
    const now = nowIso();
    const saved = this.repo.transaction(() => {
      if (!this.repo.updateEdit(id, baseEditRev, JSON.stringify(sanitized), now)) return false;
      this.record(id, baseEditRev + 1, current, sanitized, 'edit', now);
      return true;
    });
    if (!saved) {
      throw new AppError(409, 'conflict', 'This image was edited elsewhere.', {
        current: this.get(id),
      });
    }
    this.events.emit('image:edited', { imageId: id, documentId: documentId ?? row.document_id });
    return this.get(id);
  }
}

export function sameEdit(a: ImageEdit, b: ImageEdit): boolean {
  return stableStringify(a) === stableStringify(b);
}

export function parseEdit(json: string): ImageEdit {
  const parsed = ImageEditSchema.safeParse(JSON.parse(json));
  return parsed.success ? parsed.data : { crop: null, annotations: [] };
}

/** Clamp the crop into the image so stored edits are always renderable. */
export function sanitizeEdit(edit: ImageEdit, size: { width: number; height: number }): ImageEdit {
  const c = edit.crop;
  // A crop that does not overlap the image is meaningless: ignore it rather than clamp to 1px.
  const overlaps =
    c && c.x < size.width && c.y < size.height && c.x + c.width > 0 && c.y + c.height > 0;
  const crop = c && overlaps ? clampRect(c, size) : null;
  const isFull =
    crop &&
    crop.x === 0 &&
    crop.y === 0 &&
    crop.width === size.width &&
    crop.height === size.height;
  return { crop: isFull ? null : crop, annotations: edit.annotations };
}

export function toRecord(row: ImageWithAsset): ImageRecord {
  return {
    id: row.id,
    documentId: row.document_id,
    assetUrl: `/api/assets/${row.asset_sha256}`,
    mime: row.mime,
    width: row.width,
    height: row.height,
    edit: parseEdit(row.edit_json),
    editRev: row.edit_rev,
  };
}
