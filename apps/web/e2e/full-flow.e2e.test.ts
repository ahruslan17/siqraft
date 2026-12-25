import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, test, type Page } from '@playwright/test';

import { artifactDir, capture, ensureDir, shotsEnabled } from './test-utils/artifacts.js';
import { clickHeaderItem, clickHeaderMenuItem } from './test-utils/header.js';
import { prepareFakeOpencode } from './test-utils/opencode-agent.js';

/**
 * A09: the whole chain «человек + агент → совместимый .siq» through the real
 * `siqraft serve`. All edits go through UI clicks; the fake ACP agent (A01)
 * adds a theme with two questions through the live MCP bridge, the turn is
 * reverted and replayed, one question is marked verified and the package is
 * saved. `tools/oracle check`/`play` then validate the saved file.
 *
 * The server starts with an empty data directory, so the package is created in
 * the UI, and the save dialog asks for the output path. The step that needs
 * .NET is skipped only when `dotnet` is not installed at all.
 */
const ARTIFACTS_DIR = artifactDir('A09');
const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const CLI = fileURLToPath(new URL('../../../packages/cli/dist/main.js', import.meta.url));
const FAKE_AGENT = fileURLToPath(
  new URL('../../../packages/server/test-agent/fake-acp-agent.ts', import.meta.url),
);
const ORACLE_DLL = fileURLToPath(
  new URL('../../../tools/oracle/bin/Release/net10.0/oracle.dll', import.meta.url),
);

const PACKAGE_NAME = 'Сквозной пакет';
const PACKAGE_AUTHOR = 'Тестовый автор';
const TASK = 'Добавь в пакет тему про Прагу с двумя вопросами';
const AGENT_THEME = 'Прага агента';

const SCENARIO = [
  `permission ${JSON.stringify({
    title: 'theme.add',
    rawInput: { round: 1, name: AGENT_THEME },
    content: [
      {
        type: 'content',
        content: {
          type: 'text',
          text: `Добавить тему «${AGENT_THEME}» в раунд 1 — так вы просили в задании.`,
        },
      },
    ],
  })}`,
  `tool theme_add ${JSON.stringify({ round: 'r1', name: AGENT_THEME })}`,
  `tool question_add ${JSON.stringify({
    theme: 'r1.t2',
    price: 200,
    text: 'Какой пражский мост украшают тридцать статуй?',
    answers: ['Карлов мост'],
  })}`,
  `tool question_add ${JSON.stringify({
    theme: 'r1.t2',
    price: 400,
    text: 'На какой реке стоит Прага?',
    answers: ['Влтава'],
  })}`,
  `say Добавил тему «${AGENT_THEME}» с двумя вопросами.`,
  'end end_turn',
];

/** Questions after the manual edit and one agent turn: 1 + 2. */
const EXPECTED_QUESTIONS = 3;

interface DumpQuestion {
  readonly price: number;
}

interface Dump {
  readonly package: {
    readonly name: string;
    readonly rounds: readonly {
      readonly themes: readonly { readonly questions: readonly DumpQuestion[] }[];
    }[];
  };
}

interface CheckReport {
  readonly ok: boolean;
  readonly errors?: readonly { readonly code: string; readonly path: string }[];
}

interface PlayReport {
  readonly ok: boolean;
  readonly results?: readonly {
    readonly rules?: string;
    readonly errors?: readonly string[];
    readonly unsupported?: readonly string[];
    readonly missingMedia?: readonly string[];
  }[];
}

/** `dotnet` on PATH or the user-local SDK, or `undefined` when neither runs. */
function findDotnet(): string | undefined {
  const bundled = join(homedir(), '.dotnet', 'dotnet');
  const candidate = existsSync(bundled) ? bundled : 'dotnet';
  const probe = spawnSync(candidate, ['--version'], { encoding: 'utf8' });
  return probe.status === 0 ? candidate : undefined;
}

const DOTNET = findDotnet();

let server: ChildProcess | null = null;
let dataDir = '';
let baseUrl = '';

