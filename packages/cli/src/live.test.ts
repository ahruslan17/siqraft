import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  MEDIA_CATEGORIES,
  dumpPackage,
  writePackage,
  type MediaCategory,
  type MediaEntry,
  type Package,
} from '@siqraft/core';
import {
  FileBackend,
  LiveCommandBackend,
  commandRegistry,
  type CommandBackend,
  type CommandResult,
  type HistoryEntryView,
} from '@siqraft/commands';
import { afterEach, describe, expect, it } from 'vitest';

import { AgentBridge } from '../../server/src/agent-bridge/index.js';
import { DocumentService, nodeFsAdapter, readCodecPart } from '../../server/src/documents/index.js';

const FIXTURE = fileURLToPath(new URL('../../../fixtures/si/test.siq', import.meta.url));

interface LiveHarness {
  readonly directory: string;
  readonly documents: DocumentService;
  readonly bridge: AgentBridge;
  readonly docId: string;
  readonly backend: LiveCommandBackend;
}

const open: LiveHarness[] = [];

async function startLive(name = 'Live package'): Promise<LiveHarness> {
  const directory = await mkdtemp(join(tmpdir(), 'siqraft-live-cli-'));
  const dataDir = join(directory, 'data');
  const documents = new DocumentService({
    fs: nodeFsAdapter,
    dataDir,
    codec: { read: readCodecPart, write: writePackage },
  });
  const handle = documents.newDoc(name);
  const bridge = new AgentBridge({ dataDir, documents });
  await bridge.start();
  const endpoint = bridge.endpoint;
  if (endpoint === undefined) {
    throw new Error('Bridge did not start');
  }
  const backend = await LiveCommandBackend.open({
    endpoint,
    token: bridge.issueToken('test', handle.id),
  });
  const harness = { directory, documents, bridge, docId: handle.id, backend };
  open.push(harness);
  return harness;
}

afterEach(async () => {
  while (open.length > 0) {
    const harness = open.pop();
    if (harness === undefined) {
      continue;
    }
    await harness.bridge.close();
    await harness.documents.close(harness.docId);
    await rm(harness.directory, { recursive: true, force: true });
  }
});

async function run(
  backend: CommandBackend,
  name: string,
  args: Record<string, unknown> = {},
): Promise<CommandResult> {
  const definition = commandRegistry.get(name);
  if (definition === undefined) {
    throw new Error(`Unknown command: ${name}`);
  }
  return commandRegistry.run(definition, backend, args);
}

/** The same script against either backend, including media and `apply`. */
async function scenario(backend: CommandBackend, workspace: string): Promise<void> {
  await run(backend, 'round add', { name: 'Round One' });
  await run(backend, 'theme add', { round: 'r1', name: 'Theme A' });
  await run(backend, 'question add', {
    theme: 'r1.t1',
    text: 'What is 2 + 2?',
    answers: ['4'],
    price: 100,
  });

  const picture = join(workspace, 'picture.png');
  await writeFile(picture, new Uint8Array([137, 80, 78, 71, 10, 20, 30]));
  await run(backend, 'media add', {
    source: picture,
    category: 'Images',
    name: 'picture.png',
  });

  const script = join(workspace, 'script.json');
  await writeFile(
    script,
    JSON.stringify([
      { cmd: 'round add', args: { name: 'Applied Round' }, as: 'extra' },
      { cmd: 'theme add', args: { round: '$extra', name: 'Applied Theme' } },
      {
        cmd: 'media add',
        args: { source: picture, category: 'Images', name: 'script-picture.png' },
      },
    ]),
  );
  const applied = await run(backend, 'apply', { script });
  expect(applied.kind).toBe('mutation');
}

