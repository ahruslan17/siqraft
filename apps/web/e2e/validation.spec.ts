import { expect, test, type Page } from '@playwright/test';

import { demoPackageBytes } from './demo-package.js';

/**
 * D07 review screenshots: the validation panel with errors and warnings and the
 * save confirmation dialog, against mockup screen 05. The demo package gets two
 * extra issues for the capture.
 *
 * Paths come from `HOME` to keep this file free of `node:*` imports
 * (dependency-cruiser treats apps/web as browser code).
 */
const ARTIFACTS_DIR = `${process.env['HOME'] ?? '.'}/personal/siqraft/Artifacts/D07`;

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
    buffer: Buffer.from(demoPackageBytes({ withIssues: true })),
  });
  await expect(page.getByTestId('tree-panel')).toContainText('Раунд 1');
  await page.getByRole('button', { name: 'Свернуть' }).click();
  await expect(page.getByRole('button', { name: 'Развернуть' })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

async function screenshot(page: Page, name: string): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.screenshot({
    path: `${ARTIFACTS_DIR}/${name}`,
    animations: 'disabled',
  });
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

  await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('В пакете есть ошибки');
  await screenshot(page, '05-save-error-light.png');
});
