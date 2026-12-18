import { expect, test } from '@playwright/test';
import { caretToEnd, openDocument, waitForSaved } from './helpers';

test.describe('markdown editor', () => {
  test('opens with the three seeded samples', async ({ page }) => {
    await page.goto('/');
    for (const title of [
      'Setting Up SAML 2.0 SSO & Role Permissions',
      'Webhook Delivery & Retry Architecture Runbook',
      'Checkout Flow Visual Audit & Redaction Checklist',
    ]) {
      await expect(page.locator('.doc-row-title', { hasText: title })).toBeVisible();
    }
    // Opening the app lands on a document, never on an empty screen.
    await expect(page).toHaveURL(/\/d\/doc_/);
  });

  test('formats markdown inline as you type and keeps it after a reload', async ({ page }) => {
    const run = Date.now().toString(36);
    await openDocument(page, 'Setting Up SAML');
    const editor = page.locator('.doc-prose');
    // The sample ends with a list: go to the end, then leave the list with an empty item.
    await caretToEnd(editor.locator('> *').last());
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.keyboard.type(`## Rollout notes ${run}`);
    await page.keyboard.press('Enter');
    await page.keyboard.type(
      'Ship **carefully** with `feature-flags` and read [the guide](https://example.com/guide) first.',
    );
    await page.keyboard.press('Enter');
    await page.keyboard.type('> Keep a break-glass owner.');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.keyboard.type(`- [ ] Notify support ${run}`);
    await waitForSaved(page);

    await page.reload();
    await expect(editor.locator('h2', { hasText: `Rollout notes ${run}` })).toBeVisible();
    await expect(editor.locator('strong', { hasText: 'carefully' })).toBeVisible();
    await expect(editor.locator('code', { hasText: 'feature-flags' })).toBeVisible();
    await expect(editor.locator('a[href="https://example.com/guide"]')).toHaveText('the guide');
    await expect(editor.locator('blockquote', { hasText: 'break-glass owner' })).toBeVisible();
    await expect(
      editor.locator('ul[data-type="taskList"]', { hasText: `Notify support ${run}` }),
    ).toBeVisible();

    const markdown = await page.evaluate(async () => {
      const id = location.pathname.split('/d/')[1];
      return (await (await fetch(`/api/documents/${id}`)).json()).markdown as string;
    });
    expect(markdown).toContain(`## Rollout notes ${run}`);
    expect(markdown).toContain(
      'Ship **carefully** with `feature-flags` and read [the guide](https://example.com/guide) first.',
    );
    expect(markdown).toContain(`- [ ] Notify support ${run}`);
  });

  test('inserts blocks from the slash menu', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'New document' }).click();
    await page.locator('.doc-prose').click();
    await page.keyboard.type('# Slash test');
    await page.keyboard.press('Enter');
    await page.keyboard.type('/table');
    await expect(page.locator('.slash-menu')).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page.locator('.doc-prose table')).toBeVisible();
    await page.keyboard.type('Cell A1');
    await waitForSaved(page);
    await expect(page.locator('.title-field')).toHaveText('Slash test');
  });

  test('never loses edits made while the server is unreachable', async ({ page, context }) => {
    await openDocument(page, 'Checkout Flow');
    await caretToEnd(page.locator('.doc-prose h1'));
    await context.setOffline(true);
    await page.keyboard.type(' (offline edit)');
    await expect(page.locator('.save-indicator')).toContainText('Offline', { timeout: 15_000 });
    await page.reload().catch(() => {});
    await context.setOffline(false);
    await page.reload();
    await expect(page.locator('.doc-prose h1')).toContainText('(offline edit)');
    await waitForSaved(page);
  });
});
