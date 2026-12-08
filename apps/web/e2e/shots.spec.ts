import { expect, test, type Page } from '@playwright/test';

import { artifactDir, writeShot } from './test-utils/artifacts.js';
import { startDemoServer, type DemoServer } from './test-utils/serve.js';

/**
 * D01 README/itch generators: the empty state and the main screen with a test
 * package, each in the light and dark theme. The mockup D00 is 1440×900, so the
 * viewport and the file names follow it. This file lives in the `screenshots`
 * project and always writes its shots (X06).
 */
const FIXTURE = decodeURIComponent(
  new URL('../../../fixtures/si/test.siq', import.meta.url).pathname,
);

/** The README shot is shared by both language READMEs, so it uses the RU UI. */
const DOCS_DIR = decodeURIComponent(new URL('../../../docs', import.meta.url).pathname);
const AGENT_NAME = 'Демо-агент';

const AGENT_SCENARIO = [
  'say Сейчас посмотрю пакет и добавлю вопрос.',
  `plan ${JSON.stringify([
    { content: 'Прочитать структуру пакета', priority: 'high', status: 'completed' },
    { content: 'Добавить вопрос про Прагу', priority: 'medium', status: 'in_progress' },
    { content: 'Проверить результат', priority: 'low', status: 'pending' },
  ])}`,
  `tool op_question_add ${JSON.stringify({
    theme: { path: 'r1.t1' },
    price: 600,
    text: 'Какой пражский мост украшают тридцать статуй?',
    answers: ['Карлов мост'],
  })}`,
  'say Добавил вопрос про Прагу в тему и проверил пакет.',
  'end end_turn',
];

async function prepare(page: Page, theme: 'light' | 'dark'): Promise<void> {
  await page.addInitScript((mode: string) => {
    window.localStorage.setItem('siqraft.theme', mode);
    window.localStorage.setItem('siqraft.lang', 'ru');
  }, theme);
}

async function openTestPackage(page: Page): Promise<void> {
  await page.getByTestId('open-file').setInputFiles(FIXTURE);
  await expect(page.getByTestId('editor-pane')).toBeVisible();
  await expect(page.getByTestId('tree-panel')).toContainText('1-й');
  await page.evaluate(() => document.fonts.ready);
}

async function screenshot(page: Page, name: string): Promise<void> {
  await writeShot(page, artifactDir('D01'), name);
}

async function publicShot(page: Page, name: string): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await writeShot(page, DOCS_DIR, name);
}

test('empty state, light theme', async ({ page }) => {
  await prepare(page, 'light');
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Пакет не открыт' })).toBeVisible();
  await screenshot(page, '09-empty-light.png');
});

test('empty state, dark theme', async ({ page }) => {
  await prepare(page, 'dark');
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Пакет не открыт' })).toBeVisible();
  await screenshot(page, '09-empty-dark.png');
});

test('main screen with a test package, light theme', async ({ page }) => {
  await prepare(page, 'light');
  await page.goto('/');
  await openTestPackage(page);
  await screenshot(page, '01-main-light.png');
});

test('main screen with a test package, dark theme', async ({ page }) => {
  await prepare(page, 'dark');
  await page.goto('/');
  await openTestPackage(page);
  await screenshot(page, '01-main-dark.png');
});

test.describe('README main screen with an agent turn', () => {
  let server: DemoServer;

  test.beforeAll(async () => {
    server = await startDemoServer(AGENT_SCENARIO, AGENT_NAME);
  });

  test.afterAll(async () => {
    await server.stop();
  });

  test('agent turn on the default 1440×900 surface', async ({ page }) => {
    await prepare(page, 'light');
    await page.goto(server.baseUrl);
    await expect(page.getByTestId('editor-pane')).toBeVisible();
    await page.getByTestId('tree-question-r1.t1.q3').click();

    const agent = page.getByLabel('Агент', { exact: true });
    await expect(agent.locator('option', { hasText: AGENT_NAME })).toHaveCount(1);
    await agent.selectOption({ label: AGENT_NAME });
    await page.getByRole('button', { name: 'Новый чат' }).click();

    const composer = page.getByLabel('Задание агенту. @ — упомянуть узел');
    await expect(composer).toBeEnabled();
    await composer.fill('Сделай вопрос про Прагу');
    await composer.press('Enter');

    await expect(page.getByText('План агента')).toBeVisible();
    await expect(page.getByText('question.add', { exact: true })).toBeVisible();
    await expect(page.getByText('Добавил вопрос про Прагу в тему и проверил пакет.')).toBeVisible();
    await expect(page.getByText('Агент думает…')).toHaveCount(0);
    await page.evaluate(() => document.fonts.ready);
    await publicShot(page, 'screenshot-main.png');
  });
});
