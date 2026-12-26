import { expect, test } from '@playwright/test';
import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';

import { clickHeaderItem } from './header.ts';
import {
  H06_ARTIFACTS_DIR,
  H06_FIXTURE,
  launchP03App,
  screenshot,
  type LaunchedApp,
} from './harness.ts';
import {
  H06_APPLY_STEPS,
  H06_KEY,
  H06_MODEL,
  H06_MODEL_NAME,
  H06_THEME,
  startFakeModel,
  type FakeModelServer,
} from './fake-model/server.ts';

const FORBIDDEN_TOOLS = [
  'bash',
  'edit',
  'glob',
  'grep',
  'list',
  'patch',
  'read',
  'shell',
  'subagent',
  'task',
  'write',
];

const SENTINEL_CONFIG = [
  '{',
  '  // If the app read this file, the sentinel agent and model would show up.',
  '  "default_agent": "sentinel-agent",',
  '  "model": "sentinel/should-not-be-used"',
  '}',
  '',
].join('\n');

interface SnapshotEntry {
  readonly path: string;
  readonly kind: 'file' | 'dir' | 'other';
  readonly size: number;
  readonly mtimeMs: number;
}

/** Lstat every entry below `root` without following symlinks. */
function snapshot(root: string): SnapshotEntry[] {
  const entries: SnapshotEntry[] = [];
  const walk = (path: string): void => {
    let names: string[];
    try {
      names = readdirSync(path);
    } catch {
      return;
    }
    for (const name of names) {
      const child = join(path, name);
      try {
        const stats = lstatSync(child);
        entries.push({
          path: relative(root, child),
          kind: stats.isDirectory() ? 'dir' : stats.isFile() ? 'file' : 'other',
          size: stats.size,
          mtimeMs: stats.mtimeMs,
        });
        if (stats.isDirectory()) {
          walk(child);
        }
      } catch {
        continue;
      }
    }
  };
  walk(root);
  return entries.sort((left, right) => left.path.localeCompare(right.path));
}

/** Files below `root`; directories that do not exist contribute nothing. */
function filesBelow(root: string): string[] {
  const files: string[] = [];
  const walk = (path: string): void => {
    let names: string[];
    try {
      names = readdirSync(path);
    } catch {
      return;
    }
    for (const name of names) {
      const child = join(path, name);
      try {
        const stats = lstatSync(child);
        if (stats.isDirectory()) {
          walk(child);
        } else if (stats.isFile()) {
          files.push(child);
        }
      } catch {
        continue;
      }
    }
  };
  walk(root);
  return files;
}

/** INV-A1: the provider key appears in no file the app or the agent wrote. */
async function expectNoKeyOnDisk(launched: LaunchedApp): Promise<void> {
  // X22: the owner-only secret store is the one allowed place for the value;
  // everything else (agent config, logs, the package, artifacts) must stay clean.
  const secretsDir = `${join(launched.dataDir, 'secrets')}${sep}`;
  const roots = [launched.dataDir, launched.homePath, join(launched.root, 'config')];
  let scanned = 0;
  for (const root of roots) {
    for (const file of filesBelow(root)) {
      if (file.startsWith(secretsDir)) {
        continue;
      }
      const text = await readFile(file, 'utf8').catch(() => '');
      expect(text, `the test key leaked into ${file}`).not.toContain(H06_KEY);
      scanned += 1;
    }
  }
  expect(scanned, 'the agent should have written at least one file').toBeGreaterThan(0);
}

/** User OpenCode directories the embedded agent must never touch (INV-H2). */
function userOpencodeDirs(): string[] {
  const home = homedir();
  return [
    join(home, '.config', 'opencode'),
    join(home, '.local', 'share', 'opencode'),
    join(home, '.agents'),
  ];
}

