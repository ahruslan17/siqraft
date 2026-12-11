import { spawnSync } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test';
import { readPackage, writePackage } from '@siqraft/core';

import { artifactDir, capture, ensureDir, shotsEnabled } from './test-utils/artifacts.js';
import {
  LONG_ANSWER_TEXT,
  LONG_QUESTION,
  ROUND_TRIP_TEXT,
  SHORT_QUESTION,
  contentTextPackageBytes,
  roundTripPackageBytes,
} from './x27-content-text-fixture.js';

/**
 * X27: the content text of a question and of the answer is an auto-growing
 * multiline field. The spec checks the height against real layout, Enter vs
 * Ctrl+Enter, an external value (undo) and the oracle round-trip of `\n`.
 * Review shots are only written with `SIQRAFT_SHOTS=1` (X06).
 */

const ORACLE_DLL = fileURLToPath(
  new URL('../../../tools/oracle/bin/Release/net10.0/oracle.dll', import.meta.url),
);

interface FieldMetrics {
  readonly tag: string;
  readonly value: string;
  readonly scrollHeight: number;
  readonly clientHeight: number;
  readonly height: number;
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
    name: 'x27-content-text.siq',
    mimeType: 'application/x-siq',
    buffer: Buffer.from(contentTextPackageBytes()),
  });
  await expect(page.getByTestId('question-editor')).toBeVisible();
  await expect(page.getByTestId('content-text-0')).toHaveValue(LONG_QUESTION);
  await page.evaluate(() => document.fonts.ready);
}

async function selectShortQuestion(page: Page): Promise<void> {
  await page.locator('[data-kind="question"]').filter({ hasText: SHORT_QUESTION }).click();
  await expect(page.getByTestId('content-text-0')).toHaveValue(SHORT_QUESTION);
}

async function metrics(field: Locator): Promise<FieldMetrics> {
  return field.evaluate((element) => {
    const area = element as HTMLTextAreaElement;
    return {
      tag: element.tagName,
      value: area.value,
      scrollHeight: area.scrollHeight,
      clientHeight: area.clientHeight,
      height: element.getBoundingClientRect().height,
    };
  });
}

async function screenshot(page: Page, name: string, testId: string): Promise<void> {
  await page.getByTestId(testId).scrollIntoViewIfNeeded();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await capture(page, 'X27', name);
}

test('long question text is fully visible; a short one keeps the field compact', async ({
  page,
}) => {
  await prepare(page, 'light');
  await openFixture(page);

  const field = page.getByTestId('content-text-0');
  const long = await metrics(field);
  expect(long.tag).toBe('TEXTAREA');
  expect(long.value).toBe(LONG_QUESTION);
  // X27: no inner scroll for a 600+ character question.
  expect(long.scrollHeight).toBeLessThanOrEqual(long.clientHeight + 1);

  const answer = page.getByTestId('answer-content-text-0');
  await expect(answer).toHaveValue(LONG_ANSWER_TEXT);
  const answerMetrics = await metrics(answer);
  expect(answerMetrics.tag).toBe('TEXTAREA');
  expect(answerMetrics.value).toContain('\n');
  expect(answerMetrics.scrollHeight).toBeLessThanOrEqual(answerMetrics.clientHeight + 1);

  await screenshot(page, '01-question-long-light.png', 'content-text-0');
  await screenshot(page, '04-answer-content-long-light.png', 'answer-content-dropzone');

  await selectShortQuestion(page);
  const short = await metrics(field);
  expect(short.tag).toBe('TEXTAREA');
  expect(short.scrollHeight).toBeLessThanOrEqual(short.clientHeight + 1);
  expect(short.height).toBeLessThan(long.height);
  expect(short.height).toBeLessThan(80);

  await screenshot(page, '03-question-short-light.png', 'content-text-0');
});

test('long question text, dark theme', async ({ page }) => {
  await prepare(page, 'dark');
  await openFixture(page);

  const field = page.getByTestId('content-text-0');
  const long = await metrics(field);
  expect(long.scrollHeight).toBeLessThanOrEqual(long.clientHeight + 1);

  await screenshot(page, '02-question-long-dark.png', 'content-text-0');
});

test('Enter inserts a newline and Ctrl+Enter commits it', async ({ page }) => {
  await prepare(page, 'light');
  await openFixture(page);

  const field = page.getByTestId('content-text-0');
  const appended = 'Добавленная строка после Enter.';
  await field.click();
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Enter');
  await page.keyboard.type(appended);
  await expect(field).toHaveValue(`${LONG_QUESTION}\n${appended}`);

  await field.press('Control+Enter');
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());

  // Leave the question and come back: the committed newline survives.
  await selectShortQuestion(page);
  await page.locator('[data-kind="question"]').filter({ hasText: '1348' }).first().click();
  await expect(field).toHaveValue(`${LONG_QUESTION}\n${appended}`);
  const grown = await metrics(field);
  expect(grown.scrollHeight).toBeLessThanOrEqual(grown.clientHeight + 1);
});

