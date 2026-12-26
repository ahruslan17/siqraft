import { createServer, type Server } from 'node:http';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test } from '@playwright/test';

import { launchP03App, type LaunchedApp } from './harness.ts';
import { clickHeaderItem } from './header.ts';

/**
 * X22: without a keyring the desktop app must still keep the key, remember the
 * chosen model and say where the key is stored. The test runs under Xvfb with a
 * throwaway HOME/profile, no DBus (`safeStorage` → `basic_text`) and restarts
 * the packaged app on the same data directory.
 */
const KEY = 'sk-x22-file-fallback-key';
const MODEL_A = 'x22-model-a';
const MODEL_B = 'x22-model-b';
const MODEL_A_NAME = 'X22 Model A';
const MODEL_B_NAME = 'X22 Model B';

interface FakeModels {
  readonly baseURL: string;
  close(): Promise<void>;
}

/** Minimal OpenAI-compatible `/v1/models` catalogue used by the settings check. */
async function startFakeModels(): Promise<FakeModels> {
  const server: Server = createServer((request, response) => {
    if (request.method !== 'GET' || !request.url?.endsWith('/models')) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(
      JSON.stringify({
        object: 'list',
        data: [MODEL_A, MODEL_B].map((id) => ({ id, object: 'model' })),
      }),
    );
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('the fake model server did not bind a TCP port');
  }
  return {
    baseURL: `http://127.0.0.1:${address.port}/v1`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error === undefined ? resolve() : reject(error)));
      }),
  };
}

interface SettingsView {
  readonly storage: string;
  readonly custom: {
    readonly hasKey: boolean;
    readonly selectedModel?: string;
    readonly models: readonly string[];
  };
}

function settingsOf(launched: LaunchedApp): Promise<SettingsView> {
  return launched.rpc.request<SettingsView>('settings.get', {});
}

test('keeps the file-fallback key and the chosen model across a restart', async () => {
  test.setTimeout(240_000);
  const fake = await startFakeModels();
  const root = await mkdtemp(join(tmpdir(), 'siqraft-x22-'));
  let launched: LaunchedApp | undefined;

  try {
    const firstLaunch = await launchP03App({
      profileRoot: root,
      isolatedHome: true,
      withoutDbus: true,
    });
    launched = firstLaunch;

    // --- first launch: enter the key and pick the second model --------------
    await clickHeaderItem(firstLaunch.page, 'settings-open');
    const dialog = firstLaunch.page.getByRole('dialog', { name: 'Model connection' });
    await expect(dialog).toBeVisible();
    await dialog.getByLabel('Base URL', { exact: true }).fill(fake.baseURL);
    await dialog.getByLabel('API key', { exact: true }).fill(KEY);
    await dialog.getByRole('button', { name: 'Check and save' }).click();

    const defaultModel = dialog.getByRole('button', { name: /^Default model:/ });
    await expect(defaultModel).toBeVisible({ timeout: 30_000 });
    await expect(defaultModel).toContainText(MODEL_A_NAME);
    await defaultModel.click();
    await firstLaunch.page.getByRole('menuitem', { name: MODEL_B_NAME, exact: true }).click();
    await expect(defaultModel).toContainText(MODEL_B_NAME);

    // X22: there is no keyring here, so the UI says the key lives in a file.
    const storageNote = dialog.getByTestId('settings-custom-key-storage');
    await expect(storageNote).toHaveText(
      'The key is stored in a file in the app folder (only you can access it).',
    );

    await expect
      .poll(async () => (await settingsOf(firstLaunch)).custom.selectedModel, {
        timeout: 15_000,
      })
      .toBe(MODEL_B);
    const first = await settingsOf(firstLaunch);
    expect(first.storage).toBe('file');
    expect(first.custom.hasKey).toBe(true);
    expect(first.custom.models).toEqual([MODEL_A, MODEL_B]);

    // The fallback file is owner-only and holds the fake key; settings.json does not.
    const secretFile = join(firstLaunch.dataDir, 'secrets', 'provider-api-key.key');
    expect((await stat(secretFile)).mode & 0o777).toBe(0o600);
    expect(await readFile(secretFile, 'utf8')).toBe(KEY);
    expect(
      await readFile(join(firstLaunch.dataDir, 'agent', 'settings.json'), 'utf8'),
    ).not.toContain(KEY);

    await dialog.getByRole('button', { name: 'Close' }).click();
    await firstLaunch.close();
    launched = undefined;

    // --- second launch: same profile, the key and the model are still there -
    launched = await launchP03App({
      profileRoot: root,
      isolatedHome: true,
      withoutDbus: true,
    });
    const restarted = await settingsOf(launched);
    expect(restarted.storage).toBe('file');
    expect(restarted.custom.hasKey).toBe(true);
    expect(restarted.custom.selectedModel).toBe(MODEL_B);

    await clickHeaderItem(launched.page, 'settings-open');
    const reopened = launched.page.getByRole('dialog', { name: 'Model connection' });
    await expect(reopened).toBeVisible();
    await expect(reopened.getByText('Connected', { exact: true })).toBeVisible();
    await expect(
      reopened.getByRole('button', { name: `Default model: ${MODEL_B_NAME}` }),
    ).toBeVisible();
    await expect(reopened.getByTestId('settings-custom-key-storage')).toHaveText(
      'The key is stored in a file in the app folder (only you can access it).',
    );
  } finally {
    await launched?.close();
    await fake.close();
    await rm(root, { recursive: true, force: true });
  }
});
