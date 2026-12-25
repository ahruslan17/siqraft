import { spawn, type ChildProcess } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, test, type Page } from '@playwright/test';

import { demoPackageBytes } from './demo-package.js';
import { capture } from './test-utils/artifacts.js';
import { clickHeaderItem } from './test-utils/header.js';
import { prepareFakeOpencode } from './test-utils/opencode-agent.js';

/**
 * X25: the model image checkbox, the pre-send block for a custom model and the
 * «может не понимать» warning for a hosted model. The spec also proves both
 * paths work through a live server; review shots are written only with
 * `SIQRAFT_SHOTS=1` (X06).
 */
const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const CLI = fileURLToPath(new URL('../../../packages/cli/dist/main.js', import.meta.url));
const FAKE_AGENT = fileURLToPath(
  new URL('../../../packages/server/test-agent/fake-acp-agent.ts', import.meta.url),
);

/** 1×1 PNG: valid magic bytes, small enough to pass without re-encoding. */
const PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const PNG = Buffer.from(PNG_BASE64, 'base64');

let server: ChildProcess | null = null;
let dataDir = '';
let baseUrl = '';

async function startServer(): Promise<string> {
  dataDir = await mkdtemp(join(tmpdir(), 'siqraft-x25-'));
  const packageFile = join(dataDir, 'prague.siq');
  await writeFile(packageFile, demoPackageBytes());
  const scenarioFile = join(dataDir, 'scenario.json');
  await writeFile(
    scenarioFile,
    `${JSON.stringify(['say Принял вложения.', 'end end_turn'], null, 2)}\n`,
    'utf8',
  );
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

  // One own-API model and one hosted model, so the spec can show both paths.
  const fakeOpencode = await prepareFakeOpencode(dataDir, FAKE_AGENT, scenarioFile, {
    FAKE_AGENT_MODELS: 'siqraft/fake-model,opencode-go/kimi-k3',
  });

  const child = spawn(process.execPath, [CLI, 'serve', packageFile, '--no-open'], {
    cwd: ROOT,
    env: {
      ...process.env,
      // `siqraft serve` reads custom profiles from `<XDG_DATA_HOME>/siqraft`.
      XDG_DATA_HOME: dataDir,
      SIQRAFT_OPENCODE_BIN: fakeOpencode.bin,
      SIQRAFT_OPENCODE_LOCK: fakeOpencode.lock,
      FAKE_AGENT_SCRIPT: scenarioFile,
      FAKE_AGENT_MODELS: 'siqraft/fake-model,opencode-go/kimi-k3',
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

function composer(page: Page) {
  return page.getByLabel('Задание агенту. @ — упомянуть узел');
}

async function openChat(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.localStorage.setItem('siqraft.theme', 'light');
    window.localStorage.setItem('siqraft.lang', 'ru');
  });
  await page.goto(baseUrl);
  await expect(page.getByTestId('editor-pane')).toBeVisible();
  await expect(page.getByTestId('chat-model')).toBeVisible();
  await page.getByRole('button', { name: 'Новый чат' }).click();
  await expect(composer(page)).toBeEnabled();
}

test.beforeEach(async () => {
  baseUrl = await startServer();
});

test.afterEach(async () => {
  await stopServer();
});

test('model image checkbox, pre-send block and hosted warning', async ({ page }) => {
  await openChat(page);

  await clickHeaderItem(page, 'settings-open');
  const checkbox = page.getByRole('checkbox', { name: 'Модель понимает картинки' });
  await expect(checkbox).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await capture(page, 'X25', '01-settings-unchecked.png');
  await checkbox.click();
  await expect(checkbox).toBeChecked();
  await page.evaluate(() => document.fonts.ready);
  await capture(page, 'X25', '02-settings-checked.png');
  await checkbox.click();
  await expect(checkbox).not.toBeChecked();
  await page.getByRole('button', { name: 'Закрыть' }).click();

  await page.getByTestId('chat-file-input').setInputFiles({
    name: 'photo.png',
    mimeType: 'image/png',
    buffer: PNG,
  });
  await expect(page.getByTestId('chat-attachment-preview')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Отправить' })).toBeDisabled();
  await composer(page).fill('Посмотри картинку');
  await composer(page).press('Enter');
  await expect(page.getByTestId('chat-attach-notice')).toContainText('не понимает картинки');
  await page.evaluate(() => document.fonts.ready);
  await capture(page, 'X25', '03-blocked-custom.png');

  await clickHeaderItem(page, 'settings-open');
  await page.getByRole('checkbox', { name: 'Модель понимает картинки' }).click();
  await expect(page.getByRole('checkbox', { name: 'Модель понимает картинки' })).toBeChecked();
  await page.getByRole('button', { name: 'Закрыть' }).click();

  await page.getByTestId('chat-model').click();
  await page.getByRole('option', { name: 'opencode-go/kimi-k3' }).click();
  await page.getByRole('button', { name: 'Отправить' }).click();
  await expect(page.getByTestId('chat-image-warning')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await capture(page, 'X25', '04-warning-hosted.png');
});
