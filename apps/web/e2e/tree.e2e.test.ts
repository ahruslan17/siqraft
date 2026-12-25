import { expect, test, type Page } from '@playwright/test';

import { demoPackageBytes } from './demo-package.js';
import { capture } from './test-utils/artifacts.js';

/**
 * D02: the package tree in both themes, the context menu and a search with
 * highlighted matches. The demo package mirrors the D00 mockup and the selected
 * question shows the D04 editor. The mockup is 1440×900; review shots are only
 * written with `SIQRAFT_SHOTS=1` (X06).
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
  const editor = page.getByTestId('question-editor');
  await expect(editor).toBeVisible();
  await expect(page.getByTestId('question-price')).toHaveValue(String(price));
}

test('tree with the question editor, light theme', async ({ page }) => {
  await prepare(page, 'light');
  await page.goto('/');
  await openDemoPackage(page);
  await selectQuestion(page, 'Какой пражский замок', 500);
  await capture(page, 'D02', '01-tree-light.png');
});

test('tree with the question editor, dark theme', async ({ page }) => {
  await prepare(page, 'dark');
  await page.goto('/');
  await openDemoPackage(page);
  await selectQuestion(page, 'На какой реке стоит Прага?', 200);
  await capture(page, 'D02', '01-tree-dark.png');
});

test('theme editor from the tree, light theme', async ({ page }) => {
  await prepare(page, 'light');
  await page.goto('/');
  await openDemoPackage(page);
  await page.getByTestId('tree-theme-r1.t1').click();
  await expect(page.getByTestId('theme-editor')).toBeVisible();
  await capture(page, 'D02', '04-theme-editor-light.png');
});

test('tree context menu, light theme', async ({ page }) => {
  await prepare(page, 'light');
  await page.goto('/');
  await openDemoPackage(page);
  await selectQuestion(page, 'Как называется главная площадь', 300);
  await page.locator('[data-kind="theme"]').filter({ hasText: 'Чешская кухня' }).click({
    button: 'right',
  });
  await expect(page.getByRole('menu')).toBeVisible();
  await capture(page, 'D02', '02-tree-menu-light.png');
});

test('question context menu with the editor, light theme', async ({ page }) => {
  await prepare(page, 'light');
  await page.goto('/');
  await openDemoPackage(page);
  await selectQuestion(page, 'Какой пражский замок', 500);
  await page.locator('[data-kind="question"]').filter({ hasText: 'Какой пражский замок' }).click({
    button: 'right',
  });
  await expect(page.getByRole('menuitem', { name: 'Дублировать' })).toBeVisible();
  await capture(page, 'D02', '02-tree-menu-question-light.png');
});

test('tree search with highlight, light theme', async ({ page }) => {
  await prepare(page, 'light');
  await page.goto('/');
  await openDemoPackage(page);
  await selectQuestion(page, 'На какой реке стоит Прага?', 200);
  await page.getByTestId('tree-search-open').click();
  await page.getByRole('searchbox', { name: 'Поиск по дереву' }).fill('Прага');
  await expect(page.locator('mark').first()).toBeVisible();
  await expect(page.getByTestId('tree-panel')).toContainText('Совпадений:');
  await capture(page, 'D02', '03-tree-search-light.png');
});
