import { expect, test, type Page } from '@playwright/test';

import { demoPackageBytes } from './demo-package.js';

/**
 * D09 review screenshots: the type-parameters card for a secret, a stake and a
 * `forAll` question, built from the shared demo package (D02).
 *
 * Paths are built from `HOME` so this file stays free of `node:*` imports
 * (INV-M6); `Buffer` is a Node global.
 */
const ARTIFACTS_DIR = `${process.env['HOME'] ?? '.'}/personal/siqraft/Artifacts/D09`;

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
  await expect(page.getByTestId('type-params')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

async function fillAndBlur(page: Page, testId: string, value: string): Promise<void> {
  const field = page.getByTestId(testId);
  await field.fill(value);
  await field.press('Tab');
}

async function screenshot(page: Page, name: string): Promise<void> {
  await page.screenshot({
    path: `${ARTIFACTS_DIR}/${name}`,
    animations: 'disabled',
  });
}

test('secret question parameters', async ({ page }) => {
  await openDemoQuestion(page);

  await page.getByTestId('question-type').selectOption('secret');
  await expect(page.getByTestId('type-param-theme')).toBeVisible();
  await fillAndBlur(page, 'type-param-theme', 'Прага');
  await page.getByTestId('type-param-selection-mode').selectOption('exceptCurrent');
  await fillAndBlur(page, 'type-param-price-min', '100');
  await fillAndBlur(page, 'type-param-price-max', '500');
  await fillAndBlur(page, 'type-param-price-step', '100');
  await expect(page.getByTestId('type-param-price-step')).toHaveValue('100');

  await screenshot(page, '02-type-params-secret-light.png');
});

test('stake question parameters', async ({ page }) => {
  await openDemoQuestion(page);

  await page.getByTestId('question-type').selectOption('stake');
  await expect(page.getByTestId('type-param-stake-visibility')).toBeVisible();
  await page.getByTestId('type-param-stake-visibility').selectOption('hidden');
  await expect(page.getByTestId('type-param-stake-visibility')).toHaveValue('hidden');

  await screenshot(page, '02-type-params-stake-light.png');
});

test('for-all question parameters', async ({ page }) => {
  await openDemoQuestion(page);

  await page.getByTestId('question-type').selectOption('forAll');
  await expect(page.getByTestId('type-param-completion-mode')).toBeVisible();
  await page.getByTestId('type-param-completion-mode').selectOption('firstCorrect');
  await expect(page.getByTestId('type-param-completion-mode')).toHaveValue('firstCorrect');

  await screenshot(page, '02-type-params-forall-light.png');
});
