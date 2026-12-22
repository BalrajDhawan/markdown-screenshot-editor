import { describe, expect, it } from 'vitest';
import type { Version } from '@mse/shared';
import { versionTitle } from '../src/history/HistoryPanel';
import { entryTitle } from '../src/screenshot/EditHistoryList';

const version = (reason: Version['reason'], label: string | null): Version => ({
  id: 'v',
  documentId: 'd',
  createdAt: '2026-01-01T00:00:00.000Z',
  label,
  reason,
  title: 'T',
  wordCount: 1,
  imageCount: 1,
  summary: {
    wordsAdded: 0,
    wordsRemoved: 0,
    imagesAdded: 0,
    imagesRemoved: 0,
    imagesEdited: 1,
    changedImageIds: [],
  },
});

describe('version and saved-state titles', () => {
  it('uses the screenshot label for image-edit versions, with a generic fallback', () => {
    expect(versionTitle(version('image-edit', 'Checkout: blur added'))).toBe(
      'Checkout: blur added',
    );
    expect(versionTitle(version('image-edit', null))).toBe('Screenshot edited');
    expect(versionTitle(version('auto', 'ignored'))).not.toBe('ignored');
  });

  it('titles saved screenshot states by what changed or where they came from', () => {
    const entry = (source: 'upload' | 'edit' | 'backfill' | 'copy', changes: string[]) => ({
      editRev: 1,
      edit: { crop: null, annotations: [] },
      changes,
      source,
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    expect(entryTitle(entry('upload', []))).toBe('Original screenshot');
    expect(entryTitle(entry('edit', ['Blur added', 'Crop changed', 'Arrow moved']))).toBe(
      'Blur added, crop changed and 1 more',
    );
    expect(entryTitle(entry('backfill', []))).toBe('Saved before history was kept');
    expect(entryTitle(entry('copy', ['Blur added']))).toBe('Copied: blur added');
  });
});
