import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { CREDIT_BLOCK_EN, CREDIT_BLOCK_RU, readPackage } from '@siqraft/core';
import { expect, test, type Page } from '@playwright/test';

import { demoPackageBytes } from './demo-package.js';
import { capture } from './test-utils/artifacts.js';

/**
 * R-CREDIT-3: the package-properties checkbox toggles the credit block through
 * `package.setCredit`, and autosave (X21) writes or removes it on disk. Review
 * shots for the on/off/edited states in RU and EN land in `Artifacts/R-CREDIT-3`
 * only with `SIQRAFT_SHOTS=1`.
 */
const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const CLI = fileURLToPath(new URL('../../../packages/cli/dist/main.js', import.meta.url));

interface DemoServer {
  readonly url: string;
  stop(): Promise<void>;
}

async function startServer(dir: string, packageFile: string): Promise<DemoServer> {
  const child: ChildProcess = spawn(process.execPath, [CLI, 'serve', '--no-open', packageFile], {
    cwd: ROOT,
    env: {
      ...process.env,
      XDG_DATA_HOME: dir,
      XDG_CONFIG_HOME: join(dir, 'config'),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stderr = '';
  child.stderr?.on('data', (chunk: Buffer) => {
    stderr += chunk.toString('utf8');
  });

  const url = await new Promise<string>((resolve, reject) => {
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

  const waitExit = (): Promise<void> =>
    new Promise<void>((resolve) => {
      if (child.exitCode !== null || child.signalCode !== null) {
        resolve();
        return;
      }
      child.once('exit', () => resolve());
    });

  return {
    url,
    stop: async () => {
      if (child.exitCode === null && child.signalCode === null) {
        child.kill('SIGTERM');
        await waitExit();
      }
    },
  };
}

async function prepare(page: Page, lang: 'ru' | 'en'): Promise<void> {
  await page.addInitScript((value: string) => {
    window.localStorage.setItem('siqraft.lang', value);
    window.localStorage.setItem('siqraft.theme', 'light');
  }, lang);
}

/** `info.comments` of the `.siq` on disk. */
async function commentsOnDisk(file: string): Promise<string> {
  const { package: pkg } = readPackage(new Uint8Array(await readFile(file)));
  return pkg.info.comments;
}

async function screenshot(page: Page, name: string): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await capture(page, 'R-CREDIT-3', name);
}

async function openPackageProperties(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await expect(page.getByTestId('tree-panel')).toContainText('Раунд 1');
  await page.getByTestId('tree-package').click();
  await expect(page.getByTestId('package-editor')).toBeVisible();
}

test.describe('R-CREDIT-3 credit checkbox', () => {
  test.setTimeout(120_000);

  test('writes and removes the RU credit block through autosave', async ({ page }) => {
    const dir = await mkdtemp(join(tmpdir(), 'siqraft-credit-'));
    const packageFile = join(dir, 'prague.siq');
    await writeFile(packageFile, demoPackageBytes());
    const server = await startServer(dir, packageFile);

    try {
      await prepare(page, 'ru');
      await openPackageProperties(page, server.url);

      const credit = page.getByTestId('package-credit');
      // An imported package without the block starts unchecked (R-CREDIT-4 owns
      // the automatic "add on first edit" path).
      await expect(credit).not.toBeChecked();

      // `ru` package language makes the block the RU one. R-CREDIT-4 adds it on
      // this very first edit, so the field shows it before the user replaces it.
      const language = page.getByTestId('package-language');
      await language.fill('ru');
      await language.press('Tab');
      await expect(language).toHaveValue('ru');

      const comment = page.getByTestId('package-comment');
      await expect(comment).toHaveValue(CREDIT_BLOCK_RU);

      // The user replaces the whole comment: their text wins and the manual
      // removal of the block is the opt-out (docs/research/pack-credit.md §9).
      await comment.fill('Пакет для вечерней игры.');
      await comment.press('Tab');
      await expect
        .poll(() => commentsOnDisk(packageFile), { timeout: 10_000 })
        .toBe('Пакет для вечерней игры.');
      await expect(credit).not.toBeChecked();

      // A controlled checkbox flips only after the server applies the op.
      await credit.click();
      await expect(credit).toBeChecked();
      await expect(page.getByTestId('package-credit-edited')).toBeHidden();
      await expect(page.getByTestId('package-comment')).toHaveValue(
        `Пакет для вечерней игры.\n\n${CREDIT_BLOCK_RU}`,
      );
      await expect
        .poll(() => commentsOnDisk(packageFile), { timeout: 10_000 })
        .toBe(`Пакет для вечерней игры.\n\n${CREDIT_BLOCK_RU}`);
      await screenshot(page, 'credit-on-ru.png');

      await credit.click();
      await expect(credit).not.toBeChecked();
      await expect
        .poll(() => commentsOnDisk(packageFile), { timeout: 10_000 })
        .toBe('Пакет для вечерней игры.');
      await screenshot(page, 'credit-off-ru.png');

      // A hand-edited block is user text: the hint appears, nothing is removed.
      const edited = 'Сделано в Siqraft — вариант владельца';
      await comment.fill(edited);
      await comment.press('Tab');
      await expect(page.getByTestId('package-credit-edited')).toBeVisible();
      await expect(credit).toBeChecked();
      await expect.poll(() => commentsOnDisk(packageFile), { timeout: 10_000 }).toBe(edited);
      await screenshot(page, 'credit-edited-ru.png');

      // Reopening restores the same state from the file.
      await openPackageProperties(page, server.url);
      await expect(page.getByTestId('package-comment')).toHaveValue(edited);
      await expect(page.getByTestId('package-credit-edited')).toBeVisible();
    } finally {
      await server.stop();
      await rm(dir, { recursive: true, force: true });
    }
  });

  test('writes and removes the EN credit block through autosave', async ({ page }) => {
    const dir = await mkdtemp(join(tmpdir(), 'siqraft-credit-'));
    const packageFile = join(dir, 'prague.siq');
    await writeFile(packageFile, demoPackageBytes());
    const server = await startServer(dir, packageFile);

    try {
      await prepare(page, 'en');
      await openPackageProperties(page, server.url);

      const credit = page.getByTestId('package-credit');
      await expect(credit).not.toBeChecked();

      // A controlled checkbox flips only after the server applies the op.
      await credit.click();
      await expect(credit).toBeChecked();
      await expect
        .poll(() => commentsOnDisk(packageFile), { timeout: 10_000 })
        .toBe(CREDIT_BLOCK_EN);
      await screenshot(page, 'credit-on-en.png');

      // Off and on again never duplicates the block.
      await credit.click();
      await expect(credit).not.toBeChecked();
      await expect.poll(() => commentsOnDisk(packageFile), { timeout: 10_000 }).toBe('');
      await credit.click();
      await expect(credit).toBeChecked();
      await expect
        .poll(() => commentsOnDisk(packageFile), { timeout: 10_000 })
        .toBe(CREDIT_BLOCK_EN);

      await credit.click();
      await expect(credit).not.toBeChecked();
      await expect.poll(() => commentsOnDisk(packageFile), { timeout: 10_000 }).toBe('');
      await screenshot(page, 'credit-off-en.png');

      const edited = 'Made with Siqraft — owner variant';
      const comment = page.getByTestId('package-comment');
      await comment.fill(edited);
      await comment.press('Tab');
      await expect(page.getByTestId('package-credit-edited')).toBeVisible();
      await expect.poll(() => commentsOnDisk(packageFile), { timeout: 10_000 }).toBe(edited);
      await screenshot(page, 'credit-edited-en.png');
    } finally {
      await server.stop();
      await rm(dir, { recursive: true, force: true });
    }
  });
});
