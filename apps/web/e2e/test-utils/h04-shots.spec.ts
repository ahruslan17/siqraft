import { spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createServer as createHttpServer, type Server } from 'node:http';
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, test, type Page } from '@playwright/test';

import { demoPackageBytes } from '../demo-package.js';
import { artifactDir, ensureDir } from './artifacts.js';
import { clickHeaderItem } from './header.js';

/**
 * H04 acceptance shots: model connection settings and the grouped model
 * picker. A local HTTP server fakes the OpenCode catalogues and the custom
 * OpenAI-compatible API; a tiny ACP agent advertises model groups, so no real
 * keys or OpenCode binary are involved.
 */
const ROOT = fileURLToPath(new URL('../../../..', import.meta.url));
const CLI = fileURLToPath(new URL('../../../../packages/cli/dist/main.js', import.meta.url));
const FAKE_AGENT = fileURLToPath(new URL('./models-acp-agent.ts', import.meta.url));

function json(res: import('node:http').ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

async function startModelServer(): Promise<{ url: string; close(): Promise<void> }> {
  const server: Server = createHttpServer((req, res) => {
    const path = req.url ?? '';
    if (path === '/go/v1/models') {
      json(res, 200, { data: [{ id: 'kimi-k3' }, { id: 'glm-5' }] });
      return;
    }
    if (path === '/console/v1/models') {
      json(res, 200, { data: [{ id: 'gpt-6' }] });
      return;
    }
    if (path === '/custom/v1/models') {
      json(res, 200, { data: [{ id: 'qwen-local' }, { id: 'qwen-big' }] });
      return;
    }
    json(res, 401, { error: 'rejected' });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('No HTTP port');
  }
  return {
    url: `http://127.0.0.1:${String(address.port)}`,
    close: () =>
      new Promise<void>((resolve, reject) =>
        server.close((error) => (error === undefined ? resolve() : reject(error))),
      ),
  };
}

let server: ChildProcess | null = null;
let dataDir = '';
let baseUrl = '';
let models: Awaited<ReturnType<typeof startModelServer>> | null = null;

async function startServer(): Promise<void> {
  models = await startModelServer();
  dataDir = await mkdtemp(join(tmpdir(), 'siqraft-h04-'));
  const packageFile = join(dataDir, 'prague.siq');
  await writeFile(packageFile, demoPackageBytes());

  const wrapper = join(dataDir, 'agent.sh');
  await writeFile(
    wrapper,
    `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} --experimental-strip-types ${JSON.stringify(FAKE_AGENT)} "$@"\n`,
    'utf8',
  );
  await chmod(wrapper, 0o755);
  const digest = createHash('sha256')
    .update(await readFile(wrapper))
    .digest('hex');
  const lock = join(dataDir, 'opencode.lock.json');
  await writeFile(
    lock,
    JSON.stringify({ platforms: { 'linux-x64': { binarySha256: digest } } }),
    'utf8',
  );

  const child = spawn(process.execPath, [CLI, 'serve', packageFile, '--no-open'], {
    cwd: ROOT,
    env: {
      ...process.env,
      XDG_DATA_HOME: dataDir,
      SIQRAFT_OPENCODE_BIN: wrapper,
      SIQRAFT_OPENCODE_LOCK: lock,
      SIQRAFT_OPENCODE_MODELS_URL: `${models.url}/console/v1/models`,
      SIQRAFT_OPENCODE_GO_MODELS_URL: `${models.url}/go/v1/models`,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server = child;
  let stderr = '';
  child.stderr?.on('data', (chunk: Buffer) => {
    stderr += chunk.toString('utf8');
  });
  baseUrl = await new Promise<string>((resolve, reject) => {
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
  await models?.close();
  models = null;
  if (dataDir !== '') {
    await rm(dataDir, { recursive: true, force: true });
  }
}

async function prepare(
  page: Page,
  theme: 'light' | 'dark',
  lang: 'ru' | 'en' = 'ru',
): Promise<void> {
  await page.addInitScript(
    ({ themeMode, language }: { themeMode: string; language: string }) => {
      window.localStorage.setItem('siqraft.theme', themeMode);
      window.localStorage.setItem('siqraft.lang', language);
    },
    { themeMode: theme, language: lang },
  );
}

async function shot(page: Page, name: string): Promise<void> {
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({
    path: join(await ensureDir(artifactDir('H04')), name),
    animations: 'disabled',
  });
}

test.beforeEach(async () => {
  await startServer();
});

test.afterEach(async () => {
  await stopServer();
});

test('H04 model connection shots', async ({ page }) => {
  test.setTimeout(180_000);
  await prepare(page, 'light');
  await page.goto(baseUrl);
  await expect(page.getByTestId('editor-pane')).toBeVisible();
  // 01: chat without a connected model.
  await expect(page.getByTestId('chat-connect-model')).toBeVisible();
  await shot(page, '01-chat-no-model.png');

  // 02: empty settings.
  await clickHeaderItem(page, 'settings-open');
  await expect(page.getByRole('dialog', { name: 'Подключение модели' })).toBeVisible();
  await expect(page.getByText('Подписка OpenCode')).toBeVisible();
  await shot(page, '02-settings-empty.png');

  // 03: OpenCode subscription plus a custom API.
  await page.getByLabel('Ключ OpenCode').fill('oc_sk_fake');
  await page.getByTestId('settings-opencode').getByRole('button', { name: 'Сохранить' }).click();
  await expect(page.getByText(/Подключено: OpenCode/u)).toBeVisible();
  await page.getByLabel('Base URL').fill(`${models?.url ?? ''}/custom/v1`);
  await page.getByRole('button', { name: 'Проверить и сохранить' }).click();
  await expect(page.getByLabel('Модель по умолчанию')).toBeVisible();
  // The chat header refreshes right after settings.set*.
  await expect(page.getByTestId('chat-model')).toContainText('Qwen Local');
  await shot(page, '03-settings-connected.png');

  // 04: a rejected custom key.
  await page.getByLabel('Base URL').fill(`${models?.url ?? ''}/reject/v1`);
  await page.getByLabel('Ключ API').fill('bad');
  await page.getByRole('button', { name: 'Проверить и сохранить' }).click();
  await expect(page.getByRole('alert').last()).toContainText('Сервис отклонил ключ');
  await expect(page.getByText('Подключено (прежние настройки)')).toBeVisible();
  await shot(page, '04-settings-error.png');

  await page.getByRole('button', { name: 'Закрыть' }).click();

  // 05: the grouped model picker in chat.
  await page.getByRole('button', { name: 'Новый чат' }).click();
  await expect(page.getByTestId('chat-model')).toContainText('Kimi K3');
  await page.getByTestId('chat-model').click();
  await expect(page.getByRole('listbox', { name: 'Модель' })).toBeVisible();
  await expect(page.getByRole('option', { name: 'Qwen Local' })).toBeVisible();
  await shot(page, '05-chat-model-groups.png');

  // 06: the same picker in the dark theme.
  await page.reload();
  await prepare(page, 'dark');
  await page.reload();
  await page.getByRole('button', { name: 'Новый чат' }).click();
  await expect(page.getByTestId('chat-model')).toContainText('Kimi K3');
  await page.getByTestId('chat-model').click();
  await expect(page.getByRole('listbox', { name: 'Модель' })).toBeVisible();
  await shot(page, '06-chat-model-dark.png');

  // 07: the settings screen in English.
  await prepare(page, 'light', 'en');
  await page.reload();
  await clickHeaderItem(page, 'settings-open');
  await expect(page.getByRole('dialog', { name: 'Model connection' })).toBeVisible();
  await expect(page.getByText('OpenCode subscription')).toBeVisible();
  await shot(page, '07-settings-en.png');
});