async function startServer(): Promise<string> {
  dataDir = await mkdtemp(join(tmpdir(), 'siqraft-a09-'));
  const scenarioFile = join(dataDir, 'scenario.json');
  await writeFile(scenarioFile, `${JSON.stringify(SCENARIO, null, 2)}\n`, 'utf8');
  const agentsDir = join(dataDir, 'siqraft');
  await mkdir(agentsDir, { recursive: true });
  await mkdir(join(agentsDir, 'agent'), { recursive: true });
  await writeFile(
    join(agentsDir, 'agent', 'settings.json'),
    `${JSON.stringify(
      {
        custom: {
          baseURL: 'http://127.0.0.1:9/v1',
          models: ['fake-model'],
          selectedModel: 'fake-model',
        },
        websearch: { enabled: true },
      },
      null,
      2,
    )}\n`,
    'utf8',
  );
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

  // No package argument: `siqraft serve` starts with an empty document list so
  // the package is created through the UI, not seeded on disk.
  const fakeOpencode = await prepareFakeOpencode(dataDir, FAKE_AGENT, scenarioFile);

  const child = spawn(process.execPath, [CLI, 'serve', '--no-open'], {
    cwd: ROOT,
    env: {
      ...process.env,
      // `siqraft serve` reads custom profiles from `<XDG_DATA_HOME>/siqraft`.
      XDG_DATA_HOME: dataDir,
      SIQRAFT_OPENCODE_BIN: fakeOpencode.bin,
      SIQRAFT_OPENCODE_LOCK: fakeOpencode.lock,
      FAKE_AGENT_SCRIPT: scenarioFile,
      SIQRAFT_PROVIDER_KEY: 'test-provider-key',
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

async function prepare(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.localStorage.setItem('siqraft.theme', 'light');
    window.localStorage.setItem('siqraft.lang', 'ru');
  });
}

async function shot(page: Page, name: string): Promise<void> {
  await page.evaluate(() => document.fonts.ready);
  await capture(page, 'A09', name);
}

/** Commits a `CommitField` draft and waits for the new value to reach the model. */
async function commitField(page: Page, testId: string, value: string): Promise<void> {
  const field = page.getByTestId(testId);
  await field.fill(value);
  await field.press('Tab');
  await expect(field).toHaveValue(value);
}

async function addManualQuestion(page: Page): Promise<void> {
  await page.getByTestId('tree-panel').getByRole('button', { name: 'Раунд', exact: true }).click();
  await expect(page.getByTestId('tree-round-r1')).toBeVisible();

  await page.getByTestId('tree-panel').getByRole('button', { name: 'Тема', exact: true }).click();
  await expect(page.getByTestId('tree-theme-r1.t1')).toBeVisible();
  await commitField(page, 'theme-name', 'Прага');
  await expect(page.getByTestId('tree-theme-r1.t1')).toContainText('Прага');
  await page.getByTestId('tree-panel').getByRole('button', { name: 'Вопрос', exact: true }).click();

  await expect(page.getByTestId('question-editor')).toBeVisible();
  await expect(page.getByTestId('tree-question-r1.t1.q1')).toBeVisible();

  await commitField(page, 'question-price', '100');
  await page.getByTestId('add-content-text').click();
  await commitField(page, 'content-text-0', 'Столица Чехии?');
  await expect(page.getByTestId('tree-question-r1.t1.q1')).toContainText('Столица Чехии?');

  await page.getByTestId('add-right-answer').click();
  const answer = page.getByTestId('right-answer-0');
  await answer.fill('Прага');
  await answer.press('Enter');
  await expect(answer).toHaveValue('Прага');
}

async function openChat(page: Page): Promise<void> {
  await expect(page.getByTestId('chat-model')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Новый чат' })).toBeEnabled();
  await page.getByRole('button', { name: 'Новый чат' }).click();
  await expect(page.getByLabel('Задание агенту. @ — упомянуть узел')).toBeEnabled();
}

/** Types the task, mentions the manual theme through `@` and sends the turn. */
async function sendTask(page: Page): Promise<void> {
  const composer = page.getByLabel('Задание агенту. @ — упомянуть узел');
  await expect(composer).toBeEnabled();
  await composer.fill(TASK);
  await composer.press('End');
  await composer.pressSequentially(' @Прага');

  const menu = page.getByTestId('chat-mention-menu');
  await expect(menu).toBeVisible();
  await menu.getByRole('option').filter({ hasText: 'Раунд 1 / Прага' }).first().click();
  await expect(page.getByTestId('chat-mention-chip')).toContainText('Раунд 1 / Прага');

  await composer.press('Enter');
}

async function allowOnce(page: Page): Promise<void> {
  const dialog = page.getByRole('dialog', { name: 'Агент просит разрешение' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('theme.add');
  await expect(dialog).toContainText(`Добавить тему «${AGENT_THEME}» в раунд 1`);
  await page.getByRole('button', { name: 'Разрешить один раз' }).click();
  await expect(dialog).toHaveCount(0);
}

async function expectAgentTurn(page: Page): Promise<void> {
  await expect(page.getByText(`Добавил тему «${AGENT_THEME}» с двумя вопросами.`)).toBeVisible();
  await expect(page.getByText('Агент думает…')).toHaveCount(0);
  await expect(page.getByTestId('tree-theme-r1.t2')).toBeVisible();
  await expect(page.getByTestId('tree-question-r1.t2.q1')).toBeVisible();
  await expect(page.getByTestId('tree-question-r1.t2.q2')).toBeVisible();
  await expect(page.getByTestId('agent-badge-r1.t2')).toBeVisible();
  await expect(page.getByTestId('agent-badge-r1.t2.q1')).toBeVisible();
  await expect(page.getByTestId('agent-badge-r1.t2.q2')).toBeVisible();
}

function oracle(
  dotnet: string,
  args: readonly string[],
): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync(dotnet, [ORACLE_DLL, ...args], {
    maxBuffer: 512 * 1024 * 1024,
    encoding: 'utf8',
  });
  return {
    status: result.status,
    stdout: typeof result.stdout === 'string' ? result.stdout : '',
    stderr: typeof result.stderr === 'string' ? result.stderr : '',
  };
}

function countQuestions(dump: Dump): number {
  let total = 0;
  for (const round of dump.package.rounds) {
    for (const theme of round.themes) {
      total += theme.questions.length;
    }
  }
  return total;
}

test.beforeEach(async () => {
  if (shotsEnabled()) {
    await ensureDir(ARTIFACTS_DIR);
  }
  baseUrl = await startServer();
});

test.afterEach(async () => {
  await stopServer();
});

test('human and agent produce a compatible .siq through the UI', async ({ page }) => {
  test.setTimeout(180_000);
  await prepare(page);
  await page.goto(baseUrl);
  await expect(page.getByRole('button', { name: 'Новый пакет' })).toBeVisible();

  // 2. Create the package and fill its name and author by hand.
  await page.getByRole('button', { name: 'Новый пакет' }).click();
  await expect(page.getByTestId('package-editor')).toBeVisible();
  await commitField(page, 'package-name', PACKAGE_NAME);
  await expect(page.locator('header')).toContainText(`${PACKAGE_NAME}.siq`);
  await commitField(page, 'package-authors', PACKAGE_AUTHOR);
  await expect(page.getByTestId('package-authors')).toHaveValue(PACKAGE_AUTHOR);
  await shot(page, '01-package-metadata.png');

  await addManualQuestion(page);
  await shot(page, '02-manual-question.png');

  // 3. The agent asks for permission, then adds a theme with two questions.
  await page.getByTestId('tree-theme-r1.t1').click();
  await openChat(page);
  await sendTask(page);
  await allowOnce(page);
  await expectAgentTurn(page);
  await shot(page, '03-agent-turn.png');

  // 4. The tree carries the agent badge and history carries the task label.
  await clickHeaderItem(page, 'history-button');
  const history = page.getByTestId('history-panel');
  await expect(history).toBeVisible();
  await expect(
    history.getByTestId(/history-group-/u).filter({ hasText: `Ход агента «${TASK}»` }),
  ).toHaveCount(1);
  await shot(page, '04-history-agent-turn.png');
  await clickHeaderItem(page, 'history-button');
  await expect(history).toHaveCount(0);

  // 5. Revert the turn: agent nodes go away, the manual question stays.
  await page.getByRole('button', { name: 'Откатить ход' }).click();
  await expect(page.getByTestId('tree-theme-r1.t2')).toHaveCount(0);
  await expect(page.getByTestId('tree-question-r1.t2.q1')).toHaveCount(0);
  await expect(page.getByTestId('tree-question-r1.t1.q1')).toContainText('Столица Чехии?');
  await expect(page.getByTestId('agent-badge-r1.t1')).toHaveCount(0);
  await shot(page, '05-reverted-turn.png');

  // 6. Repeat the turn, verify one agent question, save the package.
  await sendTask(page);
  await allowOnce(page);
  await expectAgentTurn(page);
  await page.getByTestId('tree-question-r1.t2.q1').click();
  await expect(page.getByTestId('question-agent-badge')).toBeVisible();
  await page.getByTestId('agent-verify').click();
  await expect(page.getByTestId('question-agent-badge')).toHaveCount(0);
  // X19: "Verified" clears only the open question. The theme and the second
  // question keep their marks until "Mark all" is used.
  await expect(page.getByTestId('agent-badge-r1.t2.q1')).toHaveCount(0);
  await expect(page.getByTestId('agent-badge-r1.t2')).toHaveCount(1);
  await expect(page.getByTestId('agent-badge-r1.t2.q2')).toHaveCount(1);
  await page.getByTestId('agent-verify-all').click();
  await expect(page.getByTestId('agent-badge-r1.t2')).toHaveCount(0);
  await expect(page.getByTestId('agent-badge-r1.t2.q1')).toHaveCount(0);
  await expect(page.getByTestId('agent-badge-r1.t2.q2')).toHaveCount(0);
  await shot(page, '06-verified-question.png');

  const savedPath = join(dataDir, 'full-flow.siq');
  await clickHeaderMenuItem(page, 'Сохранить');
  const saveDialog = page.getByRole('dialog', { name: 'Куда сохранить пакет?' });
  await expect(saveDialog).toBeVisible();
  await saveDialog.locator('#save-path').fill(savedPath);
  await saveDialog.getByRole('button', { name: 'Сохранить' }).click();
  await expect(saveDialog).toHaveCount(0);
  await expect.poll(() => existsSync(savedPath), { timeout: 10_000 }).toBe(true);
  await shot(page, '07-saved.png');

  // 7. The C# oracle must accept the saved file; its dump must hold the
  // expected number of questions.
  if (DOTNET === undefined) {
    test.skip(true, 'oracle check/play skipped: dotnet is not installed');
    return;
  }
  expect(existsSync(ORACLE_DLL), `oracle is not built: ${ORACLE_DLL} (run make oracle)`).toBe(true);

  const checked = oracle(DOTNET, ['check', savedPath]);
  if (shotsEnabled()) {
    await writeFile(
      join(ARTIFACTS_DIR, 'oracle-check.json'),
      `${checked.stdout}${checked.stderr}\n`,
    );
  }
  expect(checked.status, `oracle check failed: ${checked.stderr}`).toBe(0);
  const check = JSON.parse(checked.stdout) as CheckReport;
  expect(check.ok).toBe(true);

  const played = oracle(DOTNET, ['play', savedPath]);
  if (shotsEnabled()) {
    await writeFile(join(ARTIFACTS_DIR, 'oracle-play.json'), `${played.stdout}${played.stderr}\n`);
  }
  expect(played.status, `oracle play failed: ${played.stderr}`).toBe(0);
  const play = JSON.parse(played.stdout) as PlayReport;
  expect(play.ok).toBe(true);

  const dumped = oracle(DOTNET, ['dump', savedPath]);
  if (shotsEnabled()) {
    await writeFile(join(ARTIFACTS_DIR, 'oracle-dump.json'), dumped.stdout);
  }
  expect(dumped.status, `oracle dump failed: ${dumped.stderr}`).toBe(0);
  const dump = JSON.parse(dumped.stdout) as Dump;
  expect(dump.package.name).toBe(PACKAGE_NAME);
  expect(countQuestions(dump)).toBe(EXPECTED_QUESTIONS);
});
