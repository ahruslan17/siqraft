import { expect, test, type Page } from '@playwright/test';

/**
 * D08 review screenshots: the package, round and theme editors against mockup
 * screen 03. Paths follow the D00/D01/D04 screenshot conventions.
 *
 * Paths are built from `import.meta.url` and `HOME` so this file stays free of
 * `node:*` imports (INV-M6).
 */
const ARTIFACTS_DIR = `${process.env['HOME'] ?? '.'}/personal/siqraft/Artifacts/D08`;
const FIXTURE = decodeURIComponent(
  new URL('../../../fixtures/si/test.siq', import.meta.url).pathname,
);

async function prepare(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.localStorage.setItem('siqraft.theme', 'light');
    window.localStorage.setItem('siqraft.lang', 'ru');
  });
}

async function openPackage(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByTestId('open-file').setInputFiles(FIXTURE);
  await expect(page.getByTestId('tree-panel')).toBeVisible();
  await page.getByRole('button', { name: 'Свернуть' }).click();
  await expect(page.getByRole('button', { name: 'Развернуть' })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

async function commit(page: Page, testId: string, value: string): Promise<void> {
  const field = page.getByTestId(testId);
  await field.fill(value);
  await field.press('Tab');
  await expect(field).toHaveValue(value);
}

async function screenshot(page: Page, name: string): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.screenshot({
    path: `${ARTIFACTS_DIR}/${name}`,
    animations: 'disabled',
  });
}

test('package, round and theme editors, light theme', async ({ page }) => {
  await prepare(page);
  await openPackage(page);

  await page.getByTestId('tree-package').click();
  await expect(page.getByTestId('package-editor')).toBeVisible();
  await commit(page, 'package-publisher', 'Siqraft Demo');
  await commit(page, 'package-language', 'ru');
  await commit(page, 'package-comment', 'Пакет для вечерней игры, 3 раунда.');
  await page.getByTestId('package-tag-input').fill('Чехия');
  await page.getByTestId('package-tag-input').press('Enter');
  await expect(page.getByTestId('package-tag-1')).toContainText('Чехия');
  await page.getByTestId('package-logo').selectOption({ index: 1 });
  await expect(page.getByTestId('package-logo')).not.toHaveValue('');
  await screenshot(page, '03-package-light.png');

  await page.getByTestId('tree-theme-r1.t1').click();
  await expect(page.getByTestId('theme-editor')).toBeVisible();
  await commit(page, 'theme-comment', 'Столица и её окрестности.');
  await screenshot(page, '03-theme-light.png');

  await page.getByTestId('tree-round-r1').click();
  await expect(page.getByTestId('round-editor')).toBeVisible();
  await commit(page, 'round-comment', 'Разминочный раунд о Праге.');
  await screenshot(page, '03-round-light.png');

  await page.getByTestId('round-type').selectOption('final');
  await expect(page.getByTestId('round-final-hint')).toBeVisible();
  await screenshot(page, '03-round-final-light.png');
});
