import { readFileSync } from 'node:fs';
import { expect, type Locator, type Page } from '@playwright/test';

export const SAMPLE_PNG = readFileSync(
  'samples/03-checkout-visual-audit/images/billing-redaction-screen.png',
).toString('base64');

export async function openDocument(page: Page, title: string): Promise<void> {
  await page.goto('/');
  await page.locator('.doc-row-link', { hasText: title }).click();
  await expect(page.locator('.doc-prose h1')).toBeVisible();
}

export async function waitForSaved(page: Page): Promise<void> {
  await expect(page.locator('.save-indicator')).toHaveText(/Saved/, { timeout: 15_000 });
}

/** Paste a PNG file through a real ClipboardEvent, like a screenshot from the clipboard. */
export async function pastePng(page: Page, base64 = SAMPLE_PNG): Promise<void> {
  await page.evaluate((b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const data = new DataTransfer();
    data.items.add(new File([bytes], 'image.png', { type: 'image/png' }));
    document
      .querySelector('.doc-prose')!
      .dispatchEvent(
        new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
      );
  }, base64);
}

/** Drag on the screenshot editor canvas between two fractional positions. */
export async function dragOnCanvas(
  page: Page,
  from: [number, number],
  to: [number, number],
): Promise<void> {
  const box = (await page.locator('.shot-interaction').boundingBox())!;
  const at = ([fx, fy]: [number, number]) =>
    [box.x + box.width * fx, box.y + box.height * fy] as const;
  await page.mouse.move(...at(from));
  await page.mouse.down();
  await page.mouse.move(...at([(from[0] + to[0]) / 2, (from[1] + to[1]) / 2]), { steps: 5 });
  await page.mouse.move(...at(to), { steps: 5 });
  await page.mouse.up();
}

export async function clickCenter(page: Page, locator: Locator): Promise<void> {
  const box = (await locator.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

/** Put the caret at the very end of an element's text (End only reaches the end of the visual line). */
export async function caretToEnd(locator: Locator): Promise<void> {
  await locator.evaluate((el) => {
    (el.closest('[contenteditable]') as HTMLElement).focus();
    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
  });
}