/** Materializes media bytes so the canonical dump can hash them. */
async function dumpWithMedia(backend: CommandBackend): Promise<string> {
  const media = {} as Record<MediaCategory, readonly MediaEntry[]>;
  for (const category of MEDIA_CATEGORIES) {
    const entries: MediaEntry[] = [];
    for (const entry of backend.pkg.media[category]) {
      const bytes = await backend.mediaGet({ category, name: entry.name });
      entries.push({ name: entry.name, size: bytes.byteLength, data: () => bytes });
    }
    media[category] = entries;
  }
  const pkg: Package = { ...backend.pkg, media };
  return dumpPackage(pkg);
}

const CLI = fileURLToPath(new URL('../dist/main.js', import.meta.url));

interface CliResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

function runCli(args: readonly string[], env: NodeJS.ProcessEnv): Promise<CliResult> {
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      [CLI, ...args],
      { env: { ...process.env, LANG: 'C.UTF-8', ...env }, encoding: 'utf8' },
      (error, stdout, stderr) => {
        resolve({
          code: error === null ? 0 : typeof error.code === 'number' ? error.code : 1,
          stdout,
          stderr,
        });
      },
    );
  });
}

describe('CLI live target from the environment', () => {
  it('runs commands over SIQRAFT_LIVE and reports save.denied without an answer', async () => {
    const live = await startLive();
    const endpoint = live.bridge.endpoint;
    if (endpoint === undefined) {
      throw new Error('Bridge did not start');
    }
    const env = {
      SIQRAFT_LIVE: endpoint,
      SIQRAFT_TOKEN: live.bridge.issueToken('test', live.docId),
    };

    const added = await runCli(['round', 'add', 'Round CLI', '--json'], env);
    expect(added.code).toBe(0);
    expect(JSON.parse(added.stdout)).toMatchObject({ created: { path: 'r1' } });

    const history = await runCli(['history', '--json'], env);
    expect(history.code).toBe(0);
    expect(JSON.parse(history.stdout)).toHaveLength(1);

    const preview = await runCli(['round', 'add', 'Preview', '--dry-run', '--json'], env);
    expect(preview.code).toBe(0);
    expect(JSON.parse(preview.stdout)).toMatchObject({ dryRun: true, created: { path: 'r2' } });
    const afterPreview = await runCli(['history', '--json'], env);
    expect(JSON.parse(afterPreview.stdout)).toHaveLength(1);

    const denied = await runCli(['save', '--as', join(live.directory, 'cli.siq'), '--json'], env);
    expect(denied.code).toBe(2);
    expect(JSON.parse(denied.stdout)).toMatchObject({ error: { code: 'save.denied' } });
    expect(existsSync(join(live.directory, 'cli.siq'))).toBe(false);
  });
});

describe('live --dry-run and --strict', () => {
  async function secondBackend(
    live: LiveHarness,
    options: { readonly dryRun?: boolean; readonly strict?: boolean } = {},
  ): Promise<LiveCommandBackend> {
    const endpoint = live.bridge.endpoint;
    if (endpoint === undefined) {
      throw new Error('Bridge did not start');
    }
    return LiveCommandBackend.open({
      endpoint,
      token: live.bridge.issueToken('test', live.docId),
      ...options,
    });
  }

  it('--dry-run applies to the local snapshot and leaves the live document untouched', async () => {
    const live = await startLive();
    const dry = await secondBackend(live, { dryRun: true });

    const result = await run(dry, 'round add', { name: 'Preview round' });
    expect(result.kind).toBe('mutation');
    expect((result as { dryRun?: boolean }).dryRun).toBe(true);
    expect(dry.pkg.rounds.map((round) => round.name)).toEqual(['Preview round']);

    const handle = live.documents.get(live.docId);
    expect(handle?.doc.pkg.rounds).toEqual([]);
    const history = await run(await secondBackend(live), 'history');
    expect((history as { data: HistoryEntryView[] }).data).toEqual([]);
  });

  it('--strict refuses a mutation that adds errors and sends a valid one', async () => {
    const live = await startLive();
    await run(live.backend, 'round add', { name: 'Round One' });
    await run(live.backend, 'theme add', { round: 'r1', name: 'Theme A' });
    await run(live.backend, 'question add', {
      theme: 'r1.t1',
      text: 'Question?',
      answers: ['Answer'],
      price: 10,
    });

    const strict = await secondBackend(live, { strict: true });
    await expect(run(strict, 'theme remove', { ref: 'r1.t1' })).rejects.toMatchObject({
      code: 'validation.errors',
    });
    const handle = live.documents.get(live.docId);
    expect(handle?.doc.pkg.rounds[0]?.themes.map((theme) => theme.name)).toEqual(['Theme A']);

    const renamed = await run(strict, 'theme rename', { ref: 'r1.t1', name: 'Renamed' });
    expect(renamed.kind).toBe('mutation');
    expect(handle?.doc.pkg.rounds[0]?.themes.map((theme) => theme.name)).toEqual(['Renamed']);
  });
});

