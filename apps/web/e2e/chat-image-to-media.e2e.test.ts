import { spawn, type ChildProcess } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';

import { expect, test, type Page } from '@playwright/test';

import { demoPackageBytes } from './demo-package.js';
import { capture } from './test-utils/artifacts.js';
import { clickHeaderItem } from './test-utils/header.js';
import { prepareFakeOpencode } from './test-utils/opencode-agent.js';

/**
 * X26: an image attached in the chat becomes package media. The fake agent
 * takes the absolute path from the server's attachment hint (it never sees a
 * path in the image block), adds the file with `media_add`, inserts the stored
 * name into a question and runs `validate`. The media list then shows the file
 * from the package, so its size proves the ≤ 1 MiB limit holds end to end.
 * Review shots are only written with `SIQRAFT_SHOTS=1` (X06).
 */
const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const CLI = fileURLToPath(new URL('../../../packages/cli/dist/main.js', import.meta.url));
const FAKE_AGENT = fileURLToPath(
  new URL('../../../packages/server/test-agent/fake-acp-agent.ts', import.meta.url),
);

const MEDIA_NAME = 'chat-photo.png';

/**
 * `$attachment` is the path from the attachment hint and `$created.name` is the
 * name `media_add` returned; both are filled in by the fake agent (A01/X26).
 */
const SCENARIO = [
  `tool media_add {"source":"\${attachment}","category":"Images","name":"${MEDIA_NAME}"}`,
  'tool question_set_content {"ref":"r1.t1.q1","items":' +
    '[{"type":"text","value":"Что на картинке?"},' +
    '{"type":"image","value":"${created.name}"}]}',
  'tool validate {}',
  'say Готово: картинка из чата добавлена в вопрос и пакет проверен.',
  'end end_turn',
];

/**
 * 560×560 RGB noise is ~919 KiB: under the 1 MiB attachment and package limit,
 * but its base64 frame (~1.2 MiB) is deliberately above the old 1 MiB bridge
 * limit, so this spec also guards the raised `MAX_BRIDGE_FRAME_BYTES`.
 */
function noisePng(): Buffer {
  const width = 560;
  const height = 560;
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 2; // truecolour
  const rows = Buffer.alloc((width * 3 + 1) * height);
  let seed = 0x9e3779b9;
  for (let y = 0; y < height; y += 1) {
    const offset = y * (width * 3 + 1);
    for (let x = 0; x < width * 3; x += 1) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      rows[offset + 1 + x] = seed >>> 24;
    }
  }
  const chunk = (type: string, data: Buffer): Buffer => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const checksum = Buffer.alloc(4);
    checksum.writeUInt32BE(crc32(body) >>> 0);
    return Buffer.concat([length, body, checksum]);
  };
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows, { level: 6 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

let server: ChildProcess | null = null;
let dataDir = '';
let baseUrl = '';

async function startServer(): Promise<string> {
  dataDir = await mkdtemp(join(tmpdir(), 'siqraft-x26-'));
  const packageFile = join(dataDir, 'prague.siq');
  await writeFile(packageFile, demoPackageBytes());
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
          // X25: the owner marked the model as image-capable, so no pre-send warning.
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
    FAKE_AGENT_MODELS: 'siqraft/fake-model',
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
  await expect(page.getByRole('button', { name: 'Новый чат' })).toBeEnabled();
  await page.getByRole('button', { name: 'Новый чат' }).click();
  await expect(composer(page)).toBeEnabled();
}

test.beforeEach(async () => {
  baseUrl = await startServer();
});

test.afterEach(async () => {
  await stopServer();
});

test('an attached image becomes package media and validates', async ({ page }) => {
  const png = noisePng();
  expect(png.length).toBeLessThan(1024 * 1024);

  await openChat(page);
  await page
    .getByTestId('chat-file-input')
    .setInputFiles([{ name: 'photo.png', mimeType: 'image/png', buffer: png }]);
  await expect(page.getByTestId('chat-attachment-preview')).toHaveCount(1);

  await composer(page).fill('Добавь картинку из вложения в первый вопрос раунда 1.');
  await page.getByRole('button', { name: 'Отправить' }).click();

  const messages = page.getByTestId('chat-messages');
  await expect(
    messages.getByText('Готово: картинка из чата добавлена в вопрос и пакет проверен.'),
  ).toBeVisible();
  // The question row proves `question_set_content` accepted the stored name: a
  // made-up media name would have failed with `media.notFound`.
  await expect(messages).toContainText('Изменил содержимое вопроса');
  await expect(messages).toContainText('0 ошибок');
  await expect(page.getByText('Агент думает…')).toHaveCount(0);

  await clickHeaderItem(page, 'show-media');
  const card = page.getByTestId(`media-card-Images-${MEDIA_NAME}`);
  await expect(card).toBeVisible();
  // The package file keeps the bytes `media_add` read from the attachment; the
  // usage label shows the question the agent put the name into.
  await expect(card).toContainText('КБ');
  await expect(card).not.toContainText('МБ');
  await expect(card).toContainText('Прага · 100');
  await page.evaluate(() => document.fonts.ready);
  await capture(page, 'X26', '01-chat-image-in-package.png');
});