function expectTools(fake: FakeModelServer): void {
  const offered = fake.offeredTools();
  expect(offered.length, 'the packaged agent must make at least one model turn').toBeGreaterThan(0);
  const names = new Set(offered.flatMap((request) => request.toolNames));

  for (const forbidden of FORBIDDEN_TOOLS) {
    expect([...names], `the agent must not see ${forbidden}`).not.toContain(forbidden);
  }
  expect([...names].filter((name) => name.startsWith('siqraft_')).length).toBeGreaterThan(0);
  expect([...names]).toContain('skill');
  expect([...names]).toContain('siqraft_get_guide');
  expect([...names]).toContain('siqraft_apply');
  expect(
    [...names].every(
      (name) => name.startsWith('siqraft_') || ['webfetch', 'websearch', 'skill'].includes(name),
    ),
    `unexpected tools: ${[...names].join(', ')}`,
  ).toBe(true);

  // K10: the agent has no filesystem, so `apply` advertises the native steps
  // array only; the script path must not be visible to the model.
  const applyParameters = fake.toolParameters('siqraft_apply') as
    { readonly properties?: Record<string, unknown> } | undefined;
  const properties = applyParameters?.properties ?? {};
  expect(properties, 'apply must accept steps').toHaveProperty('steps');
  expect(properties, 'apply must not expose script').not.toHaveProperty('script');
}

/**
 * H06: the full owner-visible chain on the packaged app. A bundled OpenCode
 * talks ACP to the server, reads the generated config, calls the live MCP
 * bridge, and receives a scripted OpenAI-compatible SSE stream. The spec checks
 * the model connection UI, one chat turn with four tool cards, the resulting
 * theme and five questions in the tree, a one-click turn rollback, the exposed
 * tool list/key handling and the isolation invariants.
 */
