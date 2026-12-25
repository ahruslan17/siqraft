import { expect, test, type Page } from '@playwright/test';

import { artifactDir, writeShot } from './test-utils/artifacts.js';
import { startFakeAgentServer, type FakeAgentServer } from './test-utils/fake-agent-server.js';

/**
 * RD10b acceptance shots: the quiet composer with quick actions in an empty
 * chat (light and dark), the slash menu over a selected-node pill, and the
 * no-model state.
 */
const SCENARIO = ['say Готово.', 'end end_turn'];

let server: FakeAgentServer;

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
  await writeShot(page, artifactDir('RD10b'), name);
}

async function openEmptyChat(page: Page, theme: 'light' | 'dark'): Promise<void> {
  await prepare(page, theme);
  await page.goto(server.baseUrl);
  await expect(page.getByTestId('editor-pane')).toBeVisible();
  await page.getByTestId('tree-question-r1.t1.q3').click();
  await expect(page.getByTestId('chat-model')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Новый чат' })).toBeEnabled();
  await page.getByRole('button', { name: 'Новый чат' }).click();
  await expect(page.getByText('Что сделать?')).toBeVisible();
  await expect(page.getByLabel('Спросите агента… @ — узел')).toBeEnabled();
}

test.beforeEach(async () => {
  server = await startFakeAgentServer(SCENARIO, 'rd10b');
});

test.afterEach(async ({ page }) => {
  await page.close();
  await server.stop();
});

test('RD10b empty chat with quick actions, light', async ({ page }) => {
  await openEmptyChat(page, 'light');
  await screenshot(page, 'empty-chat-light.png');
});

test('RD10b empty chat with quick actions, dark', async ({ page }) => {
  await openEmptyChat(page, 'dark');
  await screenshot(page, 'empty-chat-dark.png');
});

test('RD10b composer with node pill and slash menu, light', async ({ page }) => {
  await openEmptyChat(page, 'light');
  await expect(page.getByTestId('chat-selected-node')).toContainText('@Раунд 1 / Прага · 300');
  const composer = page.getByLabel('Спросите агента… @ — узел');
  await expect(composer).toBeEnabled();
  await composer.fill('/');
  const menu = page.getByTestId('chat-quick-menu');
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('menuitem')).toHaveCount(5);
  await page.evaluate(() => document.fonts.ready);
  await writeShot(page, artifactDir('RD10b'), 'composer-slash-menu-light.png');
});

test('RD10b no model state, light', async ({ page }) => {
  await server.stop();
  server = await startFakeAgentServer(SCENARIO, 'rd10b-nomodel', { model: false });
  await prepare(page, 'light');
  await page.goto(server.baseUrl);
  await expect(page.getByTestId('editor-pane')).toBeVisible();
  await expect(page.getByTestId('chat-connect-model')).toBeVisible();
  await expect(page.getByText('Агент не подключён')).toBeVisible();
  await screenshot(page, 'no-model-light.png');
});
