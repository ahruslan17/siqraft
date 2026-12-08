import { spawn, type ChildProcess } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, test, type Page } from '@playwright/test';

import { demoPackageBytes } from './demo-package.js';

/**
 * A08 review screenshot: the quick tasks, the filled composer and an
 * `@`-mention with the selected-node chip. The server runs the scriptable fake
 * ACP agent so the chat panel is real.
 */
const ARTIFACTS_DIR = `${process.env['HOME'] ?? '.'}/personal/siqraft/Artifacts/A08`;
const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const CLI = fileURLToPath(new URL('../../../packages/cli/dist/main.js', import.meta.url));
const FAKE_AGENT = fileURLToPath(
  new URL('../../../packages/server/test-agent/fake-acp-agent.ts', import.meta.url),
);

let server: ChildProcess | null = null;
let dataDir = '';
let baseUrl = '';

async function startServer(): Promise<string> {
  dataDir = await mkdtemp(join(tmpdir(), 'siqraft-a08-'));
  const packageFile = join(dataDir, 'prague.siq');
  await writeFile(packageFile, demoPackageBytes());
  const scenarioFile = join(dataDir, 'scenario.json');
  await writeFile(scenarioFile, `${JSON.stringify(['say Ready', 'end end_turn'])}\n`, 'utf8');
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

async function openChat(page: Page): Promise<void> {
  await prepare(page);
  await page.goto(baseUrl);
  await expect(page.getByTestId('editor-pane')).toBeVisible();
  await page.getByTestId('tree-question-r1.t1.q3').click();

  const agent = page.getByLabel('Агент', { exact: true });
  await expect(agent.locator('option', { hasText: 'Fake ACP' })).toHaveCount(1);
  await agent.selectOption({ label: 'Fake ACP' });
  await page.getByRole('button', { name: 'Новый чат' }).click();

  const composer = page.getByLabel('Задание агенту. @ — упомянуть узел');
  await expect(composer).toBeEnabled();
}

test.beforeEach(async () => {
  baseUrl = await startServer();
});

test.afterEach(async () => {
  await stopServer();
});

test('chat context and quick tasks, light theme', async ({ page }) => {
  await mkdir(ARTIFACTS_DIR, { recursive: true });
  await openChat(page);

  await page.getByRole('button', { name: 'Сгенерировать тему' }).click();
  const composer = page.getByLabel('Задание агенту. @ — упомянуть узел');
  await expect(composer).toHaveValue(/«.*» \(r1\.t1\.q3\)/u);
  await composer.press('End');
  await composer.pressSequentially(' @');
  await expect(page.getByTestId('chat-mention-menu')).toBeVisible();
  // Keyboard and mouse share one active row state.
  await expect(page.locator('[class*="mentionOptionActive"]')).toHaveCount(1);
  await page.evaluate(() => document.fonts.ready);

  await page.screenshot({
    path: `${ARTIFACTS_DIR}/chat-context-mention-menu-light.png`,
    animations: 'disabled',
  });

  await page.getByTestId('chat-mention-menu').getByRole('option').nth(2).click();
  await expect(page.getByTestId('chat-mention-chip')).toContainText('Раунд 1 / Прага');
  await page.evaluate(() => document.fonts.ready);

  await page.screenshot({
    path: `${ARTIFACTS_DIR}/chat-context-chip-light.png`,
    animations: 'disabled',
  });
});
