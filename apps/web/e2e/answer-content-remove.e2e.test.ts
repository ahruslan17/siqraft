import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { readPackage, type Package } from '@siqraft/core';

import {
  ANSWER_AUDIO,
  ANSWER_IMAGE,
  EMPTY_QUESTION_TEXT,
  answerImageBytes,
  answerMediaPackageBytes,
} from './answer-content-fixture.js';
import { artifactDir, capture, ensureDir, shotsEnabled } from './test-utils/artifacts.js';
import { clickHeaderItem, clickHeaderMenuItem } from './test-utils/header.js';

/**
 * X28: media in «Содержимое ответа» could not be removed. The spec drives the
 * real UI from the X18 fixture (text + image + audio on the first answer, none
 * on the second) and checks every removal against the autosaved `.siq`: the
 * element leaves the block and the saved parameter no longer carries it. The
 * whole package is then reopened through the browser and checked with the C#
 * oracle, so nothing deleted comes back.
 *
 * Review shots are opt-in with `SIQRAFT_SHOTS=1` (X06).
 */

const ARTIFACTS_DIR = artifactDir('X28');
const CLI = fileURLToPath(new URL('../../../packages/cli/dist/main.js', import.meta.url));
const ORACLE_DLL = fileURLToPath(
  new URL('../../../tools/oracle/bin/Release/net10.0/oracle.dll', import.meta.url),
);

// 0.4 s of a silent MP3, enough for `media.add` and the <audio> preview.
const AUDIO_BYTES = Buffer.from(
  'SUQzBAAAAAAAI1RTU0UAAAAPAAADTGF2ZjYyLjMuMTAwAAAAAAAAAAAAAAD/80DEAAAAA0gAAAAATEFNRTMuMTAwVVVVVVVVVVVVVUxBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVf/zQsQAABQAGAAAAANVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//NCxAAAFAAYAAAAANVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV',
  'base64',
);
// The video bytes only have to survive `media.add`; the preview may stay broken.
const VIDEO_BYTES = Buffer.from([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32]);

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

interface Server {
  readonly baseUrl: string;
  readonly packagePath: string;
  stop(): Promise<void>;
}

