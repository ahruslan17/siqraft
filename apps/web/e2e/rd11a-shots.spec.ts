import { expect, test, type Page } from '@playwright/test';

import { demoPackageBytes, demoPackageWithIssuesBytes } from './demo-package.js';
import { artifactDir, writeShot } from './test-utils/artifacts.js';
import { startFakeAgentServer, type FakeAgentServer } from './test-utils/fake-agent-server.js';
import { clickHeaderItem, clickHeaderMenuItem } from './test-utils/header.js';

/**
 * RD11a acceptance shots: the shared dialog shell in the save flows (light and
 * dark), the agent permission dialog, About and the tree delete confirmation.
 */
const PERMISSION_SCENARIO = [
  `permission ${JSON.stringify({
    title: 'question.add',
    rawInput: { round: 1, theme: 'Прага', price: 300 },
    content: [
      {
        type: 'content',
        content: {
          type: 'text',
          text: 'Добавить вопрос в тему «Прага» — так вы просили в задании.',
        },
      },
    ],
  })}`,
  'end end_turn',
];

let server: FakeAgentServer | null = null;

async function prepare(page: Page, theme: 'light' | 'dark'): Promise<void> {
  await page.addInitScript((mode: string) => {
    window.localStorage.setItem('siqraft.theme', mode);
    window.localStorage.setItem('siqraft.lang', 'ru');
  }, theme);
}

async function screenshot(page: Page, name: string): Promise<void> {
  await page.mouse.move(0, 0);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.evaluate(() => document.fonts.ready);
  await writeShot(page, artifactDir('RD11a'), name);
}

async function openDemo(page: Page, bytes: Uint8Array): Promise<void> {
  await page.goto('/');
  await page.getByTestId('open-file').setInputFiles({
    name: 'demo.siq',
    mimeType: 'application/x-siq',
    buffer: Buffer.from(bytes),
  });
  await expect(page.getByTestId('tree-panel')).toContainText('Раунд 1');
  await page.evaluate(() => document.fonts.ready);
}

test.afterEach(async () => {
  if (server !== null) {
    await server.stop();
    server = null;
  }
});

for (const theme of ['light', 'dark'] as const) {
  test(`RD11a save path dialog, ${theme}`, async ({ page }) => {
    server = await startFakeAgentServer(['end end_turn'], 'rd11a-path', { package: false });
    await prepare(page, theme);
    await page.goto(server.baseUrl);
    await expect(page.getByRole('button', { name: 'Новый пакет' })).toBeVisible();
    await page.getByRole('button', { name: 'Новый пакет' }).click();
    await expect(page.getByTestId('package-editor')).toBeVisible();
    await clickHeaderMenuItem(page, 'Сохранить');
    const dialog = page.getByRole('dialog', { name: 'Куда сохранить пакет?' });
    await expect(dialog).toBeVisible();
    await screenshot(page, `save-path-${theme}.png`);
  });

  test(`RD11a save errors dialog, ${theme}`, async ({ page }) => {
    await prepare(page, theme);
    await openDemo(page, demoPackageWithIssuesBytes());
    await clickHeaderMenuItem(page, 'Сохранить');
    const dialog = page.getByRole('dialog', { name: 'В пакете есть ошибки' });
    await expect(dialog).toBeVisible();
    await screenshot(page, `save-errors-${theme}.png`);
  });
}

test('RD11a agent permission dialog, light', async ({ page }) => {
  server = await startFakeAgentServer(PERMISSION_SCENARIO, 'rd11a');
  await prepare(page, 'light');
  await page.goto(server.baseUrl);
  await expect(page.getByTestId('editor-pane')).toBeVisible();
  await expect(page.getByTestId('chat-model')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Новый чат' })).toBeEnabled();
  await page.getByRole('button', { name: 'Новый чат' }).click();
  const composer = page.getByLabel('Спросите агента… @ — узел');
  await expect(composer).toBeEnabled();
  await composer.fill('Сделай вопрос про Прагу');
  await composer.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Агент просит разрешение' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('question.add');
  await screenshot(page, 'permission-light.png');
});

test('RD11a about dialog, light', async ({ page }) => {
  await prepare(page, 'light');
  await openDemo(page, demoPackageBytes());
  await clickHeaderItem(page, 'about-open');
  const dialog = page.getByRole('dialog', { name: 'Siqraft' });
  await expect(dialog).toBeVisible();
  await screenshot(page, 'about-light.png');
});

test('RD11a tree delete dialog, light', async ({ page }) => {
  await prepare(page, 'light');
  await openDemo(page, demoPackageBytes());
  await page
    .locator('[data-kind="theme"]')
    .filter({ hasText: 'Чешская кухня' })
    .click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Удалить' }).click();
  const dialog = page.getByRole('dialog', { name: 'Удалить узел?' });
  await expect(dialog).toBeVisible();
  await screenshot(page, 'tree-delete-light.png');
});
