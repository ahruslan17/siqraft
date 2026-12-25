import { expect, test, type Page } from '@playwright/test';

import { demoPackageBytes } from './demo-package.js';
import { artifactDir, writeShot } from './test-utils/artifacts.js';
import { selectInline } from './test-utils/inline-select.js';

/**
 * RD06 acceptance shots: the editor's breadcrumb-only head, the meta line with
 * inline price/type selects, the type menu and a special type with parameters
 * on the shared multi-round demo package.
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

async function screenshot(page: Page, name: string): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await writeShot(page, artifactDir('RD06'), name);
}

async function fillAndBlur(page: Page, testId: string, value: string): Promise<void> {
  const field = page.getByTestId(testId);
  await field.fill(value);
  await field.press('Tab');
}

test('RD06 main screen, light and dark', async ({ page }) => {
  for (const theme of ['light', 'dark'] as const) {
    await prepare(page, theme);
    await page.goto('/');
    await openDemoPackage(page);
    if (theme === 'light') {
      await selectQuestion(page, 'Какой пражский замок', 500);
    } else {
      await selectQuestion(page, 'На какой реке стоит Прага?', 200);
    }
    await screenshot(page, `main-${theme}.png`);
  }
});

test('RD06 question type menu open, light', async ({ page }) => {
  await prepare(page, 'light');
  await page.goto('/');
  await openDemoPackage(page);
  await selectQuestion(page, 'Какой пражский замок', 500);
  await page.getByTestId('question-type').click();
  await expect(page.getByTestId('question-type-menu')).toBeVisible();
  await writeShot(page, artifactDir('RD06'), 'type-menu-light.png');
});

test('RD06 special type with parameters, light', async ({ page }) => {
  await prepare(page, 'light');
  await page.goto('/');
  await openDemoPackage(page);
  await selectQuestion(page, 'Какой пражский замок', 500);
  await selectInline(page, 'question-type', 'secret');
  await expect(page.getByTestId('type-params')).toBeVisible();
  await fillAndBlur(page, 'type-param-theme', 'Прага');
  await selectInline(page, 'type-param-selection-mode', 'exceptCurrent');
  await fillAndBlur(page, 'type-param-price-min', '100');
  await fillAndBlur(page, 'type-param-price-max', '500');
  await fillAndBlur(page, 'type-param-price-step', '100');
  await expect(page.getByTestId('type-param-price-step')).toHaveValue('100');
  await screenshot(page, 'special-type-light.png');
});
