import { expect, test, type Page } from '@playwright/test';

import { demoPackageWithIssuesBytes } from './demo-package.js';
import { capture } from './test-utils/artifacts.js';
import { clickHeaderMenuItem } from './test-utils/header.js';

/**
 * D07: the validation panel with errors and warnings and the save confirmation
 * dialog, against mockup screen 05. The demo package gets two extra issues for
 * the capture. Review shots are only written with `SIQRAFT_SHOTS=1` (X06).
 */

async function prepare(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.localStorage.setItem('siqraft.theme', 'light');
    window.localStorage.setItem('siqraft.lang', 'ru');
  });
}

async function openPackageWithIssues(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByTestId('open-file').setInputFiles({
    name: 'demo-issues.siq',
    mimeType: 'application/x-siq',
    buffer: Buffer.from(demoPackageWithIssuesBytes()),
  });
  await expect(page.getByTestId('tree-panel')).toContainText('Раунд 1');
  await page.getByRole('button', { name: 'Свернуть' }).click();
  await expect(page.getByRole('button', { name: 'Развернуть' })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

async function screenshot(page: Page, name: string): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await capture(page, 'D07', name);
}

test('validation panel with errors and warnings', async ({ page }) => {
  await prepare(page);
  await openPackageWithIssues(page);

  await page.getByRole('button', { name: 'Проверить' }).click();
  const panel = page.getByTestId('validation-panel');
  await expect(panel).toBeVisible();
  await expect(panel).toContainText('Ошибки');
  await expect(panel).toContainText('Предупреждения');
  await expect(panel).toContainText('missing.jpg');
  await screenshot(page, '05-validation-light.png');
});

test('save with validation errors asks for confirmation', async ({ page }) => {
  await prepare(page);
  await openPackageWithIssues(page);

  await clickHeaderMenuItem(page, 'Сохранить');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('В пакете есть ошибки');
  await screenshot(page, '05-save-error-light.png');
});
