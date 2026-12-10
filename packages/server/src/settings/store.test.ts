import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { SettingsStore } from './store.js';

const roots: string[] = [];

afterEach(async () => {
  while (roots.length > 0) {
    await rm(roots.pop() ?? '', { recursive: true, force: true });
  }
});

async function tempRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'siqraft-settings-'));
  roots.push(root);
  return root;
}

describe('SettingsStore', () => {
  it('returns defaults when the file does not exist', async () => {
    const store = new SettingsStore({ dataDir: await tempRoot() });
    expect(await store.load()).toEqual({
      websearch: { enabled: true },
      editor: { autosave: true, credit: true },
    });
  });

  it('round-trips settings through <dataDir>/agent/settings.json', async () => {
    const dataDir = await tempRoot();
    const store = new SettingsStore({ dataDir });
    await store.save({
      opencode: { enabled: true },
      custom: {
        baseURL: 'http://127.0.0.1:8080/v1',
        models: ['a', 'b'],
        selectedModel: 'b',
        imageModels: ['b'],
      },
      agent: { selectedModel: 'opencode-go/kimi-k3' },
      websearch: { enabled: false },
      editor: { autosave: false, credit: true },
    });

    const raw = await readFile(join(dataDir, 'agent', 'settings.json'), 'utf8');
    expect(raw).toContain('http://127.0.0.1:8080/v1');
    expect(raw.endsWith('\n')).toBe(true);
    expect(await store.load()).toEqual({
      opencode: { enabled: true },
      custom: {
        baseURL: 'http://127.0.0.1:8080/v1',
        models: ['a', 'b'],
        selectedModel: 'b',
        imageModels: ['b'],
      },
      agent: { selectedModel: 'opencode-go/kimi-k3' },
      websearch: { enabled: false },
      editor: { autosave: false, credit: true },
    });

    const entries = await readdir(join(dataDir, 'agent'));
    expect(entries).toEqual(['settings.json']);
  });

  it('keeps image support off for legacy settings and drops unknown models', async () => {
    const dataDir = await tempRoot();
    const store = new SettingsStore({ dataDir });
    await mkdir(join(dataDir, 'agent'), { recursive: true });

    await writeFile(
      store.file,
      JSON.stringify({
        custom: { baseURL: 'http://127.0.0.1:8080/v1', models: ['a', 'b'] },
        websearch: { enabled: true },
      }),
      'utf8',
    );
    expect((await store.load()).custom?.imageModels).toEqual([]);

    await writeFile(
      store.file,
      JSON.stringify({
        custom: {
          baseURL: 'http://127.0.0.1:8080/v1',
          models: ['a', 'b'],
          imageModels: ['b', 'gone', 42],
        },
        websearch: { enabled: true },
      }),
      'utf8',
    );
    expect((await store.load()).custom?.imageModels).toEqual(['b']);
  });

  it('keeps the credit switch on for settings written before R-CREDIT-4', async () => {
    const dataDir = await tempRoot();
    const store = new SettingsStore({ dataDir });
    await mkdir(join(dataDir, 'agent'), { recursive: true });
    await writeFile(
      store.file,
      JSON.stringify({ websearch: { enabled: true }, editor: { autosave: false } }),
      'utf8',
    );
    expect((await store.load()).editor).toEqual({ autosave: false, credit: true });
  });

  it('falls back to defaults when the file is not JSON', async () => {
    const dataDir = await tempRoot();
    const store = new SettingsStore({ dataDir });
    await mkdir(join(dataDir, 'agent'), { recursive: true });
    await writeFile(store.file, '{oops', 'utf8');
    expect(await store.load()).toEqual({
      websearch: { enabled: true },
      editor: { autosave: true, credit: true },
    });
  });

  it('drops unknown and malformed fields instead of failing startup', async () => {
    const dataDir = await tempRoot();
    const store = new SettingsStore({ dataDir });
    await mkdir(join(dataDir, 'agent'), { recursive: true });
    await writeFile(
      store.file,
      JSON.stringify({
        opencode: { enabled: 'yes' },
        custom: { baseURL: '', models: 'nope' },
        websearch: { enabled: false },
        extra: true,
        opencodeApiKey: 'must-not-be-read',
      }),
      'utf8',
    );

    const loaded = await store.load();
    expect(loaded).toEqual({
      websearch: { enabled: false },
      editor: { autosave: true, credit: true },
    });
    expect(JSON.stringify(loaded)).not.toContain('opencodeApiKey');
  });
});
