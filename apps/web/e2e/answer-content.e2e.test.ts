import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, test, type Page, type TestInfo } from '@playwright/test';

import {
  ANSWER_AUDIO,
  ANSWER_IMAGE,
  EMPTY_QUESTION_TEXT,
  answerImageBytes,
  answerMediaPackageBytes,
} from './answer-content-fixture.js';
import { artifactDir, capture, ensureDir, shotsEnabled } from './test-utils/artifacts.js';
import { clickHeaderMenuItem } from './test-utils/header.js';

/**
 * X18: the «Содержимое ответа» block. The fixture carries text, an image and a
 * sound in the question's `answer` parameter; the second question has none, so
 * the compact «Добавить медиа к ответу» row can be reviewed too. One flow adds
 * an image, saves the package through the browser download and reopens it; the
 * C# oracle must accept the saved file and its dump must keep the answer media.
 */

const ARTIFACTS_DIR = artifactDir('X18');
const CLI = fileURLToPath(new URL('../../../packages/cli/dist/main.js', import.meta.url));
const ORACLE_DLL = fileURLToPath(
  new URL('../../../tools/oracle/bin/Release/net10.0/oracle.dll', import.meta.url),
);

interface Dump {
  readonly package: {
    readonly rounds: readonly {
      readonly themes: readonly {
        readonly questions: readonly {
          readonly params?: readonly {
            readonly name: string;
            readonly items?: readonly unknown[];
          }[];
        }[];
      }[];
    }[];
  };
}

function findDotnet(): string | undefined {
  const bundled = join(homedir(), '.dotnet', 'dotnet');
  const candidate = existsSync(bundled) ? bundled : 'dotnet';
  const probe = spawnSync(candidate, ['--version'], { encoding: 'utf8' });
  return probe.status === 0 ? candidate : undefined;
}

const DOTNET = findDotnet();

async function prepare(page: Page, theme: 'light' | 'dark'): Promise<void> {
  await page.addInitScript((mode: string) => {
    window.localStorage.setItem('siqraft.theme', mode);
    window.localStorage.setItem('siqraft.lang', 'ru');
  }, theme);
}

