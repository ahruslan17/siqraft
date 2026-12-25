import { expect, test, type Page } from '@playwright/test';

import { demoPackageBytes, demoPackageWithIssuesBytes } from './demo-package.js';
import { writeShot } from './test-utils/artifacts.js';
import { clickHeaderItem } from './test-utils/header.js';
import { startDemoServer, type DemoServer } from './test-utils/serve.js';

/**
 * P07 itch.io screenshots: five 1280×720 captures of the demo package that go
 * to `docs/itch/` and are referenced from `docs/itch-page.md`.
 *
 * Four shots run against the static Web build from the Playwright config. The
 * chat shot needs a real agent turn, so it starts `siqraft serve` with the fake
 * ACP agent (A01) — same setup as `chat.e2e.test.ts`.
 *
 * Paths are built from `import.meta.url` so this file stays free of `node:*`
 * imports (dependency-cruiser treats everything under `apps/web/` as browser
 * code, INV-M6).
 */
const OUT_DIR = decodeURIComponent(new URL('../../../docs/itch', import.meta.url).pathname);

/** Neutral demo name: public screenshots must not expose internal test names. */
const AGENT_NAME = 'Демо-агент';

const SCENARIO = [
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

test.use({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });

async function prepare(page: Page, theme: 'light' | 'dark'): Promise<void> {
  await page.addInitScript((mode: string) => {
    window.localStorage.setItem('siqraft.theme', mode);
    window.localStorage.setItem('siqraft.lang', 'ru');
  }, theme);
}

async function openPackage(page: Page, bytes: Uint8Array, name: string): Promise<void> {
  await page.getByTestId('open-file').setInputFiles({
    name,
    mimeType: 'application/x-siq',
    buffer: Buffer.from(bytes),
  });
  await expect(page.getByTestId('tree-panel')).toContainText('Раунд 1');
  await page.evaluate(() => document.fonts.ready);
}

async function selectQuestion(page: Page, text: string, price: number): Promise<void> {
  await page.locator('[data-kind="question"]').filter({ hasText: text }).click();
  await expect(page.getByTestId('question-editor')).toBeVisible();
  await expect(page.getByTestId('question-price')).toHaveValue(String(price));
}

async function screenshot(page: Page, name: string): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await writeShot(page, OUT_DIR, name);
}

test('package tree and a question with media in the editor', async ({ page }) => {
  await prepare(page, 'light');
  await page.goto('/');
  await openPackage(page, demoPackageBytes(), 'demo.siq');
  await page.getByRole('button', { name: 'Свернуть' }).click();
  await selectQuestion(page, 'Какой пражский замок', 500);
  await expect(page.locator('img[data-testid^="content-media-"]')).toBeVisible();
  await screenshot(page, '01-tree-question.png');
});

test('media list with unused and missing files', async ({ page }) => {
  await prepare(page, 'light');
  await page.goto('/');
  await openPackage(page, demoPackageBytes(), 'demo.siq');
  await page.getByRole('button', { name: 'Свернуть' }).click();
  await clickHeaderItem(page, 'show-media');
  await expect(page.getByTestId('media-panel')).toBeVisible();
  await expect(page.getByTestId('media-card-Images-prague.png')).toBeVisible();
  await expect(page.getByTestId('media-card-Images-zamek.png')).toContainText('Не используется');
  await expect(page.getByTestId('media-card-Images-orloj.jpg')).toContainText('Файл отсутствует');
  await page.evaluate(() => document.fonts.ready);
  await screenshot(page, '02-media.png');
});

test('validation panel with errors and warnings', async ({ page }) => {
  await prepare(page, 'light');
  await page.goto('/');
  await openPackage(page, demoPackageWithIssuesBytes(), 'demo-issues.siq');
  await page.getByRole('button', { name: 'Свернуть' }).click();
  await page.getByRole('button', { name: 'Проверить' }).click();
  const panel = page.getByTestId('validation-panel');
  await expect(panel).toBeVisible();
  await expect(panel).toContainText('Ошибки');
  await expect(panel).toContainText('Предупреждения');
  await expect(panel).toContainText('missing.jpg');
  await page.evaluate(() => document.fonts.ready);
  await screenshot(page, '03-validation.png');
});

test('package tree and question editor, dark theme', async ({ page }) => {
  await prepare(page, 'dark');
  await page.goto('/');
  await openPackage(page, demoPackageBytes(), 'demo.siq');
  await page.getByRole('button', { name: 'Свернуть' }).click();
  await selectQuestion(page, 'На какой реке стоит Прага?', 200);
  await screenshot(page, '05-dark-theme.png');
});

test.describe('chat with the agent', () => {
  let server: DemoServer;

  test.beforeAll(async () => {
    server = await startDemoServer(SCENARIO, AGENT_NAME);
  });

  test.afterAll(async () => {
    await server.stop();
  });

  test('agent turn in the chat panel', async ({ page }) => {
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
    await screenshot(page, '04-chat-agent.png');
  });
});
