import { spawn, type ChildProcess } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, test, type Page } from '@playwright/test';

import { demoPackageBytes } from './demo-package.js';
import { capture } from './test-utils/artifacts.js';
import { prepareFakeOpencode } from './test-utils/opencode-agent.js';

/**
 * X24: chat images through paste, drag-and-drop, the paperclip and the browser
 * compactor. The fake ACP agent echoes the prompt blocks, so the spec proves an
 * attachment really reached `agent.prompt` as an `image` block. Review shots
 * are only written with `SIQRAFT_SHOTS=1` (X06).
 */
const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const CLI = fileURLToPath(new URL('../../../packages/cli/dist/main.js', import.meta.url));
const FAKE_AGENT = fileURLToPath(
  new URL('../../../packages/server/test-agent/fake-acp-agent.ts', import.meta.url),
);

const SCENARIO = ['say Принял вложения. Все три картинки на месте.', 'end end_turn'];

/** The prompt blocks themselves, for the assertions that prove the payload. */
const ECHO_SCENARIO = ['echo', 'end end_turn'];

/** 1×1 PNG: small enough for the checks, still valid magic bytes. */
const PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const PNG = {
  name: 'photo.png',
  mimeType: 'image/png',
  buffer: Buffer.from(PNG_BASE64, 'base64'),
};

function pngFiles(count: number): Array<typeof PNG> {
  return Array.from({ length: count }, (_, index) => ({
    ...PNG,
    name: `photo-${String(index + 1)}.png`,
  }));
}

let server: ChildProcess | null = null;
let dataDir = '';
let baseUrl = '';

