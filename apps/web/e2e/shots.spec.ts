import { expect, test, type Page } from '@playwright/test';

/**
 * D01 review screenshots: the empty state and the main screen with a test
 * package, each in the light and dark theme. The mockup D00 is 1440×900, so the
 * viewport and the file names follow it.
 *
 * Paths are built from `import.meta.url` and `HOME` so this file stays free of
 * `node:*` imports: dependency-cruiser treats everything under `apps/web/` as
 * browser code (INV-M6).
 */
const ARTIFACTS_DIR = `${process.env['HOME'] ?? '.'}/personal/siqraft/Artifacts/D01`;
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
  await expect(page.getByTestId('editor-pane')).toBeVisible();
  await expect(page.getByTestId('tree-panel')).toContainText('1-й');
  await page.evaluate(() => document.fonts.ready);
}

async function screenshot(page: Page, name: string): Promise<void> {
  await page.screenshot({
    path: `${ARTIFACTS_DIR}/${name}`,
    animations: 'disabled',
  });
}

test('empty state, light theme', async ({ page }) => {
  await prepare(page, 'light');
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Пакет не открыт' })).toBeVisible();
  await screenshot(page, '09-empty-light.png');
});

test('empty state, dark theme', async ({ page }) => {
  await prepare(page, 'dark');
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Пакет не открыт' })).toBeVisible();
  await screenshot(page, '09-empty-dark.png');
});

test('main screen with a test package, light theme', async ({ page }) => {
  await prepare(page, 'light');
  await page.goto('/');
  await openTestPackage(page);
  await screenshot(page, '01-main-light.png');
});

test('main screen with a test package, dark theme', async ({ page }) => {
  await prepare(page, 'dark');
  await page.goto('/');
  await openTestPackage(page);
  await screenshot(page, '01-main-dark.png');
});
