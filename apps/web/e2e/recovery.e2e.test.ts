import { spawn, type ChildProcess } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, test, type Page } from '@playwright/test';

import { demoPackageBytes } from './demo-package.js';
import { capture } from './test-utils/artifacts.js';
import { clickHeaderMenuItem } from './test-utils/header.js';

/**
 * X20b: a real server is killed with SIGKILL after edits, restarted on the same
 * data directory, and the UI banner restores or discards the journals. The spec
 * uses its own temporary XDG profile so the installed app is never touched.
 */
const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const CLI = fileURLToPath(new URL('../../../packages/cli/dist/main.js', import.meta.url));

interface DemoServer {
  readonly url: string;
  readonly dir: string;
  kill(): Promise<void>;
  stop(): Promise<void>;
}

async function startServer(dir: string, packageFile: string): Promise<DemoServer> {
  const child: ChildProcess = spawn(process.execPath, [CLI, 'serve', packageFile, '--no-open'], {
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

/** JSON-RPC over the page's own WebSocket, so the Origin check passes. */
async function rpc(page: Page, method: string, params: Record<string, unknown>): Promise<unknown> {
  return page.evaluate(
    async ({ rpcMethod, rpcParams }: { rpcMethod: string; rpcParams: Record<string, unknown> }) => {
      const token = new URLSearchParams(window.location.hash.slice(1)).get('token') ?? '';
      const socket = new WebSocket(`ws://${window.location.host}/ws`);
      await new Promise<void>((resolve, reject) => {
        socket.onopen = () => resolve();
        socket.onerror = () => reject(new Error('WS connect failed'));
      });

      let nextId = 1;
      const pending = new Map<number, (message: Record<string, unknown>) => void>();
      socket.onmessage = (event: MessageEvent) => {
        const message = JSON.parse(String(event.data)) as Record<string, unknown>;
        const id = message['id'];
        if (typeof id === 'number') {
          pending.get(id)?.(message);
        }
      };

      const call = (name: string, args: unknown): Promise<unknown> =>
        new Promise((resolve, reject) => {
          const id = nextId;
          nextId += 1;
          pending.set(id, (message) => {
            if (message['error'] !== undefined) {
              reject(new Error(JSON.stringify(message['error'])));
            } else {
              resolve(message['result']);
            }
          });
          socket.send(JSON.stringify({ jsonrpc: '2.0', id, method: name, params: args }));
        });

      try {
        await call('auth', { token });
        return await call(rpcMethod, rpcParams);
      } finally {
        socket.close();
      }
    },
    { rpcMethod: method, rpcParams: params },
  );
}

async function restartAfterCrash(
  page: Page,
  server: DemoServer,
  packageFile: string,
): Promise<DemoServer> {
  await server.kill();
  const restarted = await startServer(server.dir, packageFile);
  await page.goto(restarted.url);
  await expect(page.getByTestId('recovery-banner')).toBeVisible();
  return restarted;
}

function journalDir(server: DemoServer): string {
  return join(server.dir, 'siqraft', 'recovery');
}

/**
 * X21: autosave is on by default and would write the edit to the file long
 * before the crash, leaving no journal. This spec tests the journal itself, so
 * it turns autosave off in its temporary profile.
 */
async function disableAutosave(dir: string): Promise<void> {
  const settingsDir = join(dir, 'siqraft', 'agent');
  await mkdir(settingsDir, { recursive: true });
  await writeFile(
    join(settingsDir, 'settings.json'),
    `${JSON.stringify({ editor: { autosave: false } }, null, 2)}\n`,
    'utf8',
  );
}

/** Total replayed operations across all journals in the data directory. */
async function journalOperationCount(dir: string): Promise<number> {
  const journals = join(dir, 'siqraft', 'recovery');
  let names: string[];
  try {
    names = await readdir(journals);
  } catch {
    return 0;
  }
  let total = 0;
  for (const name of names) {
    if (!name.endsWith('.jsonl')) {
      continue;
    }
    const text = await readFile(join(journals, name), 'utf8');
    total +=
      text
        .trim()
        .split('\n')
        .filter((line) => line !== '').length - 1;
  }
  return total;
}

async function prepare(page: Page, theme: 'light' | 'dark'): Promise<void> {
  await page.addInitScript((mode: string) => {
    window.localStorage.setItem('siqraft.lang', 'ru');
    window.localStorage.setItem('siqraft.theme', mode);
  }, theme);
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

test.describe('X20b recovery banner', () => {
  test.setTimeout(120_000);

  test('restores file and pathless journals after kill -9', async ({ page }) => {
    const dir = await mkdtemp(join(tmpdir(), 'siqraft-x20b-'));
    const packageFile = join(dir, 'prague.siq');
    await writeFile(packageFile, demoPackageBytes());
    await disableAutosave(dir);
    let server = await startServer(dir, packageFile);

    try {
      await prepare(page, 'light');
      await page.goto(server.url);
      await expect(page.getByTestId('tree-panel')).toContainText('Раунд 1');

      // Edit the served file and create a pathless draft through the API.
      await editPrice(page, '777');
      await expect(page.getByTestId('question-price')).toHaveValue('777');
      await expect.poll(() => journalOperationCount(dir)).toBeGreaterThan(0);

      const created = (await rpc(page, 'doc.new', { name: '' })) as {
        readonly docId: string;
      };
      await rpc(page, 'doc.apply', {
        docId: created.docId,
        call: { op: 'round.add', params: { name: 'Draft round' } },
      });
      // Give the coalescing journal writer time to reach the disk before SIGKILL.
      await page.waitForTimeout(900);

      server = await restartAfterCrash(page, server, packageFile);
      const banner = page.getByTestId('recovery-banner');
      const fileRow = page.getByTestId('recovery-item').filter({ hasText: 'prague.siq' });
      const draftRow = page.getByTestId('recovery-item').filter({ hasText: 'Без названия' });
      // R-CREDIT-4 adds the credit block as a second journal entry.
      await expect(fileRow).toContainText('2 правки');
      await expect(draftRow).toBeVisible();
      await expect(draftRow).toContainText('Без названия');
      await page.evaluate(() => document.fonts.ready);
      await capture(page, 'X20b', 'recovery-banner.png');

      // The same banner in the dark theme: the menu item cycles light → dark.
      await clickHeaderMenuItem(page, /^Тема:/u);
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
      await page.evaluate(() => document.fonts.ready);
      await capture(page, 'X20b', 'recovery-banner-dark.png');

      // Restore the file journal: the edit is back and the document is dirty.
      await fileRow.getByTestId('recovery-restore').click();
      await expect(page.getByTestId('tree-panel')).toContainText('Раунд 1');
      await page
        .locator('[data-kind="question"]')
        .filter({ hasText: 'Какой пражский замок' })
        .click();
      await expect(page.getByTestId('question-price')).toHaveValue('777');
      const saveStatus = page.getByTestId('autosave-status');
      await expect(saveStatus).toBeVisible();
      await expect(saveStatus).toHaveAttribute('title', 'не сохранено');

      // Restore the pathless document; it opens from the journal alone and,
      // having no path, waits for the first save before autosaving (X21).
      await draftRow.getByTestId('recovery-restore').click();
      await expect(page.getByTestId('tree-panel')).toContainText('Draft round');
      await expect(page.getByTestId('autosave-status')).toHaveAttribute(
        'title',
        /Сохраните пакет/u,
      );
      await expect(banner).toBeHidden();
    } finally {
      await server.stop();
      await rm(dir, { recursive: true, force: true });
    }
  });

  test('discards a journal after confirmation', async ({ page }) => {
    const dir = await mkdtemp(join(tmpdir(), 'siqraft-x20b-'));
    const packageFile = join(dir, 'prague.siq');
    await writeFile(packageFile, demoPackageBytes());
    await disableAutosave(dir);
    let server = await startServer(dir, packageFile);

    try {
      await prepare(page, 'light');
      await page.goto(server.url);
      await expect(page.getByTestId('tree-panel')).toContainText('Раунд 1');
      await editPrice(page, '555');
      await expect(page.getByTestId('question-price')).toHaveValue('555');
      await expect.poll(() => journalOperationCount(dir)).toBeGreaterThan(0);
      await page.waitForTimeout(500);

      server = await restartAfterCrash(page, server, packageFile);
      const row = page.getByTestId('recovery-item').filter({ hasText: 'prague.siq' });
      await row.getByTestId('recovery-discard').click();
      await expect(row).toContainText('Правки будут потеряны');
      await row.getByTestId('recovery-discard-confirm').click();

      await expect(page.getByTestId('recovery-banner')).toBeHidden();
      const journals = (await readdir(journalDir(server))).filter((name) =>
        name.endsWith('.jsonl'),
      );
      // Only the header-only journal of the file the restarted server opened.
      expect(journals).toHaveLength(1);
      const remaining = await readFile(join(journalDir(server), journals[0] ?? ''), 'utf8');
      expect(remaining.trim().split('\n')).toHaveLength(1);
    } finally {
      await server.stop();
      await rm(dir, { recursive: true, force: true });
    }
  });
});