async function startServer(
  options: {
    readonly scenario?: readonly string[];
    readonly env?: Readonly<Record<string, string>>;
    readonly name?: string;
  } = {},
): Promise<string> {
  const { scenario = SCENARIO, env: extraEnv = {}, name = 'x24' } = options;
  dataDir = await mkdtemp(join(tmpdir(), `siqraft-${name}-`));
  const packageFile = join(dataDir, 'prague.siq');
  await writeFile(packageFile, demoPackageBytes());
  const scenarioFile = join(dataDir, 'scenario.json');
  await writeFile(scenarioFile, `${JSON.stringify(scenario, null, 2)}\n`, 'utf8');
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
          // X25: the owner marked the model as image-capable, so the test
          // exercises attachments instead of the pre-send warning.
          imageModels: ['fake-model'],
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

  const fakeOpencode = await prepareFakeOpencode(dataDir, FAKE_AGENT, scenarioFile, {
    // X22/X25: the selector must offer the custom model that the settings file
    // marks as image-capable; otherwise the chat cannot tell an image-capable
    // model from an unknown hosted one.
    FAKE_AGENT_MODELS: 'siqraft/fake-model',
    ...extraEnv,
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
      FAKE_AGENT_MODELS: 'siqraft/fake-model',
      SIQRAFT_PROVIDER_KEY: 'test-provider-key',
      ...extraEnv,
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

async function openChat(page: Page, theme: 'light' | 'dark' = 'light'): Promise<void> {
  await page.addInitScript((mode: string) => {
    window.localStorage.setItem('siqraft.theme', mode);
    window.localStorage.setItem('siqraft.lang', 'ru');
  }, theme);
  await page.goto(baseUrl);
  await expect(page.getByTestId('editor-pane')).toBeVisible();
  await expect(page.getByTestId('chat-model')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Новый чат' })).toBeEnabled();
  await page.getByRole('button', { name: 'Новый чат' }).click();
  await expect(composer(page)).toBeEnabled();
}

/** A DataTransfer with one file, usable for `paste` and `drop` dispatches. */
async function fileTransfer(page: Page, base64: string, name: string) {
  return page.evaluateHandle(
    ({ payload, fileName }) => {
      const bytes = Uint8Array.from(atob(payload), (char) => char.charCodeAt(0));
      const transfer = new DataTransfer();
      transfer.items.add(new File([bytes], fileName, { type: 'image/png' }));
      return transfer;
    },
    { payload: base64, fileName: name },
  );
}

/** Chromium does not expose `clipboardData` through `dispatchEvent`, so build it in-page. */
async function pastePng(page: Page, base64: string, name: string): Promise<void> {
  await composer(page).evaluate(
    (element, { payload, fileName }) => {
      const bytes = Uint8Array.from(atob(payload), (char) => char.charCodeAt(0));
      const transfer = new DataTransfer();
      transfer.items.add(new File([bytes], fileName, { type: 'image/png' }));
      element.dispatchEvent(
        new ClipboardEvent('paste', {
          clipboardData: transfer,
          bubbles: true,
          cancelable: true,
        }),
      );
    },
    { payload: base64, fileName: name },
  );
}

async function runAttachments(page: Page, theme: 'light' | 'dark'): Promise<void> {
  await openChat(page, theme);
  await page.getByTestId('chat-file-input').setInputFiles(pngFiles(3));
  await expect(page.getByTestId('chat-attachment-preview')).toHaveCount(3);
  await page.evaluate(() => document.fonts.ready);
  await capture(page, 'X24', `01-composer-${theme}.png`);

  await composer(page).fill('Сравни три картинки');
  await page.getByRole('button', { name: 'Отправить' }).click();

  await expect(page.getByTestId('chat-message-attachment')).toHaveCount(3);
  await expect(page.getByText('Принял вложения. Все три картинки на месте.')).toBeVisible();
  await expect(page.getByText('Агент думает…')).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready);

  await capture(page, 'X24', `02-history-${theme}.png`);
}

test.beforeEach(async () => {
  baseUrl = await startServer();
});

test.afterEach(async () => {
  await stopServer();
});

test('attachments reach the agent, light theme', async ({ page }) => {
  await runAttachments(page, 'light');
});

test('attachments reach the agent, dark theme', async ({ page }) => {
  await runAttachments(page, 'dark');
});

test('paste, drop, remove, limit and browser compression', async ({ page }) => {
  await stopServer();
  baseUrl = await startServer({ scenario: ECHO_SCENARIO, name: 'x24-echo' });
  await openChat(page);

  await pastePng(page, PNG_BASE64, 'pasted.png');
  await expect(page.getByTestId('chat-attachment-preview')).toHaveCount(1);
  const dropped = await fileTransfer(page, PNG_BASE64, 'dropped.png');
  await page.getByTestId('chat-composer').dispatchEvent('drop', { dataTransfer: dropped });
  await expect(page.getByTestId('chat-attachment-preview')).toHaveCount(2);

  await page.getByTestId('chat-attachment-remove-a1').click();
  await expect(page.getByTestId('chat-attachment-preview')).toHaveCount(1);

  // The limit is six: the batch fills the rest and reports the overflow.
  await page.getByTestId('chat-file-input').setInputFiles(pngFiles(6));
  await expect(page.getByTestId('chat-attachment-preview')).toHaveCount(6);
  await expect(page.getByTestId('chat-attach-notice')).toContainText('не больше 6');

  // A 2400 px PNG is re-encoded in the browser before it is sent.
  await page.getByTestId('chat-attachment-remove-a2').click();
  await page.getByTestId('chat-attachment-remove-a3').click();
  await page.getByTestId('chat-attachment-remove-a4').click();
  await page.getByTestId('chat-attachment-remove-a5').click();
  await page.getByTestId('chat-attachment-remove-a6').click();
  await page.getByTestId('chat-attachment-remove-a7').click();
  await expect(page.getByTestId('chat-attachment-preview')).toHaveCount(0);

  const wide = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 2400;
    canvas.height = 100;
    const context = canvas.getContext('2d');
    if (context === null) {
      throw new Error('No 2d context');
    }
    context.fillStyle = '#d33';
    context.fillRect(0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/png').split(',')[1] ?? '';
  });
  const wideTransfer = await fileTransfer(page, wide, 'wide.png');
  await page.getByTestId('chat-composer').dispatchEvent('drop', { dataTransfer: wideTransfer });
  await expect(page.getByTestId('chat-attachment-preview')).toHaveCount(1);

  await composer(page).fill('Сожми картинку');
  await page.getByRole('button', { name: 'Отправить' }).click();

  const messages = page.getByTestId('chat-messages');
  await expect(messages).toContainText('"mimeType":"image/webp"');
  await expect(page.getByTestId('chat-message-attachment')).toHaveCount(1);
});

test('image-only message is allowed', async ({ page }) => {
  await stopServer();
  baseUrl = await startServer({ scenario: ECHO_SCENARIO, name: 'x24-echo' });
  await openChat(page);
  await page.getByTestId('chat-file-input').setInputFiles([PNG]);
  await expect(page.getByTestId('chat-attachment-preview')).toHaveCount(1);
  await page.getByRole('button', { name: 'Отправить' }).click();

  const messages = page.getByTestId('chat-messages');
  await expect(messages).toContainText('"type":"image"');
  await expect(page.getByTestId('chat-message-attachment')).toHaveCount(1);
});

test('a refused turn keeps the attachment in the composer', async ({ page }) => {
  await stopServer();
  baseUrl = await startServer({
    env: { FAKE_AGENT_IMAGE: 'false' },
    name: 'x24-noimage',
  });
  await openChat(page);

  await page.getByTestId('chat-file-input').setInputFiles([PNG]);
  await expect(page.getByTestId('chat-attachment-preview')).toHaveCount(1);
  await composer(page).fill('Посмотри картинку');
  await page.getByRole('button', { name: 'Отправить' }).click();

  const alert = page.getByRole('alert');
  await expect(alert).toContainText('Этот агент не принимает картинки.');
  await expect(page.getByTestId('chat-attachment-preview')).toHaveCount(1);
  await expect(composer(page)).toHaveValue('Посмотри картинку');
});
