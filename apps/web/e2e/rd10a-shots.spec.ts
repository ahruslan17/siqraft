import { expect, test, type Page } from '@playwright/test';

import { artifactDir, writeShot } from './test-utils/artifacts.js';
import { startFakeAgentServer, type FakeAgentServer } from './test-utils/fake-agent-server.js';

/**
 * RD10a acceptance shots: the redesigned chat header with the model label and
 * quiet action icons, plus the session history menu on the shared Menu.
 */
const SCENARIO = [
  'say Сейчас посмотрю пакет и добавлю вопрос.',
  `plan ${JSON.stringify([
    { content: 'Прочитать структуру пакета', priority: 'high', status: 'completed' },
    { content: 'Добавить вопрос про Прагу', priority: 'medium', status: 'in_progress' },
    { content: 'Проверить результат', priority: 'low', status: 'pending' },
  ])}`,
  `tool question_add ${JSON.stringify({
    theme: 'r1.t1',
    price: 600,
    text: 'Какой пражский мост украшают тридцать статуй?',
    answers: ['Карлов мост'],
  })}`,
  'say Добавил вопрос и проверил пакет.',
  'end end_turn',
];

const SESSION_PROMPTS = [
  'Сделай вопрос про Прагу',
  'Добавь вопрос про Карлов мост',
  'Проверь вопросы темы Прага',
];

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
  await writeShot(page, artifactDir('RD10a'), name);
}

async function runTurn(page: Page, prompt: string): Promise<void> {
  await expect(page.getByTestId('chat-model')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Новый чат' })).toBeEnabled();
  await page.getByRole('button', { name: 'Новый чат' }).click();
  // `newChat` stops the live session before it clears the feed.
  await expect(page.getByText('Добавил вопрос и проверил пакет.')).toHaveCount(0);

  const composer = page.getByLabel('Задание агенту. @ — упомянуть узел');
  await expect(composer).toBeEnabled();
  await composer.fill(prompt);
  await composer.press('Enter');

  await expect(page.getByText('Добавил вопрос и проверил пакет.')).toBeVisible();
  await expect(page.getByText('Агент думает…')).toHaveCount(0);
}

test.beforeEach(async () => {
  server = await startFakeAgentServer(SCENARIO, 'rd10a');
});

test.afterEach(async () => {
  await server.stop();
});

test('RD10a finished chat turn and history menu, light', async ({ page }) => {
  await prepare(page, 'light');
  await page.goto(server.baseUrl);
  await expect(page.getByTestId('editor-pane')).toBeVisible();
  await page.getByTestId('tree-question-r1.t1.q3').click();

  for (const prompt of SESSION_PROMPTS) {
    await runTurn(page, prompt);
  }
  await page.evaluate(() => document.fonts.ready);
  await screenshot(page, 'chat-finished-light.png');

  await page.getByTestId('chat-history').click();
  const menu = page.getByRole('menu', { name: 'История' });
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('menuitem')).toHaveCount(SESSION_PROMPTS.length);
  for (const prompt of SESSION_PROMPTS) {
    await expect(menu.getByRole('menuitem').filter({ hasText: prompt })).toHaveCount(1);
  }
  await page.evaluate(() => document.fonts.ready);
  await screenshot(page, 'history-menu-light.png');
});

test('RD10a finished chat turn, dark', async ({ page }) => {
  await prepare(page, 'dark');
  await page.goto(server.baseUrl);
  await expect(page.getByTestId('editor-pane')).toBeVisible();
  await page.getByTestId('tree-question-r1.t1.q3').click();

  await runTurn(page, SESSION_PROMPTS[0] ?? 'Сделай вопрос про Прагу');
  await page.evaluate(() => document.fonts.ready);
  await screenshot(page, 'chat-finished-dark.png');
});