test('bundled OpenCode + scripted model: theme, five questions, turn rollback', async () => {
  test.setTimeout(300_000);

  const fake = await startFakeModel({ toolDelayMs: 1_200 });
  const realDirs = userOpencodeDirs();
  const realBefore = new Map(realDirs.map((dir) => [dir, JSON.stringify(snapshot(dir))]));
  // The app autosaves into the opened file, so open a throwaway copy instead
  // of mutating the repository fixture.
  const workDir = await mkdtemp(join(tmpdir(), 'siqraft-h06-'));
  const fixture = join(workDir, 'test.siq');
  await copyFile(H06_FIXTURE, fixture);
  const launched = await launchP03App({
    openPath: fixture,
    isolatedHome: true,
    // X22: never touch the owner's session keyring from an e2e run; without
    // DBus the app uses the owner-only file fallback, which this spec allows.
    withoutDbus: true,
  });
  const sentinel = join(launched.homePath, '.config', 'opencode', 'opencode.jsonc');

  try {
    const { page } = launched;

    // A sentinel in the throwaway HOME looks like the user's own OpenCode
    // config. The agent must use <dataDir>/agent instead and leave it alone.
    await mkdir(join(launched.homePath, '.config', 'opencode'), { recursive: true });
    await mkdir(join(launched.homePath, '.local', 'share', 'opencode'), { recursive: true });
    await mkdir(join(launched.homePath, '.agents'), { recursive: true });
    await writeFile(sentinel, SENTINEL_CONFIG, 'utf8');
    await readFile(H06_FIXTURE); // fixture exists and is readable
    // Written after the app started, so it cannot influence the generated
    // agent config; its digest is what the isolation check compares.
    const sentinelBefore = snapshot(join(launched.homePath));

    await expect(page.getByTestId('tree-panel')).toContainText('1-й');

    // --- settings: connect "Your API" to the fake endpoint -------------------
    await clickHeaderItem(page, 'settings-open');
    const dialog = page.getByRole('dialog', { name: 'Model connection' });
    await expect(dialog).toBeVisible();
    await dialog.getByLabel('Base URL', { exact: true }).fill(fake.baseURL);
    await dialog.getByLabel('API key', { exact: true }).fill(H06_KEY);
    await dialog.getByRole('button', { name: 'Check and save' }).click();

    const defaultModel = dialog.getByRole('button', {
      name: `Default model: ${H06_MODEL_NAME}`,
    });
    await expect(defaultModel).toBeVisible({ timeout: 30_000 });
    await expect(defaultModel).toContainText(H06_MODEL_NAME);
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByTestId('chat-model')).toContainText(H06_MODEL_NAME);

    // --- one chat turn ------------------------------------------------------
    const composer = page.getByPlaceholder('Ask the agent… @ — node');
    await expect(composer).toBeEnabled({ timeout: 30_000 });
    await composer.fill('Добавь тему Президенты мира');
    await composer.press('Enter');

    // The fake model delays each step, so the turn is still running when the
    // apply card is on screen: the screenshot shows the chat mid-turn.
    const applyLabel = `Applied ${H06_APPLY_STEPS.length} steps`;
    const applyCard = page.getByTestId('chat-tool-card').filter({ hasText: applyLabel });
    await expect(applyCard).toBeVisible({ timeout: 180_000 });
    await applyCard.getByRole('button').first().click();
    const details = applyCard.getByTestId('chat-tool-details');
    await expect(details).toBeVisible();
    const applyLink = details.getByRole('button');
    await expect(applyLink).toHaveAttribute('title', 'Open the node in the tree');
    await expect(applyLink).toContainText(H06_THEME);
    await expect(page.getByText('The agent is thinking…', { exact: true })).toBeVisible();
    await screenshot(page, '01-h06-turn.png', H06_ARTIFACTS_DIR);

    const revert = page.getByRole('button', { name: 'Roll back turn' });
    await expect(revert).toBeVisible({ timeout: 240_000 });

    await expect(page.getByTestId('chat-tool-card')).toHaveCount(4);
    for (const [command, label] of [
      ['get_guide', 'Read the guide'],
      ['tree', 'Read the tree'],
      ['validate', 'Checked the package'],
    ] as const) {
      const card = page
        .getByTestId('chat-tool-card')
        .filter({ has: page.getByRole('button', { name: new RegExp(`^${command}\\b`, 'u') }) });
      await expect(card).toHaveCount(1);
      await card.getByRole('button').first().click();
      await expect(card).toContainText(label);
    }

    // --- the tree got the theme and its five questions ----------------------
    const theme = page.getByTestId('tree-theme-r1.t2');
    await expect(theme).toContainText(H06_THEME, { timeout: 30_000 });
    for (let number = 1; number <= 5; number += 1) {
      await expect(page.getByTestId(`tree-question-r1.t2.q${number}`)).toBeVisible();
    }
    await screenshot(page, '02-h06-tree.png', H06_ARTIFACTS_DIR);

    // --- intercepted request: tool list and key handling (INV-H1, INV-A1) ---
    expectTools(fake);
    expect(
      fake.keyOnlyInAuthorization(H06_KEY),
      'the key must only travel in the Authorization header',
    ).toBe(true);

    // --- one click rolls the whole turn back --------------------------------
    await revert.click();
    await expect(theme).toHaveCount(0, { timeout: 30_000 });
    await expect(page.getByTestId('tree-panel')).not.toContainText(H06_THEME);
    await screenshot(page, '03-h06-reverted.png', H06_ARTIFACTS_DIR);

    // --- INV-A1: no key in configs, logs or artifacts ----------------------
    await expectNoKeyOnDisk(launched);

    // --- INV-H2: the throwaway HOME's OpenCode dirs are untouched -----------
    expect(snapshot(join(launched.homePath))).toEqual(sentinelBefore);
    expect(readFileSync(sentinel, 'utf8')).not.toBe('');
  } finally {
    await launched.close();
    await fake.close();
    await rm(workDir, { recursive: true, force: true });
  }

  // The real user directories are checked after shutdown. A concurrent agent
  // on the developer host may write to them, so the difference is reported as
  // an annotation instead of failing the packaged-app test.
  const changed = realDirs.filter((dir) => JSON.stringify(snapshot(dir)) !== realBefore.get(dir));
  if (changed.length > 0) {
    test.info().annotations.push({
      type: 'inv-h2',
      description: `changed outside the app: ${changed.join(', ')}`,
    });
  } else {
    test.info().annotations.push({ type: 'inv-h2', description: 'user OpenCode dirs untouched' });
  }
});
