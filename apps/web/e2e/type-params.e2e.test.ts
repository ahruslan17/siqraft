import { expect, test, type Page } from '@playwright/test';

import { demoPackageBytes } from './demo-package.js';
import { capture } from './test-utils/artifacts.js';
import { selectInline } from './test-utils/inline-select.js';

/**
 * D09: the type-parameters card for a secret, a stake and a `forAll` question,
 * built from the shared demo package (D02). Review shots are only written with
 * `SIQRAFT_SHOTS=1` (X06).
 */

async function openDemoQuestion(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.localStorage.setItem('siqraft.theme', 'light');
    window.localStorage.setItem('siqraft.lang', 'ru');
  });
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

async function fillAndBlur(page: Page, testId: string, value: string): Promise<void> {
  const field = page.getByTestId(testId);
  await field.fill(value);
  await field.press('Tab');
}

async function screenshot(page: Page, name: string): Promise<void> {
  await capture(page, 'D09', name);
}

test('secret question parameters', async ({ page }) => {
  await openDemoQuestion(page);

  await selectInline(page, 'question-type', 'secret');
  await expect(page.getByTestId('type-params')).toBeVisible();
  await expect(page.getByTestId('type-param-theme')).toBeVisible();
  await fillAndBlur(page, 'type-param-theme', 'Прага');
  await selectInline(page, 'type-param-selection-mode', 'exceptCurrent');
  await expect(page.getByTestId('type-param-selection-mode')).toHaveText('Кроме текущего');
  await fillAndBlur(page, 'type-param-price-min', '100');
  await fillAndBlur(page, 'type-param-price-max', '500');
  await fillAndBlur(page, 'type-param-price-step', '100');
  await expect(page.getByTestId('type-param-price-step')).toHaveValue('100');

  await screenshot(page, '02-type-params-secret-light.png');
});

test('stake question parameters', async ({ page }) => {
  await openDemoQuestion(page);

  await selectInline(page, 'question-type', 'stake');
  await expect(page.getByTestId('type-param-stake-visibility')).toBeVisible();
  await selectInline(page, 'type-param-stake-visibility', 'hidden');
  await expect(page.getByTestId('type-param-stake-visibility')).toHaveText('Скрыта');

  await screenshot(page, '02-type-params-stake-light.png');
});

test('for-all question parameters', async ({ page }) => {
  await openDemoQuestion(page);

  await selectInline(page, 'question-type', 'forAll');
  await expect(page.getByTestId('type-param-completion-mode')).toBeVisible();
  await selectInline(page, 'type-param-completion-mode', 'firstCorrect');
  await expect(page.getByTestId('type-param-completion-mode')).toHaveText('Первый верный ответ');

  await screenshot(page, '02-type-params-forall-light.png');
});
