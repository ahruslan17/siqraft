import { expect, test, type Page } from '@playwright/test';

import { demoPackageBytes } from './demo-package.js';
import { artifactDir, writeShot } from './test-utils/artifacts.js';

/**
 * RD05 acceptance shots: the redesigned tree header, quiet 32px rows, the +
 * menu and the expanded search on a multi-round demo package.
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

async function screenshot(page: Page, name: string, ticket = 'RD05'): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await writeShot(page, artifactDir(ticket), name);
}

test('RD05 main screen, light and dark', async ({ page }) => {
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

test('RD05 + menu open, light', async ({ page }) => {
  await prepare(page, 'light');
  await page.goto('/');
  await openDemoPackage(page);
  await page.locator('[data-kind="question"]').filter({ hasText: 'Какой пражский замок' }).click();
  await expect(page.getByTestId('question-editor')).toBeVisible();
  await page.getByTestId('tree-add').click();
  await expect(page.getByRole('menu')).toBeVisible();
  await writeShot(page, artifactDir('RD05'), 'add-menu-light.png');
});

test('RD05 expanded search with query, light', async ({ page }) => {
  await prepare(page, 'light');
  await page.goto('/');
  await openDemoPackage(page);
  await selectQuestion(page, 'На какой реке стоит Прага?', 200);
  await page.getByTestId('tree-search-open').click();
  await page.getByRole('searchbox', { name: 'Поиск по дереву' }).fill('Прага');
  await expect(page.locator('mark').first()).toBeVisible();
  await expect(page.getByTestId('tree-panel')).toContainText('Совпадений:');
  await writeShot(page, artifactDir('RD05'), 'search-light.png');
});

test('RDP1 tree on multi-round fixture, light', async ({ page }) => {
  await prepare(page, 'light');
  await page.goto('/');
  await openDemoPackage(page);
  await selectQuestion(page, 'Какой пражский замок', 500);
  await screenshot(page, 'tree-light.png', 'RDP1');
});
