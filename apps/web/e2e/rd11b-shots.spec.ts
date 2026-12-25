import { expect, test, type Page } from '@playwright/test';

import { artifactDir, writeShot } from './test-utils/artifacts.js';
import { startFakeAgentServer, type FakeAgentServer } from './test-utils/fake-agent-server.js';
import { clickHeaderItem } from './test-utils/header.js';

/**
 * RD11b acceptance shots: the settings dialog without keys in light and dark
 * themes, and connected OpenCode + custom model with the model picker open.
 */
const SCENARIO = ['end end_turn'];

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
  await writeShot(page, artifactDir('RD11b'), name);
}

test.afterEach(async () => {
  if (server !== null) {
    await server.stop();
    server = null;
  }
});

for (const theme of ['light', 'dark'] as const) {
  test(`RD11b settings without key, ${theme}`, async ({ page }) => {
    server = await startFakeAgentServer(SCENARIO, `rd11b-empty-${theme}`, { model: false });
    await prepare(page, theme);
    await page.goto(server.baseUrl);
    await expect(page.getByTestId('editor-pane')).toBeVisible();
    await clickHeaderItem(page, 'settings-open');
    const dialog = page.getByRole('dialog', { name: 'Подключение модели' });
    await expect(dialog).toBeVisible();
    await expect(page.getByTestId('settings-opencode')).toBeVisible();
    await screenshot(page, `settings-empty-${theme}.png`);
  });
}

test('RD11b settings connected with model select open, light', async ({ page }) => {
  server = await startFakeAgentServer(SCENARIO, 'rd11b-connected', {
    models: ['fake-model', 'qwen-big'],
    opencodeKey: 'oc_sk_fake',
  });
  await prepare(page, 'light');
  await page.goto(server.baseUrl);
  await expect(page.getByTestId('editor-pane')).toBeVisible();
  await clickHeaderItem(page, 'settings-open');
  const dialog = page.getByRole('dialog', { name: 'Подключение модели' });
  await expect(dialog).toBeVisible();
  const modelTrigger = page.getByRole('button', { name: 'Модель по умолчанию: Fake Model' });
  await expect(modelTrigger).toBeVisible();
  await modelTrigger.click();
  await expect(page.getByRole('menu', { name: 'Модель по умолчанию' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Qwen Big' })).toBeVisible();
  await screenshot(page, 'settings-connected-model-open-light.png');
});