/** Real `siqraft serve` with an isolated profile; autosave rewrites the package. */
async function startServer(): Promise<Server> {
  const dataDir = await mkdtemp(join(tmpdir(), 'siqraft-x28-'));
  const packagePath = join(dataDir, 'answer-content.siq');
  await writeFile(packagePath, answerMediaPackageBytes());

  const child: ChildProcess = spawn(process.execPath, [CLI, 'serve', packagePath, '--no-open'], {
    env: { ...process.env, XDG_DATA_HOME: dataDir, XDG_CONFIG_HOME: join(dataDir, 'config') },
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


/** Block controls are quiet until hover/focus-within (RD07). */
async function clickBlockButton(page: Page, testId: string): Promise<void> {
  const button = page.getByTestId(testId);
  await button.hover();
  await button.click();
}

async function readAnswerKinds(packagePath: string, questionIndex: number): Promise<string | null> {
  try {
    const { package: pkg } = readPackage(new Uint8Array(await readFile(packagePath)));
    return answerKinds(pkg, questionIndex);
  } catch {
    return 'unreadable';
  }
}

function answerKinds(pkg: Package, questionIndex: number): string | null {
  const question = pkg.rounds[0]?.themes[0]?.questions[questionIndex];
  const param = question?.params.find((candidate) => candidate.name === 'answer');
  if (param === undefined) {
    return null;
  }
  if (param.kind !== 'content') {
    return `unexpected:${param.kind}`;
  }
  return param.items.map((item) => `${item.type}:${item.value}`).join('|');
}

async function expectAnswer(
  packagePath: string,
  expected: readonly string[] | null,
  questionIndex = 0,
): Promise<void> {
  await expect
    .poll(async () => readAnswerKinds(packagePath, questionIndex), { timeout: 20_000 })
    .toBe(expected === null ? null : expected.join('|'));
}

async function mediaTotal(packagePath: string): Promise<number> {
  try {
    const { package: pkg } = readPackage(new Uint8Array(await readFile(packagePath)));
    return Object.values(pkg.media).reduce((sum, entries) => sum + entries.length, 0);
  } catch {
    return -1;
  }
}

interface OracleDump {
  readonly package: {
    readonly rounds: readonly {
      readonly themes: readonly {
        readonly questions: readonly {
          readonly params?: readonly { readonly name: string }[];
        }[];
      }[];
    }[];
  };
  readonly media: Readonly<Record<string, readonly { readonly name: string }[]>>;
}

async function shot(page: Page, name: string, testId = 'answer-content-dropzone'): Promise<void> {
  await page.getByTestId(testId).scrollIntoViewIfNeeded();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await capture(page, 'X28', name);
}

async function writeReport(testInfo: TestInfo, name: string, contents: string): Promise<void> {
  await writeFile(testInfo.outputPath(name), contents);
  if (shotsEnabled()) {
    const dir = await ensureDir(ARTIFACTS_DIR);
    await writeFile(join(dir, name), contents);
  }
}

async function addMedia(
  page: Page,
  kind: 'image' | 'audio' | 'video',
  name: string,
): Promise<void> {
  const bytes =
    kind === 'image'
      ? Buffer.from(answerImageBytes())
      : kind === 'audio'
        ? AUDIO_BYTES
        : VIDEO_BYTES;
  await page.getByTestId(`answer-media-file-${kind}`).setInputFiles({
    name,
    mimeType: kind === 'image' ? 'image/png' : kind === 'audio' ? 'audio/mpeg' : 'video/mp4',
    buffer: bytes,
  });
}

const ADDED_EXT: Readonly<Record<'image' | 'audio' | 'video', string>> = {
  image: 'png',
  audio: 'mp3',
  video: 'mp4',
};

/** Every file the flow adds or empties; all become unused after the removals. */
const REMOVED_MEDIA: readonly (readonly [string, string])[] = [
  ['Images', ANSWER_IMAGE],
  ['Images', 'added-answer.png'],
  ['Audio', ANSWER_AUDIO],
  ['Audio', 'added-answer.mp3'],
  ['Video', 'added-answer.mp4'],
];

test('remove answer media of every kind (RU, light, autosave)', async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  const server = await startServer();
  try {
    await prepare(page, 'light');
    await page.goto(server.baseUrl);
    await expect(page.getByTestId('answer-content-dropzone')).toBeVisible();
    await page.evaluate(() => document.fonts.ready);

    // 1. The fixture answer: text + image + audio. Remove the image, then the
    // audio, then the text; after every click the saved file must agree.
    await expect(page.locator('img[data-testid^="answer-content-media-"]')).toHaveCount(1);
    await expect(page.locator('audio[data-testid^="answer-content-media-"]')).toHaveCount(1);
    await shot(page, '01-answer-before-light.png');

    await clickBlockButton(page, 'remove-answer-content-1');
    await expect(page.locator('img[data-testid^="answer-content-media-"]')).toHaveCount(0);
    await expectAnswer(server.packagePath, ['text:Пражский Град', `audio:${ANSWER_AUDIO}`]);

    await clickBlockButton(page, 'remove-answer-content-1');
    await expect(page.locator('audio[data-testid^="answer-content-media-"]')).toHaveCount(0);
    await expectAnswer(server.packagePath, ['text:Пражский Град']);

    await shot(page, '02-answer-after-media-light.png');

    await clickBlockButton(page, 'remove-answer-content-0');
    await expect(page.getByTestId('answer-content-empty')).toBeVisible();
    await expectAnswer(server.packagePath, null);
    await shot(page, '03-answer-empty-light.png', 'answer-content-empty');

    // A reload proves the operation did not just hide the element.
    await page.reload();
    await expect(page.getByTestId('answer-content-empty')).toBeVisible();
    await expectAnswer(server.packagePath, null);

    // 2. An empty answer: add an image, audio and video one by one, removing
    // each immediately.
    await page.locator('[data-kind="question"]').filter({ hasText: EMPTY_QUESTION_TEXT }).click();
    await expect(page.getByTestId('answer-content-empty')).toBeVisible();

    for (const kind of ['image', 'audio', 'video'] as const) {
      const name = `added-answer.${ADDED_EXT[kind]}`;
      await page.getByTestId('answer-content-empty').click();
      await addMedia(page, kind, name);
      await expect(page.locator('[data-testid^="answer-content-media-"]')).toHaveCount(1);
      await expectAnswer(server.packagePath, [`${kind}:${name}`], 1);
      await clickBlockButton(page, 'remove-answer-content-0');
      await expectAnswer(server.packagePath, null, 1);
      await expect(page.getByTestId('answer-content-empty')).toBeVisible();
    }

    // 3. The media files are unused after the answer no longer references
    // them, so the media panel lets them go; a still-referenced file would
    // refuse with `media.inUse`.
    await clickHeaderItem(page, 'show-media');
    await expect(page.getByTestId('media-panel')).toBeVisible();
    for (const [category, name] of REMOVED_MEDIA) {
      await page.getByTestId(`media-remove-${category}-${name}`).click();
      await expect(page.getByTestId(`media-card-${category}-${name}`)).toHaveCount(0);
    }
    await expect(page.locator('[data-testid^="media-card-"]')).toHaveCount(0);
    await expect.poll(async () => mediaTotal(server.packagePath), { timeout: 20_000 }).toBe(0);

    // 4. Save and reopen the saved file in the browser: nothing deleted comes
    // back, and the oracle accepts the package without the answer media.
    const before = statSync(server.packagePath).mtimeMs;
    await clickHeaderMenuItem(page, 'Сохранить');
    await expect
      .poll(() => statSync(server.packagePath).mtimeMs, { timeout: 15_000 })
      .toBeGreaterThanOrEqual(before);

    if (DOTNET === undefined) {
      test.skip(true, 'oracle check skipped: dotnet is not installed');
      return;
    }
    expect(existsSync(ORACLE_DLL), `oracle is not built: ${ORACLE_DLL} (run make oracle)`).toBe(
      true,
    );
    const checked = spawnSync(DOTNET, [ORACLE_DLL, 'check', server.packagePath], {
      maxBuffer: 64 * 1024 * 1024,
      encoding: 'utf8',
    });
    await writeReport(testInfo, 'oracle-check.json', `${checked.stdout}${checked.stderr}\n`);
    expect(checked.status, `oracle check failed: ${checked.stderr}`).toBe(0);
    expect((JSON.parse(checked.stdout) as { ok: boolean }).ok).toBe(true);

    const dumped = spawnSync(DOTNET, [ORACLE_DLL, 'dump', server.packagePath], {
      maxBuffer: 64 * 1024 * 1024,
      encoding: 'utf8',
    });
    await writeReport(testInfo, 'oracle-dump.json', dumped.stdout);
    expect(dumped.status, `oracle dump failed: ${dumped.stderr}`).toBe(0);
    const dump = JSON.parse(dumped.stdout) as OracleDump;
    const questions = dump.package.rounds[0]?.themes[0]?.questions ?? [];
    for (const question of questions) {
      expect(question.params?.some((param) => param.name === 'answer') ?? false).toBe(false);
    }
    expect(JSON.stringify(dump.package.rounds)).not.toContain(ANSWER_IMAGE);
    expect(JSON.stringify(dump.package.rounds)).not.toContain('added-answer');
    for (const files of Object.values(dump.media)) {
      expect(files).toEqual([]);
    }

    // Reopening the saved file in the browser keeps the answer block compact.
    await page.getByTestId('open-file').setInputFiles(server.packagePath);
    await expect(page.getByTestId('tree-panel')).toContainText('Раунд 1');
    await clickHeaderItem(page, 'show-media');
    await page.locator('[data-kind="question"]').first().click();
    await expect(page.getByTestId('question-editor')).toBeVisible();
    await expect(page.getByTestId('answer-content-empty')).toBeVisible();
    await expect(page.locator('[data-testid^="answer-content-media-"]')).toHaveCount(0);
  } finally {
    await server.stop();
  }
});

test('remove answer media (RU, dark theme)', async ({ page }) => {
  test.setTimeout(120_000);
  const server = await startServer();
  try {
    await prepare(page, 'dark');
    await page.goto(server.baseUrl);
    await expect(page.getByTestId('answer-content-dropzone')).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await shot(page, '04-answer-before-dark.png');

    await clickBlockButton(page, 'remove-answer-content-1');
    await expect(page.locator('img[data-testid^="answer-content-media-"]')).toHaveCount(0);
    await expectAnswer(server.packagePath, ['text:Пражский Град', `audio:${ANSWER_AUDIO}`]);
    await shot(page, '05-answer-after-dark.png');
  } finally {
    await server.stop();
  }
});
