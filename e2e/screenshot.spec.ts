import { expect, test } from '@playwright/test';
import { dragOnCanvas, pastePng, waitForSaved } from './helpers';

test('pastes a screenshot, annotates and crops it, and every edit stays editable after a reload', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'New document' }).click();
  await page.locator('.doc-prose').click();
  await page.keyboard.type('# Annotated screenshot');
  await page.keyboard.press('Enter');
  await pastePng(page);
  await expect(page.locator('.doc-image-svg')).toBeVisible();
  await waitForSaved(page);

  await page.locator('.doc-image-button').click();
  await expect(page.locator('.shot-canvas')).toBeVisible();

  await page.keyboard.press('r');
  await dragOnCanvas(page, [0.55, 0.3], [0.8, 0.45]);
  await page.keyboard.press('a');
  await dragOnCanvas(page, [0.4, 0.7], [0.56, 0.44]);
  await page.keyboard.press('b');
  await dragOnCanvas(page, [0.1, 0.2], [0.35, 0.3]);
  await page.keyboard.press('t');
  const box = (await page.locator('.shot-interaction').boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.2, box.y + box.height * 0.75);
  await page.keyboard.type('Credit applied');
  await page.keyboard.press('Escape');
  await expect(page.locator('.shot-footer-meta')).toContainText('4 annotations');

  // Undo and redo the text.
  await page.keyboard.press('Control+z');
  await expect(page.locator('.shot-footer-meta')).toContainText('3 annotations');
  await page.keyboard.press('Control+Shift+z');
  await expect(page.locator('.shot-footer-meta')).toContainText('4 annotations');

  // Crop by dragging the top-left handle inwards.
  await page.keyboard.press('c');
  const crop = (await page.locator('.shot-interaction').boundingBox())!;
  await page.mouse.move(crop.x + 2, crop.y + 2);
  await page.mouse.down();
  await page.mouse.move(crop.x + crop.width * 0.05, crop.y + crop.height * 0.1, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.press('Enter');
  await expect(page.locator('.shot-footer-meta')).toContainText('(cropped)');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('.shot-overlay')).toBeHidden();

  await page.reload();
  await page.locator('.doc-image-button').click();
  await expect(page.locator('[data-hit]')).toHaveCount(4);
  await expect(page.locator('.shot-footer-meta')).toContainText('(cropped)');

  // Move the rectangle: it is selectable, shows resize handles, and moves.
  const rect = page.locator('[data-hit]').first();
  const before = (await rect.boundingBox())!;
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
  await page.mouse.down();
  await page.mouse.move(before.x + before.width / 2 + 40, before.y + before.height / 2 + 20, {
    steps: 5,
  });
  await page.mouse.up();
  await expect(page.locator('[data-handle]')).toHaveCount(8);
  const after = (await rect.boundingBox())!;
  expect(after.x - before.x).toBeGreaterThan(30);

  // Delete the arrow, reset the crop.
  await page.locator('[data-hit]').nth(1).click();
  await page.keyboard.press('Backspace');
  await expect(page.locator('.shot-footer-meta')).toContainText('3 annotations');
  await page.keyboard.press('c');
  await page.getByRole('button', { name: 'Reset crop' }).click();
  await page.keyboard.press('Enter');
  await expect(page.locator('.shot-footer-meta')).not.toContainText('(cropped)');
  await page.keyboard.press('Control+s');
  await expect(page.locator('.shot-overlay')).toBeHidden();

  const edit = await page.evaluate(async () => {
    const id = document.querySelector('.doc-image')!.getAttribute('data-image-id');
    return (await (await fetch(`/api/images/${id}/meta`)).json()).edit;
  });
  expect(edit.crop).toBeNull();
  expect(edit.annotations.map((a: { type: string }) => a.type).sort()).toEqual([
    'blur',
    'rect',
    'text',
  ]);
});

test('pixelates a region and shows the same mosaic after a reload', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.getByRole('button', { name: 'New document' }).click();
  await page.locator('.doc-prose').click();
  await page.keyboard.type('# Pixelate');
  await page.keyboard.press('Enter');
  await pastePng(page);
  await expect(page.locator('.doc-image-svg')).toBeVisible();
  await waitForSaved(page);

  await page.locator('.doc-image-button').click();
  await page.keyboard.press('b');
  await page.getByRole('radio', { name: 'Pixelate' }).click();
  await dragOnCanvas(page, [0.1, 0.2], [0.4, 0.35]);
  await expect(page.locator('.shot-canvas image[style*="pixelated"]')).toHaveCount(1);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('.shot-overlay')).toBeHidden();
  await expect(page.locator('.doc-image-svg image[style*="pixelated"]')).toHaveCount(1);

  await page.reload();
  await expect(page.locator('.doc-image-svg image[style*="pixelated"]')).toHaveCount(1);
  expect(errors).toEqual([]);
});