async function openFixture(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByTestId('open-file').setInputFiles({
    name: 'answer-content.siq',
    mimeType: 'application/x-siq',
    buffer: Buffer.from(answerMediaPackageBytes()),
  });
  await expect(page.getByTestId('question-editor')).toBeVisible();
  await expect(page.getByTestId('answer-content-dropzone')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

function oracle(
  dotnet: string,
  args: readonly string[],
): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync(dotnet, [ORACLE_DLL, ...args], {
    maxBuffer: 64 * 1024 * 1024,
    encoding: 'utf8',
  });
  return {
    status: result.status,
    stdout: typeof result.stdout === 'string' ? result.stdout : '',
    stderr: typeof result.stderr === 'string' ? result.stderr : '',
  };
}

async function shot(page: Page, name: string, testId = 'answer-content-dropzone'): Promise<void> {
  await page.getByTestId(testId).scrollIntoViewIfNeeded();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await capture(page, 'X18', name);
}

/**
 * Oracle reports always land in the Playwright output folder; the review
 * copies outside the repository are opt-in with `SIQRAFT_SHOTS=1` (X06).
 */
async function writeOracleReport(
  testInfo: TestInfo,
  name: string,
  contents: string,
): Promise<void> {
  await writeFile(testInfo.outputPath(name), contents);
  if (shotsEnabled()) {
    const dir = await ensureDir(ARTIFACTS_DIR);
    await writeFile(join(dir, name), contents);
  }
}

interface Server {
  readonly baseUrl: string;
  readonly packagePath: string;
  stop(): Promise<void>;
}

/**
 * Starts the real `siqraft serve` with a temporary profile. The in-process Web
 * backend refuses to save edited packages, so only this flow needs a server.
 */
async function startServer(): Promise<Server> {
  const dataDir = await mkdtemp(join(tmpdir(), 'siqraft-x18-'));
  const packagePath = join(dataDir, 'answer-content.siq');
  await writeFile(packagePath, answerMediaPackageBytes());

  const child: ChildProcess = spawn(process.execPath, [CLI, 'serve', packagePath, '--no-open'], {
    env: { ...process.env, XDG_DATA_HOME: dataDir },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr?.on('data', (chunk: Buffer) => {
    stderr += chunk.toString('utf8');
  });

  const baseUrl = await new Promise<string>((resolve, reject) => {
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

  return {
    baseUrl,
    packagePath,
    stop: async () => {
      if (child.exitCode === null && child.signalCode === null) {
        child.kill('SIGTERM');
        await new Promise<void>((resolve) => {
          child.once('exit', () => resolve());
        });
      }
      await rm(dataDir, { recursive: true, force: true });
    },
  };
}

test('answer media, light theme', async ({ page }) => {
  await prepare(page, 'light');
  await openFixture(page);

  await expect(page.getByTestId('answer-content-text-0')).toHaveValue('Пражский Град');
  await expect(page.locator('img[data-testid^="answer-content-media-"]')).toBeVisible();
  await expect(page.locator('audio[data-testid^="answer-content-media-"]')).toBeVisible();

  await shot(page, '02-answer-media-light.png');
});

test('answer media, dark theme', async ({ page }) => {
  await prepare(page, 'dark');
  await openFixture(page);

  await expect(page.getByTestId('answer-content-text-0')).toHaveValue('Пражский Град');
  await expect(page.locator('img[data-testid^="answer-content-media-"]')).toBeVisible();
  await expect(page.locator('audio[data-testid^="answer-content-media-"]')).toBeVisible();

  await shot(page, '02-answer-media-dark.png');
});

test('empty answer content stays a compact row', async ({ page }) => {
  await prepare(page, 'light');
  await openFixture(page);

  await page.locator('[data-kind="question"]').filter({ hasText: EMPTY_QUESTION_TEXT }).click();
  await expect(page.getByTestId('answer-content-empty')).toContainText('Добавить медиа к ответу');
  await expect(page.getByTestId('answer-content-dropzone')).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready);

  await shot(page, '02-answer-media-empty.png', 'answer-content-empty');
});

test('added answer image survives save and reopen and passes the oracle', async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  const server = await startServer();
  try {
    await prepare(page, 'light');
    await page.goto(server.baseUrl);
    await expect(page.getByTestId('answer-content-dropzone')).toBeVisible();
    await page.evaluate(() => document.fonts.ready);

    await page.getByTestId('answer-media-file-image').setInputFiles({
      name: 'added-answer.png',
      mimeType: 'image/png',
      buffer: Buffer.from(answerImageBytes()),
    });
    await expect(page.locator('img[data-testid^="answer-content-media-"]')).toHaveCount(2);

    const before = statSync(server.packagePath).mtimeMs;
    await clickHeaderMenuItem(page, 'Сохранить');
    await expect
      .poll(() => statSync(server.packagePath).mtimeMs, { timeout: 15_000 })
      .toBeGreaterThan(before);

    // Reopen the saved file: the answer media must still be there.
    await page.getByTestId('open-file').setInputFiles(server.packagePath);
    await expect(page.getByTestId('answer-content-dropzone')).toBeVisible();
    await expect(page.getByTestId('answer-content-text-0')).toHaveValue('Пражский Град');
    await expect(page.locator('img[data-testid^="answer-content-media-"]')).toHaveCount(2);
    await expect(page.locator('audio[data-testid^="answer-content-media-"]')).toBeVisible();

    if (DOTNET === undefined) {
      test.skip(true, 'oracle check skipped: dotnet is not installed');
      return;
    }
    expect(existsSync(ORACLE_DLL), `oracle is not built: ${ORACLE_DLL} (run make oracle)`).toBe(
      true,
    );

    const checked = oracle(DOTNET, ['check', server.packagePath]);
    await writeOracleReport(testInfo, 'oracle-check.json', `${checked.stdout}${checked.stderr}\n`);
    expect(checked.status, `oracle check failed: ${checked.stderr}`).toBe(0);
    expect((JSON.parse(checked.stdout) as { ok: boolean }).ok).toBe(true);

    const dumped = oracle(DOTNET, ['dump', server.packagePath]);
    await writeOracleReport(testInfo, 'oracle-dump.json', dumped.stdout);
    expect(dumped.status, `oracle dump failed: ${dumped.stderr}`).toBe(0);
    const dump = JSON.parse(dumped.stdout) as Dump;
    const params = dump.package.rounds[0]?.themes[0]?.questions[0]?.params ?? [];
    const answer = params.find((param) => param.name === 'answer');
    expect(answer?.items?.length).toBe(4);
    expect(JSON.stringify(answer)).toContain(ANSWER_IMAGE);
    expect(JSON.stringify(answer)).toContain(ANSWER_AUDIO);
    expect(JSON.stringify(answer)).toContain('added-answer.png');
  } finally {
    await server.stop();
  }
});