test('an external value change grows the field back', async ({ page }) => {
  await prepare(page, 'light');
  await openFixture(page);

  const field = page.getByTestId('content-text-0');
  const long = await metrics(field);
  const replacement = 'Короткий вопрос после замены текста.';

  await field.click();
  await page.keyboard.press('Control+a');
  await page.keyboard.type(replacement);
  await field.press('Control+Enter');
  await expect(field).toHaveValue(replacement);
  await expect.poll(async () => (await metrics(field)).height).toBeLessThan(long.height);

  // Undo is an external model update (no keystroke in the field).
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('Control+z');
  await expect(field).toHaveValue(LONG_QUESTION);
  const restored = await metrics(field);
  expect(restored.height).toBeGreaterThan(60);
  expect(restored.scrollHeight).toBeLessThanOrEqual(restored.clientHeight + 1);
});

interface Dump {
  readonly package: {
    readonly rounds: readonly {
      readonly themes: readonly {
        readonly questions: readonly {
          readonly params?: readonly {
            readonly name: string;
            readonly items?: readonly { readonly value: string }[];
          }[];
        }[];
      }[];
    }[];
  };
}

function dumpText(dotnet: string, file: string): string {
  const result = spawnSync(dotnet, [ORACLE_DLL, 'dump', file], {
    maxBuffer: 64 * 1024 * 1024,
    encoding: 'utf8',
  });
  expect(result.status, `oracle dump failed: ${result.stderr}`).toBe(0);
  return String(result.stdout);
}

function firstTextItem(dump: Dump, param: 'question' | 'answer'): string {
  const questions = dump.package.rounds[0]?.themes[0]?.questions ?? [];
  const params = questions[0]?.params ?? [];
  return params.find((candidate) => candidate.name === param)?.items?.[0]?.value ?? '';
}

async function writeOracleReport(
  testInfo: TestInfo,
  name: string,
  contents: string,
): Promise<void> {
  await writeFile(testInfo.outputPath(name), contents);
  if (shotsEnabled()) {
    const dir = await ensureDir(artifactDir('X27'));
    await writeFile(join(dir, name), contents);
  }
}

test('oracle round-trip keeps a newline in the question and answer text', async ({}, testInfo) => {
  test.setTimeout(120_000);
  if (DOTNET === undefined) {
    test.skip(true, 'oracle round-trip skipped: dotnet is not installed');
    return;
  }
  expect(existsSync(ORACLE_DLL), `oracle is not built: ${ORACLE_DLL} (run make oracle)`).toBe(true);

  const dir = await mkdtemp(join(tmpdir(), 'siqraft-x27-'));
  try {
    const bytes = roundTripPackageBytes();
    const first = join(dir, 'first.siq');
    await writeFile(first, bytes);
    expect(statSync(first).size).toBeGreaterThan(0);

    const checked = spawnSync(DOTNET, [ORACLE_DLL, 'check', first], { encoding: 'utf8' });
    await writeOracleReport(
      testInfo,
      'oracle-check.json',
      `${String(checked.stdout)}${String(checked.stderr)}\n`,
    );
    expect(checked.status, `oracle check failed: ${checked.stderr}`).toBe(0);
    expect((JSON.parse(String(checked.stdout)) as { ok: boolean }).ok).toBe(true);

    const firstDump = dumpText(DOTNET, first);
    await writeOracleReport(testInfo, 'oracle-dump-1.json', firstDump);
    const firstParsed = JSON.parse(firstDump) as Dump;
    expect(firstTextItem(firstParsed, 'question')).toBe(ROUND_TRIP_TEXT);
    expect(firstTextItem(firstParsed, 'answer')).toBe(ROUND_TRIP_TEXT);

    // core read → write → oracle dump: the newline survives the full round-trip.
    const second = join(dir, 'second.siq');
    await writeFile(second, writePackage(readPackage(bytes).package));
    const secondDump = dumpText(DOTNET, second);
    await writeOracleReport(testInfo, 'oracle-dump-2.json', secondDump);
    const secondParsed = JSON.parse(secondDump) as Dump;
    expect(firstTextItem(secondParsed, 'question')).toBe(ROUND_TRIP_TEXT);
    expect(firstTextItem(secondParsed, 'answer')).toBe(ROUND_TRIP_TEXT);
    expect(secondDump).toBe(firstDump);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