describe('INV-K5: one command session, two backends', () => {
  it('produces the same canonical dump for file and live', async () => {
    const live = await startLive('file');
    const file = join(live.directory, 'file.siq');
    const fileBackend = FileBackend.open({ file, create: true });

    await scenario(fileBackend, live.directory);
    await scenario(live.backend, live.directory);

    expect(await dumpWithMedia(live.backend)).toBe(await dumpWithMedia(fileBackend));
  });
});

describe('INV-M4: one turn is one journal group', () => {
  it('records every command of a turn in one group and reverts it as a whole', async () => {
    const live = await startLive();
    live.bridge.beginTurn('test', 'turn-1', 'Build a theme');
    await run(live.backend, 'round add', { name: 'Round One' });
    await run(live.backend, 'theme add', { round: 'r1', name: 'Theme A' });
    await run(live.backend, 'question add', {
      theme: 'r1.t1',
      text: 'Question?',
      answers: ['Answer'],
      price: 10,
    });
    live.bridge.endTurn('test');

    const history = await run(live.backend, 'history');
    expect(history.kind).toBe('read');
    const entries = (history as { kind: 'read'; data: HistoryEntryView[] }).data;
    expect(entries.map((entry) => entry.group)).toEqual(['turn-1', 'turn-1', 'turn-1']);
    expect(entries.every((entry) => entry.author === 'agent:test')).toBe(true);

    await run(live.backend, 'revert', { group: 'turn-1' });
    expect(live.backend.pkg.rounds).toEqual([]);
  });
});

describe('save needs the user’s confirmation (INV-A6)', () => {
  it('refuses without an answer and writes after the user allows it', async () => {
    const live = await startLive();
    live.bridge.beginTurn('test', 'turn-1', 'Save me');
    await run(live.backend, 'round add', { name: 'Round One' });
    live.bridge.endTurn('test');

    const target = join(live.directory, 'saved.siq');
    live.bridge.setConfirm(() => Promise.resolve(false));
    await expect(run(live.backend, 'save', { as: target })).rejects.toMatchObject({
      code: 'save.denied',
    });
    expect(existsSync(target)).toBe(false);

    live.bridge.setConfirm(() => Promise.resolve(true));
    const saved = await run(live.backend, 'save', { as: target, allowErrors: true });
    expect(saved.kind).toBe('issues');
    expect((saved as { data: { saved: boolean } }).data.saved).toBe(true);
    await readFile(target);

    const history = await run(live.backend, 'history');
    const entries = (history as { data: HistoryEntryView[] }).data;
    expect(entries[0]?.author).toBe('agent:test');
  });
});

describe('file mode without a journal', () => {
  it('answers history.fileMode with a hint', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'siqraft-file-history-'));
    try {
      const file = join(directory, 'pack.siq');
      await copyFile(FIXTURE, file);
      const backend = FileBackend.open({ file });
      await expect(run(backend, 'history')).rejects.toMatchObject({ code: 'history.fileMode' });
      await expect(run(backend, 'undo')).rejects.toMatchObject({ code: 'history.fileMode' });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
