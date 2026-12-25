import { expect, test, type Page } from '@playwright/test';

import { artifactDir, writeShot } from './test-utils/artifacts.js';

/**
 * RD04 acceptance shots: the frameless window with the 52px header on the
 * main and empty screens in both themes, plus the open «…» menu in light.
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

async function openTestPackage(page: Page): Promise<void> {
  await page.getByTestId('open-file').setInputFiles(FIXTURE);
  await expect(page.getByTestId('editor-pane')).toBeVisible();
  await expect(page.getByTestId('tree-panel')).toContainText('1-й');
  await page.evaluate(() => document.fonts.ready);
}

async function screenshot(page: Page, name: string): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await writeShot(page, artifactDir('RD04'), name);
}

test('RD04 empty screen, light and dark', async ({ page }) => {
  for (const theme of ['light', 'dark'] as const) {
    await prepare(page, theme);
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Пакет не открыт' })).toBeVisible();
    await screenshot(page, `empty-${theme}.png`);
  }
});

test('RD04 main screen, light and dark', async ({ page }) => {
  for (const theme of ['light', 'dark'] as const) {
    await prepare(page, theme);
    await page.goto('/');
    await openTestPackage(page);
    await screenshot(page, `main-${theme}.png`);
  }
});

test('RDP2 collapsed chat main screen, light and dark', async ({ page }) => {
  for (const theme of ['light', 'dark'] as const) {
    await prepare(page, theme);
    await page.goto('/');
    await openTestPackage(page);
    await page.getByRole('button', { name: 'Свернуть' }).click();
    await expect(page.getByTestId('chat-expand')).toBeVisible();
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.evaluate(() => document.fonts.ready);
    await writeShot(page, artifactDir('RDP2'), `main-collapsed-chat-${theme}.png`);
  }
});

test('RD04 header «…» menu open, light', async ({ page }) => {
  await prepare(page, 'light');
  await page.goto('/');
  await openTestPackage(page);
  await page.getByTestId('header-more').click();
  await expect(page.getByRole('menu')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await writeShot(page, artifactDir('RD04'), 'menu-light.png');
});
