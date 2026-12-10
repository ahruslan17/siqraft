import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { startFakeHttpServer, type FakeHttpServer } from './http-fixture.js';
import { MemorySecretStore } from './secret-store.js';
import { SettingsService } from './service.js';
import { SettingsError } from './types.js';

const roots: string[] = [];
const servers: FakeHttpServer[] = [];

afterEach(async () => {
  while (servers.length > 0) {
    await servers.pop()?.close();
  }
  while (roots.length > 0) {
    await rm(roots.pop() ?? '', { recursive: true, force: true });
  }
});

async function tempRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'siqraft-settings-service-'));
  roots.push(root);
  return root;
}

interface CatalogueOptions {
  readonly consoleModels?: readonly string[];
  readonly goModels?: readonly string[];
  readonly customModels?: readonly string[];
  readonly customStatus?: number;
  readonly customRaw?: string;
  readonly opencodeStatus?: number;
}

async function catalogue(options: CatalogueOptions = {}): Promise<FakeHttpServer> {
  const server = await startFakeHttpServer((request) => {
    if (request.path.startsWith('/inference/') && options.opencodeStatus !== undefined) {
      return { status: options.opencodeStatus };
    }
    if (request.path === '/inference/v1/models') {
      return { body: { data: (options.consoleModels ?? ['console-a']).map((id) => ({ id })) } };
    }
    if (request.path === '/inference/go/v1/models') {
      return { body: { data: (options.goModels ?? ['go-a']).map((id) => ({ id })) } };
    }
    if (request.path === '/v1/models') {
      if (options.customRaw !== undefined) {
        return { raw: options.customRaw };
      }
      if (options.customStatus !== undefined) {
        return { status: options.customStatus };
      }
      return { body: { data: (options.customModels ?? ['m1', 'm2']).map((id) => ({ id })) } };
    }
    return { status: 404 };
  });
  servers.push(server);
  return server;
}

function serviceFor(
  dataDir: string,
  server: FakeHttpServer,
  secrets = new MemorySecretStore(),
): { service: SettingsService; secrets: MemorySecretStore } {
  return {
    service: new SettingsService({
      dataDir,
      secrets,
      http: {
        timeoutMs: 2_000,
        opencodeEndpoints: {
          console: `${server.url}/inference/v1/models`,
          go: `${server.url}/inference/go/v1/models`,
        },
      },
    }),
    secrets,
  };
}

