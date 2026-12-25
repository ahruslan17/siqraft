import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { CREDIT_BLOCK_EN, CREDIT_BLOCK_RU, readPackage } from '@siqraft/core';
import { expect, test, type Page } from '@playwright/test';

import { demoPackageBytes } from './demo-package.js';
import { clickHeaderItem, clickHeaderMenuItem } from './test-utils/header.js';
import { capture } from './test-utils/artifacts.js';

/**
 * R-CREDIT-4: the global «add the Siqraft credit» switch, the automatic block
 * on the first edit of an opened package, and the per-package opt-out.
 */
const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const CLI = fileURLToPath(new URL('../../../packages/cli/dist/main.js', import.meta.url));

interface DemoServer {
  readonly url: string;
  stop(): Promise<void>;
}

async function startServer(dir: string, packageFile?: string): Promise<DemoServer> {
  const args =
    packageFile === undefined ? ['serve', '--no-open'] : ['serve', '--no-open', packageFile];
  const child: ChildProcess = spawn(process.execPath, [CLI, ...args], {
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

async function commentsOnDisk(file: string): Promise<string> {
  const { package: pkg } = readPackage(new Uint8Array(await readFile(file)));
  return pkg.info.comments;
}

async function screenshot(page: Page, name: string): Promise<void> {
  await capture(page, 'R-CREDIT-4', name);
}

async function openQuestion(page: Page, text: string): Promise<void> {
  await page.locator('[data-kind="question"]').filter({ hasText: text }).click();
  await expect(page.getByTestId('question-editor')).toBeVisible();
}

async function commitPrice(page: Page, price: string): Promise<void> {
  const field = page.getByTestId('question-price');
  await field.click();
  await field.press('Control+A');
  await field.press('Backspace');
  await field.pressSequentially(price);
  // CommitField commits after 500 ms of idle typing; Tab commits immediately.
  await page.waitForTimeout(650);
  await field.press('Tab');
  await expect(field).toHaveValue(price);
}

async function openPackageProperties(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await expect(page.getByTestId('tree-panel')).toContainText('Раунд 1');
  await page.getByTestId('tree-package').click();
  await expect(page.getByTestId('package-editor')).toBeVisible();
}

/**
 * CIFIX-0.2.4: delays the server's `doc.snapshot` replies so the model refresh
 * from the automatic credit op reaches the comment field while the user is
 * still typing. Without it the race is invisible on a fast machine; with it the
 * "user text is never lost" rule is reproducible.
 */
async function gateSnapshotReplies(page: Page): Promise<{
  hold(): void;
  release(): void;
  stop(): void;
}> {
  const snapshotIds = new Set<number>();
  const held: string[] = [];
  let holding = false;
  let sendToPage: ((message: string) => void) | null = null;

  await page.routeWebSocket(/\/ws$/u, (ws) => {
    const server = ws.connectToServer();
    sendToPage = (message) => {
      ws.send(message);
    };
    ws.onMessage((message) => {
      const raw = message.toString();
      try {
        const parsed = JSON.parse(raw) as { id?: unknown; method?: unknown };
        if (parsed.method === 'doc.snapshot' && typeof parsed.id === 'number') {
          snapshotIds.add(parsed.id);
        }
      } catch {
        // Not JSON-RPC; relay it untouched.
      }
      server.send(message);
    });
    server.onMessage((message) => {
      const raw = message.toString();
      let isSnapshotReply = false;
      try {
        const parsed = JSON.parse(raw) as { id?: unknown };
        if (typeof parsed.id === 'number' && snapshotIds.delete(parsed.id)) {
          isSnapshotReply = true;
        }
      } catch {
        // Not JSON-RPC; relay it untouched.
      }
      if (holding && isSnapshotReply) {
        held.push(raw);
        return;
      }
      ws.send(raw);
    });
  });

  return {
    hold: () => {
      holding = true;
    },
    release: () => {
      holding = false;
      for (const message of held.splice(0)) {
        sendToPage?.(message);
      }
    },
    stop: () => {
      holding = false;
      held.length = 0;
      sendToPage = null;
    },
  };
}

test.describe('R-CREDIT-4 global credit setting', () => {
  test.setTimeout(180_000);

  test('opening changes nothing and the first edit adds the block as its own undo step', async ({
    page,
  }) => {
    const dir = await mkdtemp(join(tmpdir(), 'siqraft-credit4-'));
    const packageFile = join(dir, 'prague.siq');
    await writeFile(packageFile, demoPackageBytes());
    const before = await readFile(packageFile);
    const server = await startServer(dir, packageFile);

    try {
      await prepare(page, 'en');
      await page.goto(server.url);
      await expect(page.getByTestId('tree-panel')).toContainText('Раунд 1');

      // Opening without an edit must not touch the file.
      await page.waitForTimeout(1_200);
      expect(await readFile(packageFile)).toEqual(before);
      expect(await commentsOnDisk(packageFile)).toBe('');

      await openQuestion(page, 'Какой пражский замок');
      await commitPrice(page, '777');
      await expect
        .poll(() => commentsOnDisk(packageFile), { timeout: 10_000 })
        .toBe(CREDIT_BLOCK_EN);

      // Undo the price: the block stays because it is a separate journal entry.
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await page.keyboard.press('Control+z');
      await expect(page.getByTestId('question-price')).toHaveValue('500');
      await expect
        .poll(() => commentsOnDisk(packageFile), { timeout: 10_000 })
        .toBe(CREDIT_BLOCK_EN);

      // A second undo removes the block.
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await page.keyboard.press('Control+z');
      await expect.poll(() => commentsOnDisk(packageFile), { timeout: 10_000 }).toBe('');
    } finally {
      await server.stop();
      await rm(dir, { recursive: true, force: true });
    }
  });

  test('unchecking remembers the opt-out across reopen and re-checking clears it', async ({
    page,
  }) => {
    const dir = await mkdtemp(join(tmpdir(), 'siqraft-credit4-'));
    const packageFile = join(dir, 'prague.siq');
    await writeFile(packageFile, demoPackageBytes());
    let server = await startServer(dir, packageFile);

    try {
      await prepare(page, 'ru');
      await openPackageProperties(page, server.url);

      const credit = page.getByTestId('package-credit');
      // Turn the block on, then opt the package out through the checkbox.
      await credit.click();
      await expect(credit).toBeChecked();
      await expect
        .poll(() => commentsOnDisk(packageFile), { timeout: 10_000 })
        .toBe(CREDIT_BLOCK_EN);

      await credit.click();
      await expect(credit).not.toBeChecked();
      await expect.poll(() => commentsOnDisk(packageFile), { timeout: 10_000 }).toBe('');

      // Reopen the app: the opt-out keeps the block away on the next edit.
      await server.stop();
      server = await startServer(dir, packageFile);
      await page.goto(server.url);
      await expect(page.getByTestId('tree-panel')).toContainText('Раунд 1');
      await openQuestion(page, 'Какой пражский замок');
      await commitPrice(page, '777');
      await expect(page.getByTestId('question-price')).toHaveValue('777');
      await page.waitForTimeout(1_200);
      expect(await commentsOnDisk(packageFile)).toBe('');

      // Re-checking the package clears the opt-out and puts the block back.
      await page.getByTestId('tree-package').click();
      const creditAgain = page.getByTestId('package-credit');
      await expect(creditAgain).not.toBeChecked();
      await creditAgain.click();
      await expect(creditAgain).toBeChecked();
      await expect
        .poll(() => commentsOnDisk(packageFile), { timeout: 10_000 })
        .toBe(CREDIT_BLOCK_EN);
    } finally {
      await server.stop();
      await rm(dir, { recursive: true, force: true });
    }
  });

  test('a typed comment that removes the automatic block stays and survives a restart', async ({
    page,
  }) => {
    const dir = await mkdtemp(join(tmpdir(), 'siqraft-credit4-'));
    const packageFile = join(dir, 'prague.siq');
    await writeFile(packageFile, demoPackageBytes());
    let server = await startServer(dir, packageFile);
    const gate = await gateSnapshotReplies(page);

    try {
      await prepare(page, 'ru');
      await openPackageProperties(page, server.url);

      // The first edit (language) adds the block. Its refresh is held back, so
      // the new model value reaches the comment field while the user types.
      gate.hold();
      const language = page.getByTestId('package-language');
      await language.fill('ru');
      await language.press('Tab');
      await expect
        .poll(() => commentsOnDisk(packageFile), { timeout: 10_000 })
        .toBe(CREDIT_BLOCK_RU);

      // The user types their own comment; the held refresh lands mid-typing.
      const comment = page.getByTestId('package-comment');
      const own = 'Пакет для вечерней игры.';
      await comment.click();
      await comment.pressSequentially(own, { delay: 40 });
      gate.release();

      // The checkbox reflects the model only after the held snapshot lands, so
      // waiting for it proves the field had to deal with the arriving value.
      await expect(page.getByTestId('package-credit')).toBeChecked();
      // Nothing of the typed text may be replaced by the arriving block.
      await expect(comment).toHaveValue(own);
      await comment.press('Tab');
      await expect.poll(() => commentsOnDisk(packageFile), { timeout: 10_000 }).toBe(own);
      await expect(page.getByTestId('package-credit')).not.toBeChecked();

      // The next edit must not bring the block back on its own.
      const name = page.getByTestId('package-name');
      await name.fill('Пражский вечер');
      await name.press('Tab');
      await expect(page.getByTestId('package-name')).toHaveValue('Пражский вечер');
      await page.waitForTimeout(1_200);
      expect(await commentsOnDisk(packageFile)).toBe(own);

      // Restart the server: the opt-out lives in the app data, not the `.siq`,
      // so it must still keep the block away after reopening.
      await server.stop();
      server = await startServer(dir, packageFile);
      await openPackageProperties(page, server.url);
      await expect(page.getByTestId('package-comment')).toHaveValue(own);
      await expect(page.getByTestId('package-credit')).not.toBeChecked();

      const nameAfterRestart = page.getByTestId('package-name');
      await nameAfterRestart.fill('Пражский вечер 2');
      await nameAfterRestart.press('Tab');
      await expect(page.getByTestId('package-name')).toHaveValue('Пражский вечер 2');
      await page.waitForTimeout(1_200);
      expect(await commentsOnDisk(packageFile)).toBe(own);
    } finally {
      gate.stop();
      await server.stop();
      await rm(dir, { recursive: true, force: true });
    }
  });

  test('the switch off leaves the opened package and new packages without the block', async ({
    page,
  }) => {
    const dir = await mkdtemp(join(tmpdir(), 'siqraft-credit4-'));
    const packageFile = join(dir, 'prague.siq');
    await writeFile(packageFile, demoPackageBytes());
    let server = await startServer(dir, packageFile);

    try {
      await prepare(page, 'ru');
      await page.goto(server.url);
      await expect(page.getByTestId('tree-panel')).toContainText('Раунд 1');

      await clickHeaderItem(page, 'settings-open');
      const switchOff = page.getByRole('checkbox', {
        name: /Добавлять подпись Siqraft/u,
      });
      await expect(switchOff).toBeChecked();
      await page.evaluate(() => document.fonts.ready);
      await screenshot(page, 'settings-credit-on-ru.png');

      await switchOff.click();
      await expect(switchOff).not.toBeChecked();
      await page.evaluate(() => document.fonts.ready);
      await screenshot(page, 'settings-credit-off-ru.png');
      await page.getByRole('button', { name: 'Закрыть' }).click();

      await openQuestion(page, 'Какой пражский замок');
      await commitPrice(page, '777');
      await page.waitForTimeout(1_200);
      expect(await commentsOnDisk(packageFile)).toBe('');

      // A new package in the same session gets no block either.
      await server.stop();
      server = await startServer(dir);
      await page.goto(server.url);
      await page.getByRole('button', { name: 'Новый пакет' }).click();
      await page.getByTestId('tree-package').click();
      await expect(page.getByTestId('package-editor')).toBeVisible();
      await expect(page.getByTestId('package-credit')).not.toBeChecked();
      await expect(page.getByTestId('package-comment')).toHaveValue('');
    } finally {
      await server.stop();
      await rm(dir, { recursive: true, force: true });
    }
  });

  test('a new package follows the UI language', async ({ page }) => {
    const dir = await mkdtemp(join(tmpdir(), 'siqraft-credit4-'));
    const server = await startServer(dir);

    try {
      await prepare(page, 'ru');
      await page.goto(server.url);
      await page.getByRole('button', { name: 'Новый пакет' }).click();
      await page.getByTestId('tree-package').click();
      await expect(page.getByTestId('package-editor')).toBeVisible();

      await expect(page.getByTestId('package-language')).toHaveValue('ru');
      await expect(page.getByTestId('package-comment')).toHaveValue(CREDIT_BLOCK_RU);
      await expect(page.getByTestId('package-credit')).toBeChecked();
    } finally {
      await server.stop();
      await rm(dir, { recursive: true, force: true });
    }
  });

  test('settings screenshots RU and EN', async ({ page }) => {
    const dir = await mkdtemp(join(tmpdir(), 'siqraft-credit4-'));
    const server = await startServer(dir);

    try {
      await prepare(page, 'ru');
      await page.goto(server.url);
      await clickHeaderItem(page, 'settings-open');
      await expect(
        page.getByRole('checkbox', { name: /Добавлять подпись Siqraft/u }),
      ).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      await screenshot(page, 'settings-credit-ru.png');

      await page.getByRole('button', { name: 'Закрыть' }).click();
      await clickHeaderMenuItem(page, /^Язык:/u);
      await clickHeaderItem(page, 'settings-open');
      await expect(page.getByRole('checkbox', { name: /Add the Siqraft credit/u })).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      await screenshot(page, 'settings-credit-en.png');
    } finally {
      await server.stop();
      await rm(dir, { recursive: true, force: true });
    }
  });
});
