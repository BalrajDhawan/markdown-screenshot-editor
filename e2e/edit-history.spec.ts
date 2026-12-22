import { expect, test, type Page } from '@playwright/test';
import { dragOnCanvas, pastePng, waitForSaved } from './helpers';

const meta = (page: Page) => page.locator('.shot-footer-meta');
const historyItems = (page: Page) => page.locator('.shot-history-item');

async function openEditor(page: Page) {
  await page.locator('.doc-image-button').click();
  await expect(page.locator('.shot-canvas')).toBeVisible();
  // The saved states have loaded (they also seed undo).
  await expect(historyItems(page).first()).toBeVisible();
}

async function saveEditor(page: Page) {
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('.shot-overlay')).toBeHidden();
}

async function imageState(page: Page) {
  return page.evaluate(async () => {
    const id = document.querySelector('.doc-image')!.getAttribute('data-image-id');
    const record = await (await fetch(`/api/images/${id}/meta`)).json();
    return {
      editRev: record.editRev as number,
      types: (record.edit.annotations as { type: string }[]).map((a) => a.type),
    };
  });
}

async function documentMarkdown(page: Page) {
  const id = new URL(page.url()).pathname.split('/').pop();
  return page.evaluate(
    async (docId) => (await (await fetch(`/api/documents/${docId}`)).json()).markdown as string,
    id,
  );
}

test('screenshot edits keep a history: undo past a save, restore an older state, survive a reload', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'New document' }).click();
  await page.locator('.doc-prose').click();
  await page.keyboard.type('# Edit history');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Text that screenshot restores must not touch.');
  await page.keyboard.press('Enter');
  await pastePng(page);
  await expect(page.locator('.doc-image-svg')).toBeVisible();
  await waitForSaved(page);

  // Two separate saves: a rectangle, then an arrow.
  await openEditor(page);
  await page.keyboard.press('r');
  await dragOnCanvas(page, [0.55, 0.3], [0.8, 0.45]);
  await saveEditor(page);
  await openEditor(page);
  await page.keyboard.press('a');
  await dragOnCanvas(page, [0.2, 0.7], [0.4, 0.5]);
  await saveEditor(page);
  expect(await imageState(page)).toEqual({ editRev: 2, types: ['rect', 'arrow'] });
  // The text autosave may still be in flight on a slow machine: wait for the server copy.
  await expect
    .poll(() => documentMarkdown(page), { timeout: 15_000 })
    .toMatch(/Text that screenshot restores must not touch\.[\s\S]*\/api\/images\/img_/);
  const markdown = await documentMarkdown(page);

  // Reopen: the list shows each save, and undo walks back past them.
  await openEditor(page);
  await expect(historyItems(page)).toHaveText([
    /Arrow added.*Current/,
    /Rectangle added/,
    /Original screenshot/,
  ]);
  await expect(meta(page)).toContainText('2 annotations');
  await page.keyboard.press('Control+z');
  await expect(meta(page)).toContainText('1 annotation');
  await page.keyboard.press('Control+z');
  await expect(meta(page)).toContainText('0 annotations');
  await page.keyboard.press('Control+Shift+z');
  await expect(meta(page)).toContainText('1 annotation');
  // Saving the undone state is a new rev; nothing earlier is rewritten.
  await saveEditor(page);
  expect(await imageState(page)).toEqual({ editRev: 3, types: ['rect'] });

  // Preview an older save, then restore it as a new, undoable step.
  await openEditor(page);
  await expect(historyItems(page)).toHaveCount(4);
  await expect(historyItems(page).first()).toContainText('Arrow deleted');
  await historyItems(page).filter({ hasText: 'Arrow added' }).click();
  await expect(page.locator('.shot-preview-bar')).toBeVisible();
  await expect(meta(page)).toContainText('2 annotations');
  // Read-only while previewing: Save and the editing tools are paused, shortcuts do nothing.
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
  await page.keyboard.press('Control+z');
  await expect(meta(page)).toContainText('2 annotations');
  await page.getByRole('button', { name: 'Restore this' }).click();
  await expect(page.locator('.shot-preview-bar')).toBeHidden();
  await expect(meta(page)).toContainText('2 annotations');
  await page.keyboard.press('Control+z');
  await expect(meta(page)).toContainText('1 annotation');
  await page.keyboard.press('Control+Shift+z');
  await expect(meta(page)).toContainText('2 annotations');
  await saveEditor(page);
  expect(await imageState(page)).toEqual({ editRev: 4, types: ['rect', 'arrow'] });

  // After a reload: the state, the history and the document text are all as expected.
  await page.reload();
  await expect(page.locator('.doc-prose h1')).toHaveText('Edit history');
  expect(await imageState(page)).toEqual({ editRev: 4, types: ['rect', 'arrow'] });
  expect(await documentMarkdown(page)).toBe(markdown);
  await openEditor(page);
  await expect(historyItems(page)).toHaveCount(5);
  await expect(historyItems(page).first()).toContainText(/Arrow added.*Current/);
  await page.keyboard.press('Control+z');
  await expect(meta(page)).toContainText('1 annotation');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Discard' }).click();
  await expect(page.locator('.shot-overlay')).toBeHidden();

  // Document versions name the screenshot and what changed.
  const docId = new URL(page.url()).pathname.split('/').pop();
  const labels = await page.evaluate(
    async (id) =>
      ((await (await fetch(`/api/documents/${id}/versions`)).json()) as { label: string | null }[])
        .map((v) => v.label)
        .filter(Boolean),
    docId,
  );
  expect(labels).toContain('Screenshot 1: arrow added');
  expect(labels).toContain('Screenshot 1: arrow deleted');
});
