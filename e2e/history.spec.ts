import { expect, test } from '@playwright/test';
import { caretToEnd, openDocument, waitForSaved } from './helpers';

test('saves a named version, previews it, restores it and undoes the restore', async ({ page }) => {
  await openDocument(page, 'Checkout Flow');
  await page.getByRole('button', { name: 'History' }).click();
  await page.getByRole('button', { name: 'Save version' }).click();
  await page.getByPlaceholder('Name this version (optional)').fill('Before cleanup');
  await page.keyboard.press('Enter');
  await expect(page.locator('.history-item-title', { hasText: 'Before cleanup' })).toBeVisible();

  await caretToEnd(page.locator('.doc-prose h1'));
  await page.keyboard.type(' DRAFT');
  await waitForSaved(page);

  await page.locator('.history-item', { hasText: 'Before cleanup' }).click();
  await expect(page.frameLocator('.version-preview-frame').locator('h1')).not.toContainText(
    'DRAFT',
  );
  await page.getByRole('button', { name: 'Restore this version' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Restore' }).click();
  await expect(page.locator('.doc-prose h1')).not.toContainText('DRAFT');
  await expect(page.locator('.history-item-title').first()).toHaveText(
    'Restored an earlier version',
  );

  // Undo the restore from the toast.
  await page.locator('.toast').getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('.doc-prose h1')).toContainText('DRAFT');
});
