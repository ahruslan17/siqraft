import { expect, test, type Page } from '@playwright/test';

import { demoPackageBytes } from './demo-package.js';
import { artifactDir, writeShot } from './test-utils/artifacts.js';
import { selectInline } from './test-utils/inline-select.js';

/**
 * RD08 acceptance shots: answers, options, comments, sources and authors as
 * quiet single-column sections on the multi-round demo package.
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

async function selectQuestion(page: Page, text: string, price: number): Promise<void> {
  await page.locator('[data-kind="question"]').filter({ hasText: text }).click();
  await expect(page.getByTestId('question-editor')).toBeVisible();
  await expect(page.getByTestId('question-price')).toHaveValue(String(price));
}

async function scrollEditorToBottom(page: Page): Promise<void> {
  await page.getByTestId('question-editor').evaluate((editor) => {
    if (editor instanceof HTMLElement) {
      editor.scrollTop = editor.scrollHeight;
    }
  });
}

async function screenshot(page: Page, name: string): Promise<void> {
  await page.mouse.move(0, 0);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await writeShot(page, artifactDir('RD08'), name);
}

test('RD08 editor bottom, light and dark', async ({ page }) => {
  for (const theme of ['light', 'dark'] as const) {
    await prepare(page, theme);
    await page.goto('/');
    await openDemoPackage(page);
    await selectQuestion(page, 'Какой пражский замок', 500);
    const comment = page.getByTestId('question-comment');
    await comment.fill('Ведущий зачитывает пояснение после ответа.');
    await comment.press('Tab');
    await scrollEditorToBottom(page);
    await screenshot(page, `editor-bottom-${theme}.png`);
  }
});

test('RD08 select answer options, light', async ({ page }) => {
  await prepare(page, 'light');
  await page.goto('/');
  await openDemoPackage(page);
  await selectQuestion(page, 'На какой реке стоит Прага?', 200);
  await selectInline(page, 'answer-type', 'select');

  await page.getByTestId('add-answer-option').click();
  await page.getByTestId('answer-option-0').fill('Влтава');
  await page.getByTestId('answer-option-0').press('Tab');
  await page.getByTestId('add-answer-option').click();
  await page.getByTestId('answer-option-1').fill('Лаба');
  await page.getByTestId('answer-option-1').press('Tab');
  await expect(page.getByTestId('answer-option-1')).toHaveValue('Лаба');

  await page.getByTestId('add-answer-option').scrollIntoViewIfNeeded();
  await screenshot(page, 'options-light.png');
});

test('RD08 answer remove button on hover, light', async ({ page }) => {
  await prepare(page, 'light');
  await page.goto('/');
  await openDemoPackage(page);
  await selectQuestion(page, 'На какой реке стоит Прага?', 200);

  const answer = page.getByTestId('right-answer-0');
  await answer.scrollIntoViewIfNeeded();
  await answer.hover();
  await expect(page.getByTestId('remove-right-answer-0')).toHaveCSS('opacity', '1');
  await writeShot(page, artifactDir('RD08'), 'answer-hover-light.png');
});
