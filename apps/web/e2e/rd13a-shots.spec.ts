import { expect, test, type Page } from '@playwright/test';

import { demoPackageBytes } from './demo-package.js';
import { artifactDir, writeShot } from './test-utils/artifacts.js';

/**
 * RD13a acceptance shots: the redesigned theme editor on the multi-round demo
 * fixture (light and dark) and the round editor with the round type menu open.
 */

async function prepare(page: Page, theme: 'light' | 'dark'): Promise<void> {
  await page.addInitScript((mode: string) => {
    window.localStorage.setItem('siqraft.theme', mode);
    window.localStorage.setItem('siqraft.lang', 'ru');
  }, theme);
}

async function openDemoPackage(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByTestId('open-file').setInputFiles({
    name: 'demo.siq',
    mimeType: 'application/x-siq',
    buffer: Buffer.from(demoPackageBytes()),
  });
  await expect(page.getByTestId('tree-panel')).toContainText('Раунд 1');
  await page.getByRole('button', { name: 'Свернуть' }).click();
  await expect(page.getByRole('button', { name: 'Развернуть' })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

async function screenshot(page: Page, name: string): Promise<void> {
  await page.mouse.move(0, 0);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.evaluate(() => document.fonts.ready);
  await writeShot(page, artifactDir('RD13a'), name);
}

for (const theme of ['light', 'dark'] as const) {
  test(`RD13a theme editor «Чешская кухня», ${theme}`, async ({ page }) => {
    await prepare(page, theme);
    await openDemoPackage(page);
    await page.getByTestId('tree-theme-r1.t2').click();
    const editor = page.getByTestId('theme-editor');
    await expect(editor).toBeVisible();
    await expect(page.getByTestId('theme-name')).toHaveValue('Чешская кухня');
    await expect(editor).toContainText('Вопросы · 5');
    await screenshot(page, `theme-${theme}.png`);
  });
}

test('RD13a round editor with the type menu open, light', async ({ page }) => {
  await prepare(page, 'light');
  await openDemoPackage(page);
  await page.getByTestId('tree-round-r1').click();
  const editor = page.getByTestId('round-editor');
  await expect(editor).toBeVisible();
  await expect(editor).toContainText('Темы · 3');
  await page.getByTestId('round-type').click();
  await expect(page.getByTestId('round-type-menu')).toBeVisible();
  await screenshot(page, 'round-type-menu-light.png');
});
