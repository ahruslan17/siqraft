import { spawn, type ChildProcess } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, test, type Page } from '@playwright/test';

import { demoPackageBytes } from './demo-package.js';

/**
 * A05 end-to-end: the real `siqraft serve` with a custom profile that launches
 * the scriptable fake ACP agent from A01. The agent adds one question through
 * the live MCP bridge, so the screenshot shows a real turn, not a mocked event
 * stream.
 */
const ARTIFACTS_DIR = `${process.env['HOME'] ?? '.'}/personal/siqraft/Artifacts/A05`;
const PERMISSION_ARTIFACTS_DIR = `${process.env['HOME'] ?? '.'}/personal/siqraft/Artifacts/A06`;
const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const CLI = fileURLToPath(new URL('../../../packages/cli/dist/main.js', import.meta.url));
const FAKE_AGENT = fileURLToPath(
  new URL('../../../packages/server/test-agent/fake-acp-agent.ts', import.meta.url),
);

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

const PERMISSION_SCENARIO = [
  'say Сейчас посмотрю пакет и добавлю вопрос.',
  `plan ${JSON.stringify([
    { content: 'Прочитать структуру пакета', priority: 'high', status: 'completed' },
    { content: 'Добавить вопрос про Прагу', priority: 'medium', status: 'in_progress' },
  ])}`,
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
  `tool op_question_add ${JSON.stringify({
    theme: { path: 'r1.t1' },
    price: 600,
    text: 'Какой пражский мост украшают тридцать статуй?',
    answers: ['Карлов мост'],
  })}`,
  'say Добавил вопрос про Прагу в тему и проверил пакет.',
  'end end_turn',
];

let server: ChildProcess | null = null;
let dataDir = '';
let baseUrl = '';

async function startServer(steps: readonly string[] = SCENARIO, name = 'a05'): Promise<string> {
  dataDir = await mkdtemp(join(tmpdir(), `siqraft-${name}-`));
  const packageFile = join(dataDir, 'prague.siq');
  await writeFile(packageFile, demoPackageBytes());
  const scenarioFile = join(dataDir, 'scenario.json');
  await writeFile(scenarioFile, `${JSON.stringify(steps, null, 2)}\n`, 'utf8');
  const agentsDir = join(dataDir, 'siqraft');
  await mkdir(agentsDir, { recursive: true });
  await writeFile(
    join(agentsDir, 'agents.json'),
    `${JSON.stringify(
      [
        {
          name: 'Fake ACP',
          command: process.execPath,
          args: ['--experimental-strip-types', FAKE_AGENT],
        },
      ],
      null,
      2,
    )}\n`,
    'utf8',
  );

  const child = spawn(process.execPath, [CLI, 'serve', packageFile, '--no-open'], {
    cwd: ROOT,
    env: {
      ...process.env,
      // `siqraft serve` reads custom profiles from `<XDG_DATA_HOME>/siqraft`.
      XDG_DATA_HOME: dataDir,
      FAKE_AGENT_SCRIPT: scenarioFile,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server = child;

  let stderr = '';
  child.stderr?.on('data', (chunk: Buffer) => {
    stderr += chunk.toString('utf8');
  });
  return new Promise<string>((resolve, reject) => {
    let stdout = '';
    child.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
      const match = /Siqraft is running at (\S+)/.exec(stdout);
      if (match?.[1] !== undefined) {
        resolve(match[1]);
      }
    });
    child.once('exit', (code) => {
      reject(new Error(`siqraft serve exited with ${String(code)}: ${stderr}`));
    });
  });
}

async function prepare(page: Page, theme: 'light' | 'dark'): Promise<void> {
  await page.addInitScript((mode: string) => {
    window.localStorage.setItem('siqraft.theme', mode);
    window.localStorage.setItem('siqraft.lang', 'ru');
  }, theme);
}

async function runTurn(page: Page, theme: 'light' | 'dark'): Promise<void> {
  await mkdir(ARTIFACTS_DIR, { recursive: true });
  await prepare(page, theme);
  await page.goto(baseUrl);
  await expect(page.getByTestId('editor-pane')).toBeVisible();
  await page.getByTestId('tree-question-r1.t1.q3').click();

  const agent = page.getByLabel('Агент', { exact: true });
  await expect(agent.locator('option', { hasText: 'Fake ACP' })).toHaveCount(1);
  await agent.selectOption({ label: 'Fake ACP' });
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

  await page.screenshot({
    path: `${ARTIFACTS_DIR}/07-chat-${theme}.png`,
    animations: 'disabled',
  });
}

async function runPermission(page: Page, theme: 'light' | 'dark'): Promise<void> {
  await mkdir(PERMISSION_ARTIFACTS_DIR, { recursive: true });
  await prepare(page, theme);
  await page.goto(baseUrl);
  await expect(page.getByTestId('editor-pane')).toBeVisible();

  const agent = page.getByLabel('Агент', { exact: true });
  await expect(agent.locator('option', { hasText: 'Fake ACP' })).toHaveCount(1);
  await agent.selectOption({ label: 'Fake ACP' });
  await page.getByRole('button', { name: 'Новый чат' }).click();

  const composer = page.getByLabel('Задание агенту. @ — упомянуть узел');
  await expect(composer).toBeEnabled();
  await composer.fill('Сделай вопрос про Прагу');
  await composer.press('Enter');

  const dialog = page.getByRole('dialog', { name: 'Агент просит разрешение' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('question.add');
  await expect(dialog).toContainText('"price":300');
  await expect(dialog).toContainText('Добавить вопрос в тему «Прага» — так вы просили в задании.');

  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({
    path: `${PERMISSION_ARTIFACTS_DIR}/08-permission-${theme}.png`,
    animations: 'disabled',
  });

  await page.getByRole('button', { name: 'Разрешить один раз' }).click();
  await expect(page.getByText('Добавил вопрос про Прагу в тему и проверил пакет.')).toBeVisible();
  await expect(page.getByText('question.add', { exact: true })).toBeVisible();
}

async function stopServer(): Promise<void> {
  if (server !== null) {
    server.kill('SIGTERM');
    await new Promise<void>((resolve) => {
      server?.once('exit', () => resolve());
    });
    server = null;
  }
  if (dataDir !== '') {
    await rm(dataDir, { recursive: true, force: true });
    dataDir = '';
  }
}

test.beforeEach(async () => {
  baseUrl = await startServer();
});

test.afterEach(async () => {
  await stopServer();
});

test('real agent turn, light theme', async ({ page }) => {
  await runTurn(page, 'light');
});

test('real agent turn, dark theme', async ({ page }) => {
  await runTurn(page, 'dark');
});

test('permission dialog, light theme', async ({ page }) => {
  await stopServer();
  baseUrl = await startServer(PERMISSION_SCENARIO, 'a06');
  await runPermission(page, 'light');
});
