import { afterEach, describe, expect, it } from 'vitest';

import { startFakeHttpServer, type FakeHttpServer } from './http-fixture.js';
import { checkOpenCodeKey, fetchModelIds, normalizeBaseURL } from './model-check.js';

const servers: FakeHttpServer[] = [];

afterEach(async () => {
  while (servers.length > 0) {
    await servers.pop()?.close();
  }
});

async function fakeServer(
  handler: Parameters<typeof startFakeHttpServer>[0],
): Promise<FakeHttpServer> {
  const server = await startFakeHttpServer(handler);
  servers.push(server);
  return server;
}

describe('normalizeBaseURL', () => {
  it('adds /v1 to a bare host and strips trailing slashes', () => {
    expect(normalizeBaseURL('https://api.example.com')).toEqual({
      baseURL: 'https://api.example.com/v1',
      modelsURL: 'https://api.example.com/v1/models',
    });
    expect(normalizeBaseURL('https://api.example.com/')).toEqual({
      baseURL: 'https://api.example.com/v1',
      modelsURL: 'https://api.example.com/v1/models',
    });
    expect(normalizeBaseURL('https://api.example.com/v1/')).toEqual({
      baseURL: 'https://api.example.com/v1',
      modelsURL: 'https://api.example.com/v1/models',
    });
  });

  it('keeps a custom path and appends /models to it', () => {
    expect(normalizeBaseURL('http://127.0.0.1:1234/api')).toEqual({
      baseURL: 'http://127.0.0.1:1234/api',
      modelsURL: 'http://127.0.0.1:1234/api/models',
    });
  });

  it('rejects non-http schemes, credentials and query strings', () => {
    for (const input of [
      'ftp://host/v1',
      'not a url',
      'https://user:secret@host/v1',
      'https://host/v1?token=secret',
      'https://host/v1#fragment',
    ]) {
      try {
        normalizeBaseURL(input);
        expect.unreachable(`${input} should be rejected`);
      } catch (error) {
        expect(error).toMatchObject({ code: 'settings.invalidBaseURL' });
      }
    }
  });
});

describe('fetchModelIds', () => {
  it('reads ids from an OpenAI-compatible data list and sends the bearer key', async () => {
    const server = await fakeServer((request) => ({
      body: { data: [{ id: 'alpha' }, { id: 'beta' }, { id: 'alpha' }] },
      ...(request.authorization === 'Bearer test-key' ? {} : { status: 401 }),
    }));

    const models = await fetchModelIds(`${server.url}/v1/models`, 'test-key');
    expect(models).toEqual(['alpha', 'beta']);
    expect(server.requests).toEqual([
      { method: 'GET', path: '/v1/models', authorization: 'Bearer test-key' },
    ]);
  });

  it('accepts a root array and omits the auth header for an empty key', async () => {
    const server = await fakeServer(() => ({ body: ['local-model'] }));
    expect(await fetchModelIds(`${server.url}/models`, '')).toEqual(['local-model']);
    expect(server.requests[0]?.authorization).toBeUndefined();
  });

  it('reports a rejected key for 401 and 403', async () => {
    const server = await fakeServer(() => ({ status: 401 }));
    await expect(fetchModelIds(`${server.url}/models`, 'bad')).rejects.toMatchObject({
      code: 'settings.keyRejected',
    });
  });

  it('reports a missing /models endpoint for 404', async () => {
    const server = await fakeServer(() => ({ status: 404 }));
    await expect(fetchModelIds(`${server.url}/models`, 'k')).rejects.toMatchObject({
      code: 'settings.modelsNotFound',
    });
  });

  it('reports malformed JSON as an invalid model list', async () => {
    const server = await fakeServer(() => ({ raw: '<html>not json</html>' }));
    await expect(fetchModelIds(`${server.url}/models`, 'k')).rejects.toMatchObject({
      code: 'settings.invalidModels',
    });
  });

  it('reports an unexpected JSON shape as an invalid model list', async () => {
    const server = await fakeServer(() => ({ body: { result: 'nope' } }));
    await expect(fetchModelIds(`${server.url}/models`, 'k')).rejects.toMatchObject({
      code: 'settings.invalidModels',
    });
  });

  it('reports an unavailable endpoint for 5xx and network failures', async () => {
    const server = await fakeServer(() => ({ status: 503 }));
    await expect(fetchModelIds(`${server.url}/models`, 'k')).rejects.toMatchObject({
      code: 'settings.modelsUnavailable',
    });
    await server.close();
    servers.pop();
    await expect(
      fetchModelIds('http://127.0.0.1:1/models', 'k', { timeoutMs: 200 }),
    ).rejects.toMatchObject({ code: 'settings.modelsUnavailable' });
  });
});

describe('checkOpenCodeKey', () => {
  const endpoints = (url: string): { console: string; go: string } => ({
    console: `${url}/inference/v1/models`,
    go: `${url}/inference/go/v1/models`,
  });

  it('reports every group that answers', async () => {
    const server = await fakeServer((request) =>
      request.path === '/inference/go/v1/models'
        ? { body: { data: [{ id: 'go-a' }] } }
        : { body: { data: [{ id: 'a' }, { id: 'b' }] } },
    );

    const result = await checkOpenCodeKey('oc_sk_test', {
      opencodeEndpoints: endpoints(server.url),
    });
    expect(result.groups).toEqual([
      { id: 'console', modelCount: 2 },
      { id: 'go', modelCount: 1 },
    ]);
  });

  it('keeps the group that works when the other rejects the key', async () => {
    const server = await fakeServer((request) =>
      request.path === '/inference/go/v1/models'
        ? { status: 403 }
        : { body: { data: [{ id: 'a' }] } },
    );

    const result = await checkOpenCodeKey('oc_sk_test', {
      opencodeEndpoints: endpoints(server.url),
    });
    expect(result.groups).toEqual([{ id: 'console', modelCount: 1 }]);
  });

  it('reports a rejected key when no group answers', async () => {
    const server = await fakeServer(() => ({ status: 401 }));
    await expect(
      checkOpenCodeKey('oc_sk_bad', { opencodeEndpoints: endpoints(server.url) }),
    ).rejects.toMatchObject({ code: 'settings.keyRejected' });
  });

  it('reports unavailability when both catalogues fail without rejecting the key', async () => {
    const server = await fakeServer(() => ({ status: 503 }));
    await expect(
      checkOpenCodeKey('oc_sk_test', { opencodeEndpoints: endpoints(server.url) }),
    ).rejects.toMatchObject({ code: 'settings.modelsUnavailable' });
  });
});
