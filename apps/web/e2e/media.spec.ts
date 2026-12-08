import { expect, test, type Page } from '@playwright/test';

/**
 * D05 review screenshots: a question with an image and a sound, plus the media
 * list against mockup screen 04. The fixture package is the same one D04 uses.
 *
 * Paths are built from `import.meta.url` and `HOME` so this file stays free of
 * `node:*` imports (INV-M6); `Buffer` and `atob` are Node globals.
 */
const ARTIFACTS_DIR = `${process.env['HOME'] ?? '.'}/personal/siqraft/Artifacts/D05`;
const FIXTURE = decodeURIComponent(
  new URL('../../../fixtures/si/test.siq', import.meta.url).pathname,
);

async function prepare(page: Page, theme: 'light' | 'dark'): Promise<void> {
  await page.addInitScript((mode: string) => {
    window.localStorage.setItem('siqraft.theme', mode);
    window.localStorage.setItem('siqraft.lang', 'ru');
  }, theme);
}

async function openEditor(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByTestId('open-file').setInputFiles(FIXTURE);
  await expect(page.getByTestId('question-editor')).toBeVisible();
  // Use the empty second question so the screenshot is not dominated by the
  // fixture's built-in video preview.
  await page.getByRole('button', { name: /Без текста Картинка/ }).click();
  await expect(page.getByTestId('question-price')).toHaveValue('1');
  const removeButtons = page.locator('[data-testid^="remove-content-"]');
  while ((await removeButtons.count()) > 0) {
    await removeButtons.first().click();
    await page.waitForTimeout(20);
  }
  await page.evaluate(() => document.fonts.ready);
}

/** Draws a small Prague-ish image in the page and returns PNG bytes. */
async function pngBytes(page: Page): Promise<Uint8Array> {
  const dataUrl = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 360;
    const context = canvas.getContext('2d');
    if (context === null) {
      return '';
    }
    const gradient = context.createLinearGradient(0, 0, 640, 360);
    gradient.addColorStop(0, '#7aa7d8');
    gradient.addColorStop(1, '#e3c27b');
    context.fillStyle = gradient;
    context.fillRect(0, 0, 640, 360);
    context.fillStyle = '#463a2b';
    context.fillRect(120, 130, 400, 190);
    context.fillStyle = '#b54b3d';
    context.beginPath();
    context.moveTo(100, 140);
    context.lineTo(320, 40);
    context.lineTo(540, 140);
    context.closePath();
    context.fill();
    context.fillStyle = '#f3e7c8';
    context.font = 'bold 44px sans-serif';
    context.textAlign = 'center';
    context.fillText('Пражский Град', 320, 250);
    return canvas.toDataURL('image/png');
  });
  return Buffer.from(dataUrl.split(',')[1] ?? '', 'base64');
}

async function fillQuestion(page: Page): Promise<void> {
  const price = page.getByTestId('question-price');
  await price.fill('300');
  await price.press('Tab');

  await page.getByTestId('add-content-text').click();
  const text = page.locator('[data-testid^="content-text-"]').last();
  await text.fill('Какой пражский замок считается крупнейшим в мире по площади?');
  await text.press('Tab');

  await page.getByTestId('media-file-image').setInputFiles({
    name: 'prague.png',
    mimeType: 'image/png',
    buffer: Buffer.from(await pngBytes(page)),
  });
  await expect(page.locator('img[data-testid^="content-media-"]')).toBeVisible();

  await page.getByTestId('media-file-audio').setInputFiles({
    name: 'vltava.mp3',
    mimeType: 'audio/mpeg',
    buffer: Buffer.from(new Uint8Array(64)),
  });
  await expect(page.locator('audio[data-testid^="content-media-"]')).toBeVisible();
}

async function screenshot(page: Page, name: string): Promise<void> {
  await page.screenshot({
    path: `${ARTIFACTS_DIR}/${name}`,
    animations: 'disabled',
  });
}

test('question with an image and a sound', async ({ page }) => {
  await prepare(page, 'light');
  await openEditor(page);
  await fillQuestion(page);
  await screenshot(page, '02-question-media-light.png');
});

test('media list, light theme', async ({ page }) => {
  await prepare(page, 'light');
  await openEditor(page);
  await fillQuestion(page);

  await page.getByTestId('show-media').click();
  await expect(page.getByTestId('media-panel')).toBeVisible();
  await expect(page.getByTestId('media-card-Images-prague.png')).toBeVisible();
  await expect(page.getByTestId('media-card-Audio-vltava.mp3')).toBeVisible();

  await page.getByTestId('media-add-file-input').setInputFiles({
    name: 'zamek.jpg',
    mimeType: 'image/jpeg',
    buffer: Buffer.from(new Uint8Array(32)),
  });
  await expect(page.getByTestId('media-card-Images-zamek.jpg')).toContainText('Не используется');

  await page.evaluate(() => document.fonts.ready);
  await screenshot(page, '04-media-light.png');
});

test('media list, dark theme', async ({ page }) => {
  await prepare(page, 'dark');
  await openEditor(page);
  await fillQuestion(page);

  await page.getByTestId('show-media').click();
  await expect(page.getByTestId('media-panel')).toBeVisible();
  await expect(page.getByTestId('media-card-Images-prague.png')).toBeVisible();

  await page.getByTestId('media-add-file-input').setInputFiles({
    name: 'zamek.jpg',
    mimeType: 'image/jpeg',
    buffer: Buffer.from(new Uint8Array(32)),
  });
  await expect(page.getByTestId('media-card-Images-zamek.jpg')).toContainText('Не используется');

  await page.evaluate(() => document.fonts.ready);
  await screenshot(page, '04-media-dark.png');
});
