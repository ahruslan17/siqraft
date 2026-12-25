import { expect, test, type Page } from '@playwright/test';

import { demoImageBytes, demoPackageBytes } from './demo-package.js';
import { artifactDir, writeShot } from './test-utils/artifacts.js';

/**
 * RD07 acceptance shots: the question content as a document. A question with
 * text and an image in both themes, the block controls on hover and the
 * expanded answer media block.
 */
async function prepare(page: Page, theme: 'light' | 'dark'): Promise<void> {
  await page.addInitScript((mode: string) => {
    window.localStorage.setItem('siqraft.theme', mode);
    window.localStorage.setItem('siqraft.lang', 'ru');
  }, theme);
}

async function openDemoPackage(page: Page): Promise<void> {
  await page.getByTestId('open-file').setInputFiles({
    name: 'demo.siq',
    mimeType: 'application/x-siq',
    buffer: Buffer.from(demoPackageBytes()),
  });
  await expect(page.getByTestId('tree-panel')).toContainText('Раунд 1');
  await page.evaluate(() => document.fonts.ready);
}

async function selectQuestion(page: Page): Promise<void> {
  await page.locator('[data-kind="question"]').filter({ hasText: 'Какой пражский замок' }).click();
  await expect(page.getByTestId('question-editor')).toBeVisible();
  await expect(page.getByTestId('question-price')).toHaveValue('500');
  await expect(page.locator('img[data-testid^="content-media-"]')).toBeVisible();
}

async function screenshot(page: Page, name: string): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await writeShot(page, artifactDir('RD07'), name);
}

test('RD07 question text and image, light and dark', async ({ page }) => {
  for (const theme of ['light', 'dark'] as const) {
    await prepare(page, theme);
    await page.goto('/');
    await openDemoPackage(page);
    await selectQuestion(page);
    await screenshot(page, `question-text-image-${theme}.png`);
  }
});

test('RD07 question image hover controls, light', async ({ page }) => {
  await prepare(page, 'light');
  await page.goto('/');
  await openDemoPackage(page);
  await selectQuestion(page);
  const image = page.locator('img[data-testid^="content-media-"]');
  await image.hover();
  await expect(page.getByTestId('remove-content-1')).toBeVisible();
  await writeShot(page, artifactDir('RD07'), 'question-image-hover-light.png');
});

test('RD07 expanded answer media, light', async ({ page }) => {
  await prepare(page, 'light');
  await page.goto('/');
  await openDemoPackage(page);
  await selectQuestion(page);
  await page.getByTestId('answer-content-empty').click();
  await expect(page.getByTestId('answer-content-dropzone')).toBeVisible();
  await page.getByTestId('answer-media-file-image').setInputFiles({
    name: 'answer-prague.png',
    mimeType: 'image/png',
    buffer: Buffer.from(demoImageBytes()),
  });
  await expect(page.locator('img[data-testid^="answer-content-media-"]')).toBeVisible();
  await page.getByTestId('answer-content-dropzone').scrollIntoViewIfNeeded();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await writeShot(page, artifactDir('RD07'), 'answer-media-light.png');
});
