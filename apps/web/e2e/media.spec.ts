import { expect, test, type Page } from '@playwright/test';

import { demoPackageBytes } from './demo-package.js';

/**
 * D05 review screenshots: a question with an image and a sound, plus the media
 * list against mockup screen 04. Both come from the shared demo package (D02),
 * which has a valid image, an unused file and a dangling reference.
 *
 * Paths are built from `HOME` so this file stays free of `node:*` imports
 * (INV-M6); `Buffer` is a Node global.
 */
const ARTIFACTS_DIR = `${process.env['HOME'] ?? '.'}/personal/siqraft/Artifacts/D05`;

// 0.4 s 440 Hz mono MP3 (the page must decode it to show <audio> controls).
const MP3_BASE64 =
  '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';

async function prepare(page: Page, theme: 'light' | 'dark'): Promise<void> {
  await page.addInitScript((mode: string) => {
    window.localStorage.setItem('siqraft.theme', mode);
    window.localStorage.setItem('siqraft.lang', 'ru');
  }, theme);
}

async function openDemoPackage(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByTestId('open-file').setInputFiles({
    name: 'demo.siq',
    mimeType: 'application/x-siq',
    buffer: Buffer.from(demoPackageBytes()),
  });
  await expect(page.getByTestId('tree-panel')).toContainText('Раунд 1');
  await page.locator('[data-kind="question"]').filter({ hasText: 'Какой пражский замок' }).click();
  await expect(page.getByTestId('question-price')).toHaveValue('500');
  await page.evaluate(() => document.fonts.ready);
}

async function addSound(page: Page): Promise<void> {
  await page.getByTestId('media-file-audio').setInputFiles({
    name: 'vltava.mp3',
    mimeType: 'audio/mpeg',
    buffer: Buffer.from(MP3_BASE64, 'base64'),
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
  await openDemoPackage(page);
  await expect(page.locator('img[data-testid^="content-media-"]')).toBeVisible();
  await addSound(page);
  await screenshot(page, '02-question-media-light.png');
});

test('media list, light theme', async ({ page }) => {
  await prepare(page, 'light');
  await openDemoPackage(page);
  await page.getByTestId('show-media').click();
  await expect(page.getByTestId('media-panel')).toBeVisible();
  await expect(page.getByTestId('media-card-Images-prague.png')).toBeVisible();
  await expect(page.getByTestId('media-card-Images-zamek.png')).toContainText('Не используется');
  await expect(page.getByTestId('media-card-Images-orloj.jpg')).toContainText('Файл отсутствует');
  await page.evaluate(() => document.fonts.ready);
  await screenshot(page, '04-media-light.png');
});

test('media list, dark theme', async ({ page }) => {
  await prepare(page, 'dark');
  await openDemoPackage(page);
  await page.getByTestId('show-media').click();
  await expect(page.getByTestId('media-panel')).toBeVisible();
  await expect(page.getByTestId('media-card-Images-prague.png')).toBeVisible();
  await expect(page.getByTestId('media-card-Images-orloj.jpg')).toContainText('Файл отсутствует');
  await page.evaluate(() => document.fonts.ready);
  await screenshot(page, '04-media-dark.png');
});
