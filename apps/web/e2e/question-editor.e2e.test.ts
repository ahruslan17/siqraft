import { expect, test, type Page } from '@playwright/test';

import { capture } from './test-utils/artifacts.js';

/**
 * D04: the question editor against mockup screen 02. The viewport and the file
 * names follow the D00/D01 screenshots. Review shots are only written with
 * `SIQRAFT_SHOTS=1` (X06).
 *
 * Paths are built from `import.meta.url` and `HOME` so this file stays free of
 * `node:*` imports (INV-M6).
 */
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
  await page.evaluate(() => document.fonts.ready);
}

async function fillQuestion(page: Page): Promise<void> {
  const price = page.getByTestId('question-price');
  await price.fill('300');
  await price.press('Tab');
  await expect(page.getByTestId('question-editor')).toContainText('300');

  await page.getByTestId('question-type').selectOption('secret');

  await page.getByTestId('add-content-text').click();
  const text = page.locator('[data-testid^="content-text-"]').last();
  await text.fill('Какой пражский замок считается крупнейшим в мире по площади?');
  await text.press('Tab');

  await page.getByTestId('add-right-answer').click();
  const right = page.getByTestId('right-answer-0');
  await right.fill('Пражский Град');
  await right.press('Tab');

  await page.getByTestId('add-wrong-answer').click();
  const wrong = page.getByTestId('wrong-answer-0');
  await wrong.fill('Вышеград');
  await wrong.press('Tab');

  const comment = page.getByTestId('question-comment');
  await comment.fill('Ведущий зачитывает пояснение после ответа.');
  await comment.press('Tab');

  const sources = page.getByTestId('question-sources');
  await sources.fill('Википедия · статья «Пражский Град»');
  await sources.press('Tab');

  await page.getByRole('button', { name: 'Свернуть' }).click();
  await expect(page.getByRole('button', { name: 'Развернуть' })).toBeVisible();
}

async function screenshot(page: Page, name: string): Promise<void> {
  await capture(page, 'D04', name);
}

test('question editor, light theme', async ({ page }) => {
  await prepare(page, 'light');
  await openEditor(page);
  await fillQuestion(page);
  await screenshot(page, '02-question-light.png');
});

test('question editor, dark theme', async ({ page }) => {
  await prepare(page, 'dark');
  await openEditor(page);
  await fillQuestion(page);
  await screenshot(page, '02-question-dark.png');
});

test('question with select answers', async ({ page }) => {
  await prepare(page, 'light');
  await openEditor(page);
  await fillQuestion(page);

  await page.getByTestId('answer-type').selectOption('select');
  await page.getByTestId('add-answer-option').click();
  await page.getByTestId('answer-option-0').fill('Прага');
  await page.getByTestId('answer-option-0').press('Tab');
  await page.getByTestId('add-answer-option').click();
  await page.getByTestId('answer-option-1').fill('Брно');
  await page.getByTestId('answer-option-1').press('Tab');
  await expect(page.getByTestId('answer-option-1')).toHaveValue('Брно');
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());

  await screenshot(page, '02-question-options-light.png');
});

test('question with a validation error', async ({ page }) => {
  await prepare(page, 'light');
  await openEditor(page);
  await fillQuestion(page);

  await page.getByTestId('answer-type').selectOption('select');
  await page.getByTestId('add-answer-option').click();
  await page.getByTestId('answer-option-0').fill('Единственный вариант');
  await page.getByTestId('answer-option-0').press('Tab');
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());

  // D07: "Проверить" opens the validation panel, so the editor is not visible
  // while it is open. D04 still requires the selected node's issues above the
  // form: after the check, closing the panel must show the same issue there.
  await page.getByRole('button', { name: 'Проверить' }).click();
  const panel = page.getByTestId('validation-panel');
  await expect(panel).toBeVisible();
  await expect(panel).toContainText('минимум два варианта');

  await panel.getByRole('button', { name: 'Закрыть проверку' }).click();
  await expect(panel).toHaveCount(0);
  await expect(page.getByTestId('question-issues')).toContainText('минимум два варианта');

  await screenshot(page, '02-question-error-light.png');
});
