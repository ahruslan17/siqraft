import { expect, test, type Page } from '@playwright/test';

import { demoPackageBytes } from './demo-package.js';
import { artifactDir, writeShot } from './test-utils/artifacts.js';
import { selectInline } from './test-utils/inline-select.js';

/**
 * RD13b acceptance shots: the redesigned package properties on the
 * multi-round demo fixture with two tags (light and dark), and the logo menu.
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

async function openPackage(page: Page): Promise<void> {
  await page.getByTestId('tree-package').click();
  await expect(page.getByTestId('package-editor')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

async function addTag(page: Page, tag: string): Promise<void> {
  const input = page.getByTestId('package-tag-input');
  await input.fill(tag);
  await input.press('Enter');
}

async function screenshot(page: Page, name: string): Promise<void> {
  await page.mouse.move(0, 0);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.evaluate(() => document.fonts.ready);
  await writeShot(page, artifactDir('RD13b'), name);
}

for (const theme of ['light', 'dark'] as const) {
  test(`RD13b package properties with two tags, ${theme}`, async ({ page }) => {
    await prepare(page, theme);
    await openDemoPackage(page);
    await openPackage(page);
    await addTag(page, 'Чехия');
    await addTag(page, 'Прага');
    await expect(page.getByTestId('package-tag-0')).toContainText('Чехия');
    await expect(page.getByTestId('package-tag-1')).toContainText('Прага');
    await selectInline(page, 'package-logo', 'prague.png');
    await expect(page.getByTestId('package-logo-preview')).toBeVisible();
    await screenshot(page, `package-${theme}.png`);
    if (theme === 'light') {
      await writeShot(page, artifactDir('RDP2'), 'package-light.png');
    }
  });
}

test('RD13b logo picker menu open, light', async ({ page }) => {
  await prepare(page, 'light');
  await openDemoPackage(page);
  await openPackage(page);
  await page.getByTestId('package-logo').click();
  await expect(page.getByTestId('package-logo-menu')).toBeVisible();
  await expect(page.getByTestId('package-logo-option-prague.png')).toBeVisible();
  await screenshot(page, 'logo-menu-light.png');
});
