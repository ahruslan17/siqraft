import { expect, test, type Page } from '@playwright/test';

/**
 * D02 review screenshots: the package tree in both themes, the context menu and
 * a search with highlighted matches. The mockup D00 is 1440×900.
 *
 * Paths come from `import.meta.url` and `HOME` to keep this file free of
 * `node:*` imports (dependency-cruiser treats apps/web as browser code).
 */
const ARTIFACTS_DIR = `${process.env['HOME'] ?? '.'}/personal/siqraft/Artifacts/D02`;
const FIXTURE = decodeURIComponent(
  new URL('../../../fixtures/si/test.siq', import.meta.url).pathname,
);

async function prepare(page: Page, theme: 'light' | 'dark'): Promise<void> {
  await page.addInitScript((mode: string) => {
    window.localStorage.setItem('siqraft.theme', mode);
    window.localStorage.setItem('siqraft.lang', 'ru');
  }, theme);
}

async function openTestPackage(page: Page): Promise<void> {
  await page.getByTestId('open-file').setInputFiles(FIXTURE);
  await expect(page.getByTestId('tree-panel')).toContainText('1-й');
  await page.evaluate(() => document.fonts.ready);
}

async function screenshot(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: `${ARTIFACTS_DIR}/${name}`, animations: 'disabled' });
}

test('tree, light theme', async ({ page }) => {
  await prepare(page, 'light');
  await page.goto('/');
  await openTestPackage(page);
  await page.getByTestId('tree-item-theme').first().click();
  await screenshot(page, '01-tree-light.png');
});

test('tree, dark theme', async ({ page }) => {
  await prepare(page, 'dark');
  await page.goto('/');
  await openTestPackage(page);
  await page.getByTestId('tree-item-question').first().click();
  await screenshot(page, '01-tree-dark.png');
});

test('tree context menu, light theme', async ({ page }) => {
  await prepare(page, 'light');
  await page.goto('/');
  await openTestPackage(page);
  await page.getByTestId('tree-item-theme').first().click({ button: 'right' });
  await expect(page.getByRole('menu')).toBeVisible();
  await screenshot(page, '02-tree-menu-light.png');
});

test('tree search with highlight, light theme', async ({ page }) => {
  await prepare(page, 'light');
  await page.goto('/');
  await openTestPackage(page);
  await page.getByRole('searchbox', { name: 'Поиск по дереву' }).fill('1');
  await expect(page.locator('mark').first()).toBeVisible();
  await screenshot(page, '03-tree-search-light.png');
});
