import type { DocumentDetail, DocumentSummary } from '@mse/shared';
import { firstHeadingText } from '@mse/shared/markdown';
import type { DocumentRepository, DocumentRow } from '../db/documents.js';
import { AppError, notFound } from '../http/errors.js';
import { newId, nowIso } from '../ids.js';
import type { EventBus } from './events.js';

export const UNTITLED = 'Untitled';

export class DocumentService {
  constructor(
    private readonly repo: DocumentRepository,
    private readonly events: EventBus,
  ) {}

  list(query?: string): DocumentSummary[] {
    return this.repo.list(query).map(toSummary);
  }

  get(id: string): DocumentDetail {
    return toDetail(this.require(id));
  }

  require(id: string): DocumentRow {
    const row = this.repo.get(id);
    if (!row) throw notFound('Document');
    return row;
  }

  create(input: { id?: string; title?: string; markdown?: string }): DocumentDetail {
    const now = nowIso();
    const markdown = input.markdown ?? '';
    const custom = Boolean(input.title?.trim());
    const row: DocumentRow = {
      id: input.id ?? newId('document'),
      title: custom ? input.title!.trim() : deriveTitle(markdown),
      title_is_custom: custom ? 1 : 0,
      markdown,
      revision: 1,
      created_at: now,
      updated_at: now,
      deleted_at: null,
    };
    this.repo.insert(row);
    this.events.emit('document:saved', { documentId: row.id });
    return toDetail(row);
  }

  /**
   * Optimistic concurrency: the write only lands if `baseRevision` is still the
   * stored revision. Otherwise the caller gets 409 with the current document.
   */
  save(id: string, markdown: string, baseRevision: number): DocumentDetail {
    const row = this.require(id);
    if (row.revision === baseRevision && row.markdown === markdown) return toDetail(row);
    const title = row.title_is_custom ? row.title : deriveTitle(markdown);
    const ok = this.repo.updateContent(id, baseRevision, { markdown, title, updatedAt: nowIso() });
    if (!ok) {
      throw new AppError(409, 'conflict', 'This document was changed elsewhere.', {
        current: this.get(id),
      });
    }
    this.events.emit('document:saved', { documentId: id });
    return this.get(id);
  }

  /** Replace content regardless of revision (used by version restore). */
  overwrite(id: string, markdown: string): DocumentDetail {
    const row = this.require(id);
    const title = row.title_is_custom ? row.title : deriveTitle(markdown);
    this.repo.overwriteContent(id, { markdown, title, updatedAt: nowIso() });
    this.events.emit('document:saved', { documentId: id });
    return this.get(id);
  }

  rename(id: string, title: string): DocumentDetail {
    this.require(id);
    this.repo.rename(id, title.trim(), nowIso());
    return this.get(id);
  }

  remove(id: string): void {
    this.require(id);
    this.repo.setDeleted(id, nowIso());
  }

  restore(id: string): DocumentDetail {
    if (!this.repo.get(id, true)) throw notFound('Document');
    this.repo.setDeleted(id, null);
    return this.get(id);
  }
}

export function deriveTitle(markdown: string): string {
  return (firstHeadingText(markdown) ?? UNTITLED).slice(0, 200);
}

function toSummary(row: DocumentRow): DocumentSummary {
  return {
    id: row.id,
    title: row.title,
    revision: row.revision,
    updatedAt: row.updated_at,
    excerpt: excerpt(row.markdown),
  };
}

function toDetail(row: DocumentRow): DocumentDetail {
  return {
    id: row.id,
    title: row.title,
    titleIsCustom: row.title_is_custom === 1,
    markdown: row.markdown,
    revision: row.revision,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** First prose line, stripped of the most common markdown syntax, for the sidebar. */
function excerpt(markdown: string): string {
  const line = markdown
    .split('\n')
    .map((l) => l.trim())
    .find(
      (l) =>
        l &&
        !l.startsWith('#') &&
        !l.startsWith('![') &&
        !l.startsWith('```') &&
        !/^[-*_]{3,}$/.test(l),
    );
  return (line ?? '')
    .replace(/[*_`>#]|!?\[([^\]]*)\]\([^)]*\)/g, (m, text: string | undefined) => text ?? '')
    .slice(0, 140);
}
