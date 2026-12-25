import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { readPackage } from '@siqraft/core';
import { expect, test, type Page } from '@playwright/test';

import { demoPackageBytes } from './demo-package.js';
import { capture } from './test-utils/artifacts.js';

/**
 * X21: the server saves the package after every action. The spec runs the real
 * `siqraft serve`, checks the file with the core codec, kills the process with
 * SIGKILL and reopens the same file: the edit must already be there. The next
 * spec covers the changed-on-disk pause and the pathless hint.
 *
 * Screenshots are written only with `SIQRAFT_SHOTS=1` (X06).
 */
const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const CLI = fileURLToPath(new URL('../../../packages/cli/dist/main.js', import.meta.url));

interface DemoServer {
  readonly url: string;
  readonly dir: string;
  kill(): Promise<void>;
  stop(): Promise<void>;
}

async function startServer(dir: string, packageFile?: string): Promise<DemoServer> {
  const args = [CLI, 'serve', '--no-open', ...(packageFile === undefined ? [] : [packageFile])];
  const child: ChildProcess = spawn(process.execPath, args, {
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
    dir,
    kill: () => {
      child.kill('SIGKILL');
      return waitExit();
    },
    stop: async () => {
      if (child.exitCode === null && child.signalCode === null) {
        child.kill('SIGTERM');
        await waitExit();
      }
    },
  };
}

async function prepare(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.localStorage.setItem('siqraft.lang', 'ru');
    window.localStorage.setItem('siqraft.theme', 'light');
  });
}

async function editPrice(page: Page, value: string): Promise<void> {
  await page.locator('[data-kind="question"]').filter({ hasText: 'Какой пражский замок' }).click();
  const price = page.getByTestId('question-price');
  await price.click();
  await price.press('Control+A');
  await price.press('Backspace');
  await price.pressSequentially(value);
  // CommitField commits after 500 ms of idle typing; Tab commits immediately.
  await page.waitForTimeout(650);
  await price.press('Tab');
}

/** Prices of all questions in the `.siq` on disk. */
async function pricesOnDisk(file: string): Promise<number[]> {
  const { package: pkg } = readPackage(new Uint8Array(await readFile(file)));
  return pkg.rounds.flatMap((round) =>
    round.themes.flatMap((theme) => theme.questions.map((question) => question.price)),
  );
}

test.describe('X21 autosave', () => {
  test.setTimeout(120_000);

  test('writes the edit to disk and keeps it across kill -9', async ({ page }) => {
    const dir = await mkdtemp(join(tmpdir(), 'siqraft-x21-'));
    const packageFile = join(dir, 'prague.siq');
    await writeFile(packageFile, demoPackageBytes());
    let server = await startServer(dir, packageFile);

    try {
      await prepare(page);
      await page.goto(server.url);
      await expect(page.getByTestId('tree-panel')).toContainText('Раунд 1');

      await editPrice(page, '777');
      await expect(page.getByTestId('question-price')).toHaveValue('777');

      // The header reports the automatic write, and the codec sees the edit.
      await expect(page.getByTestId('autosave-status')).toHaveAttribute('title', /Сохранено/u);
      await page.evaluate(() => document.fonts.ready);
      await capture(page, 'X21', 'autosave-saved-light.png');
      await expect.poll(() => pricesOnDisk(packageFile), { timeout: 10_000 }).toContain(777);

      // Crash the server without a chance to flush anything.
      await server.kill();
      server = await startServer(dir, packageFile);
      await page.goto(server.url);
      await expect(page.getByTestId('tree-panel')).toContainText('Раунд 1');
      await page
        .locator('[data-kind="question"]')
        .filter({ hasText: 'Какой пражский замок' })
        .click();
      await expect(page.getByTestId('question-price')).toHaveValue('777');
      // The edit was in the file, so there is no journal to recover.
      await expect(page.getByTestId('recovery-banner')).toBeHidden();
    } finally {
      await server.stop();
      await rm(dir, { recursive: true, force: true });
    }
  });

  test('pauses autosave when the file changed on disk', async ({ page }) => {
    const dir = await mkdtemp(join(tmpdir(), 'siqraft-x21-'));
    const packageFile = join(dir, 'prague.siq');
    await writeFile(packageFile, demoPackageBytes());
    const server = await startServer(dir, packageFile);

    try {
      await prepare(page);
      await page.goto(server.url);
      await expect(page.getByTestId('tree-panel')).toContainText('Раунд 1');

      await editPrice(page, '555');
      await expect(page.getByTestId('autosave-status')).toHaveAttribute('title', /Сохранено/u);
      await expect.poll(() => pricesOnDisk(packageFile), { timeout: 10_000 }).toContain(555);

      // An external editor replaces the file; autosave must not overwrite it.
      await writeFile(packageFile, demoPackageBytes());
      await editPrice(page, '444');

      await expect(page.getByTestId('autosave-status')).toHaveAttribute(
        'title',
        /Автосохранение на паузе/u,
      );
      await page.evaluate(() => document.fonts.ready);
      await capture(page, 'X21', 'autosave-paused-light.png');

      const prices = await pricesOnDisk(packageFile);
      expect(prices).not.toContain(444);
      expect(prices).toContain(100);
    } finally {
      await server.stop();
      await rm(dir, { recursive: true, force: true });
    }
  });

  test('hints to save a pathless package once', async ({ page }) => {
    const dir = await mkdtemp(join(tmpdir(), 'siqraft-x21-'));
    const server = await startServer(dir);

    try {
      await prepare(page);
      await page.goto(server.url);
      await page.getByRole('button', { name: 'Новый пакет' }).click();
      await expect(page.getByTestId('tree-panel')).toBeVisible();
      await expect(page.getByTestId('autosave-status')).toHaveAttribute(
        'title',
        /Сохраните пакет/u,
      );
      await page.evaluate(() => document.fonts.ready);
      await capture(page, 'X21', 'autosave-no-path-light.png');
    } finally {
      await server.stop();
      await rm(dir, { recursive: true, force: true });
    }
  });
});