describe('SettingsService', () => {
  it('starts with web search on and no keys', async () => {
    const service = serviceFor(await tempRoot(), await catalogue()).service;
    expect(await service.get()).toEqual({
      opencode: { enabled: false, hasKey: false, persisted: false },
      custom: { models: [], imageModels: [], hasKey: false, persisted: false },
      storage: 'memory',
      agent: {},
      websearch: { enabled: true },
      editor: { autosave: true, credit: true },
    });
  });

  it('saves a custom provider, its models and the key without leaking the key', async () => {
    const dataDir = await tempRoot();
    const server = await catalogue({ customModels: ['m1', 'm2'] });
    const { service, secrets } = serviceFor(dataDir, server);

    const result = await service.setCustom({
      baseURL: `${server.url}/v1/`,
      apiKey: 'sk-custom-secret',
    });

    expect(result.models).toEqual(['m1', 'm2']);
    expect(result.settings.custom).toMatchObject({
      baseURL: `${server.url}/v1`,
      models: ['m1', 'm2'],
      selectedModel: 'm1',
      imageModels: [],
      hasKey: true,
      persisted: false,
    });
    expect(await secrets.get('providerApiKey')).toBe('sk-custom-secret');
    expect(server.requests.at(-1)?.authorization).toBe('Bearer sk-custom-secret');

    const stored = await readFile(join(dataDir, 'agent', 'settings.json'), 'utf8');
    expect(stored).not.toContain('sk-custom-secret');
  });

  it('allows a local provider without a key', async () => {
    const server = await catalogue({ customModels: ['local'] });
    const { service, secrets } = serviceFor(await tempRoot(), server);

    await service.setCustom({ baseURL: server.url, apiKey: '' });
    expect(await secrets.get('providerApiKey')).toBeUndefined();
    expect(server.requests.at(-1)?.path).toBe('/v1/models');
    expect(server.requests.at(-1)?.authorization).toBeUndefined();
  });

  it('checks the OpenCode key and records the available groups', async () => {
    const dataDir = await tempRoot();
    const server = await catalogue({ consoleModels: ['a', 'b'], goModels: ['c'] });
    const { service, secrets } = serviceFor(dataDir, server);

    const result = await service.setOpenCode('oc_sk_test');
    expect(result.opencode?.groups).toEqual([
      { id: 'console', modelCount: 2 },
      { id: 'go', modelCount: 1 },
    ]);
    expect(result.settings.opencode).toEqual({ enabled: true, hasKey: true, persisted: false });
    expect(await secrets.get('opencodeApiKey')).toBe('oc_sk_test');

    const stored = await readFile(join(dataDir, 'agent', 'settings.json'), 'utf8');
    expect(stored).not.toContain('oc_sk_test');
    expect(stored).not.toContain('oc_sk_');
  });

  it('clears the OpenCode key and disables the subscription', async () => {
    const server = await catalogue();
    const secrets = new MemorySecretStore({ opencodeApiKey: 'oc_sk_test' });
    const { service } = serviceFor(await tempRoot(), server, secrets);
    await service.setOpenCode('oc_sk_test');

    const cleared = await service.setOpenCode(null);
    expect(cleared.settings.opencode).toEqual({
      enabled: false,
      hasKey: false,
      persisted: false,
    });
    expect(await secrets.get('opencodeApiKey')).toBeUndefined();
  });

  it('leaves settings and secrets untouched when the custom check fails', async () => {
    const server = await catalogue({ customStatus: 404 });
    const { service, secrets } = serviceFor(await tempRoot(), server);

    await expect(
      service.setCustom({ baseURL: server.url, apiKey: 'sk-secret' }),
    ).rejects.toMatchObject({ code: 'settings.modelsNotFound' });
    expect(await secrets.get('providerApiKey')).toBeUndefined();
    expect((await service.get()).custom).toMatchObject({ models: [], hasKey: false });
  });

  it('leaves the key untouched when the OpenCode check rejects it', async () => {
    const server = await catalogue({ opencodeStatus: 401 });
    const { service, secrets } = serviceFor(await tempRoot(), server);

    await expect(service.setOpenCode('oc_sk_bad')).rejects.toBeInstanceOf(SettingsError);
    expect(await secrets.get('opencodeApiKey')).toBeUndefined();
    expect((await service.get()).opencode).toEqual({
      enabled: false,
      hasKey: false,
      persisted: false,
    });
  });

  it('toggles web search', async () => {
    const service = serviceFor(await tempRoot(), await catalogue()).service;
    const off = await service.setWebsearch({ enabled: false });
    expect(off.settings.websearch).toEqual({ enabled: false });
    expect((await service.get()).websearch).toEqual({ enabled: false });
  });

  it('toggles autosave, reports it to the document service and persists it', async () => {
    const dataDir = await tempRoot();
    const server = await catalogue();
    const changes: boolean[] = [];
    const service = new SettingsService({
      dataDir,
      secrets: new MemorySecretStore(),
      http: {
        timeoutMs: 2_000,
        opencodeEndpoints: {
          console: `${server.url}/inference/v1/models`,
          go: `${server.url}/inference/go/v1/models`,
        },
      },
      onAutosaveChanged: (enabled) => changes.push(enabled),
    });

    const off = await service.setAutosave({ enabled: false });
    expect(off.settings.editor).toEqual({ autosave: false, credit: true });
    expect((await service.get()).editor).toEqual({ autosave: false, credit: true });
    expect(changes).toEqual([false]);

    const stored = await readFile(join(dataDir, 'agent', 'settings.json'), 'utf8');
    expect(stored).toContain('"autosave": false');
  });

  it('R-CREDIT-4: writes the credit switch and reports it to the document service', async () => {
    const dataDir = await tempRoot();
    const server = await catalogue();
    const changes: boolean[] = [];
    const service = new SettingsService({
      dataDir,
      secrets: new MemorySecretStore(),
      http: {
        timeoutMs: 2_000,
        opencodeEndpoints: {
          console: `${server.url}/inference/v1/models`,
          go: `${server.url}/inference/go/v1/models`,
        },
      },
      onCreditChanged: (enabled) => changes.push(enabled),
    });

    const off = await service.setCredit({ enabled: false });
    expect(off.settings.editor).toEqual({ autosave: true, credit: false });
    expect(changes).toEqual([false]);
    expect(await service.get()).toMatchObject({ editor: { credit: false } });

    const stored = await readFile(join(dataDir, 'agent', 'settings.json'), 'utf8');
    expect(stored).toContain('"credit": false');
  });

  it('remembers the chat model across a fresh service on the same data dir (X22)', async () => {
    const dataDir = await tempRoot();
    const server = await catalogue();
    const { service } = serviceFor(dataDir, server);

    await service.setSelectedModel('go-a');
    expect((await service.get()).agent.selectedModel).toBe('go-a');

    const restarted = serviceFor(dataDir, server).service;
    expect((await restarted.get()).agent.selectedModel).toBe('go-a');
    const stored = await readFile(join(dataDir, 'agent', 'settings.json'), 'utf8');
    expect(stored).toContain('"selectedModel": "go-a"');
  });

  it('sets and persists the custom default model', async () => {
    const dataDir = await tempRoot();
    const server = await catalogue({ customModels: ['m1', 'm2'] });
    const { service } = serviceFor(dataDir, server);
    await service.setCustom({ baseURL: server.url, apiKey: 'k' });

    const updated = await service.setDefaultModel({ model: 'm2' });
    expect(updated.settings.custom.selectedModel).toBe('m2');
    expect((await service.get()).custom.selectedModel).toBe('m2');
    await expect(service.setDefaultModel({ model: 'missing' })).rejects.toMatchObject({
      code: 'settings.modelNotFound',
    });
  });

  it('remembers which custom models understand images across a restart (X25)', async () => {
    const dataDir = await tempRoot();
    const server = await catalogue({ customModels: ['m1', 'm2'] });
    const { service } = serviceFor(dataDir, server);
    await service.setCustom({ baseURL: server.url, apiKey: 'k' });

    const updated = await service.setModelImageSupport({ model: 'm2', supported: true });
    expect(updated.settings.custom.imageModels).toEqual(['m2']);

    const restarted = serviceFor(dataDir, server).service;
    expect((await restarted.get()).custom.imageModels).toEqual(['m2']);

    const off = await restarted.setModelImageSupport({ model: 'm2', supported: false });
    expect(off.settings.custom.imageModels).toEqual([]);

    await expect(
      restarted.setModelImageSupport({ model: 'missing', supported: true }),
    ).rejects.toMatchObject({ code: 'settings.modelNotFound' });
  });

  it('refreshes custom models and keeps the selection when it still exists', async () => {
    const dataDir = await tempRoot();
    const server = await catalogue({ customModels: ['m1', 'm2'] });
    const { service } = serviceFor(dataDir, server);
    await service.setCustom({ baseURL: server.url, apiKey: 'k' });

    const refreshed = await service.refreshModels();
    expect(refreshed.custom).toEqual(['m1', 'm2']);
    expect(refreshed.opencode).toBeUndefined();
    expect((await service.get()).custom.selectedModel).toBe('m1');
  });

  it('refreshes the OpenCode groups too when a key is stored', async () => {
    const server = await catalogue();
    const secrets = new MemorySecretStore({ opencodeApiKey: 'oc_sk_test' });
    const { service } = serviceFor(await tempRoot(), server, secrets);

    const refreshed = await service.refreshModels();
    expect(refreshed.custom).toEqual([]);
    expect(refreshed.opencode?.groups).toHaveLength(2);
  });
});
