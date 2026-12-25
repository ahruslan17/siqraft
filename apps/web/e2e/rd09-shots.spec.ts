import { expect, test, type Page } from '@playwright/test';

import { artifactDir, writeShot } from './test-utils/artifacts.js';
import { startFakeAgentServer, type FakeAgentServer } from './test-utils/fake-agent-server.js';

/**
 * RD09 acceptance shots: the redesigned chat feed with a user pill, plain agent
 * text, plan checklist, one-line tool row and the expanded tool details.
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
  await writeShot(page, artifactDir('RD09'), name);
}

async function runTurn(page: Page, theme: 'light' | 'dark'): Promise<void> {
  await prepare(page, theme);
  await page.goto(server.baseUrl);
  await expect(page.getByTestId('editor-pane')).toBeVisible();
  await page.getByTestId('tree-question-r1.t1.q3').click();

  await expect(page.getByTestId('chat-model')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Новый чат' })).toBeEnabled();
  await page.getByRole('button', { name: 'Новый чат' }).click();

  const composer = page.getByLabel('Задание агенту. @ — упомянуть узел');
  await expect(composer).toBeEnabled();
  await composer.fill('Сделай вопрос про Прагу');
  await composer.press('Enter');

  await expect(page.getByText('Сейчас посмотрю пакет и добавлю вопрос.')).toBeVisible();
  await expect(page.getByText('Прочитать структуру пакета')).toBeVisible();
  await expect(page.getByText('Добавить вопрос про Прагу')).toBeVisible();
  await expect(page.getByText('Проверить результат')).toBeVisible();
  await expect(page.getByText('question_add', { exact: true })).toBeVisible();
  await expect(page.getByText('Добавил вопрос и проверил пакет.')).toBeVisible();
  await expect(page.getByText('Агент думает…')).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready);

  await screenshot(page, `chat-finished-${theme}.png`);
}

test.beforeEach(async () => {
  server = await startFakeAgentServer(SCENARIO, 'rd09');
});

test.afterEach(async () => {
  await server.stop();
});

test('RD09 finished chat turn, light', async ({ page }) => {
  await runTurn(page, 'light');
});

test('RD09 finished chat turn, dark', async ({ page }) => {
  await runTurn(page, 'dark');
});

test('RD09 expanded tool call, light', async ({ page }) => {
  await runTurn(page, 'light');
  await page.getByRole('button', { name: /question_add/u }).click();
  await expect(page.getByTestId('chat-tool-details')).toBeVisible();
  await expect(page.getByTestId('chat-tool-details')).toContainText('Добавил вопрос');
  await page.evaluate(() => document.fonts.ready);
  await screenshot(page, 'tool-expanded-light.png');
});
