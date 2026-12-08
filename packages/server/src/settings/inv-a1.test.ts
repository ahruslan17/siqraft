import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';
import WebSocket, { type RawData } from 'ws';

import { createServer, type RunningServer } from '../http/server.js';
import { startFakeHttpServer, type FakeHttpServer } from './http-fixture.js';
import { MemorySecretStore } from './secret-store.js';
import { SettingsService } from './service.js';

const OPENCODE_KEY = 'oc_sk_INV_A1_opencode_7f3a';
const PROVIDER_KEY = 'sk-INV-A1-provider-9c21';
const BAD_KEY = 'oc_sk_INV_A1_bad_0000';

const roots: string[] = [];
const servers: FakeHttpServer[] = [];
const running: RunningServer[] = [];
const sockets: WebSocket[] = [];

afterEach(async () => {
  for (const socket of sockets.splice(0)) {
    socket.terminate();
  }
  for (const server of running.splice(0)) {
    await server.close();
  }
  for (const server of servers.splice(0)) {
    await server.close();
  }
  while (roots.length > 0) {
    await rm(roots.pop() ?? '', { recursive: true, force: true });
  }
  vi.restoreAllMocks();
});

interface RpcReply {
  readonly id?: number | string | null;
  readonly result?: unknown;
  readonly error?: {
    readonly code: number;
    readonly message: string;
    readonly data?: {
      readonly code?: string;
      readonly messages?: { readonly ru?: unknown; readonly en?: unknown };
    };
  };
}

function messageText(data: RawData): string {
  if (typeof data === 'string') {
    return data;
  }
  if (Array.isArray(data)) {
    return Buffer.concat(data).toString('utf8');
  }
  if (Buffer.isBuffer(data)) {
    return data.toString('utf8');
  }
  return Buffer.from(data).toString('utf8');
}

class RpcClient {
  private readonly socket: WebSocket;
  private readonly replies: RpcReply[] = [];
  private nextId = 1;

  constructor(port: number, origin: string) {
    this.socket = new WebSocket(`ws://127.0.0.1:${port}/ws`, { origin });
    sockets.push(this.socket);
    this.socket.on('message', (data) => {
      this.replies.push(JSON.parse(messageText(data)) as RpcReply);
    });
  }

  async ready(): Promise<void> {
    if (this.socket.readyState === WebSocket.OPEN) {
      return;
    }
    await new Promise<void>((resolveOpen, rejectOpen) => {
      this.socket.once('open', () => resolveOpen());
      this.socket.once('error', rejectOpen);
    });
  }

  async call(method: string, params: unknown, token?: string): Promise<RpcReply> {
    const id = this.nextId++;
    const message =
      token === undefined
        ? { jsonrpc: '2.0', id, method, params }
        : { jsonrpc: '2.0', id, method: 'auth', params: { token } };
    this.socket.send(JSON.stringify(message));
    const deadline = Date.now() + 5_000;
    for (;;) {
      const index = this.replies.findIndex((reply) => reply.id === id);
      if (index !== -1) {
        const [reply] = this.replies.splice(index, 1);
        if (reply !== undefined) {
          return reply;
        }
      }
      if (Date.now() > deadline) {
        throw new Error(`no reply for ${method}`);
      }
      await new Promise((resolveDelay) => setTimeout(resolveDelay, 10));
    }
  }
}

async function start(): Promise<{
  dataDir: string;
  catalogueUrl: string;
  server: RunningServer;
  client: RpcClient;
}> {
  const root = await mkdtemp(join(tmpdir(), 'siqraft-inv-a1-'));
  roots.push(root);
  const webDir = join(root, 'web');
  await mkdir(webDir, { recursive: true });
  await writeFile(join(webDir, 'index.html'), '<!doctype html><title>UI</title>\n', 'utf8');

  const catalogue = await startFakeHttpServer((request) => {
    if (request.authorization === `Bearer ${BAD_KEY}`) {
      return { status: 401 };
    }
    if (request.path === '/custom/v1/models') {
      return request.authorization === `Bearer ${PROVIDER_KEY}`
        ? { body: { data: [{ id: 'model-a' }, { id: 'model-b' }] } }
        : { status: 401 };
    }
    if (request.path === '/inference/v1/models') {
      return { body: { data: [{ id: 'console-a' }, { id: 'console-b' }] } };
    }
    if (request.path === '/inference/go/v1/models') {
      return { body: { data: [{ id: 'go-a' }] } };
    }
    return { status: 404 };
  });
  servers.push(catalogue);

  const dataDir = join(root, 'data');
  const settings = new SettingsService({
    dataDir,
    secrets: new MemorySecretStore(),
    http: {
      timeoutMs: 2_000,
      opencodeEndpoints: {
        console: `${catalogue.url}/inference/v1/models`,
        go: `${catalogue.url}/inference/go/v1/models`,
      },
    },
  });

  const server = await createServer({ dataDir, webDir, port: 0, settings });
  running.push(server);
  const client = new RpcClient(server.port, `http://127.0.0.1:${server.port}`);
  await client.ready();
  const auth = await client.call('auth', {}, server.token);
  expect(auth.result).toEqual({ ok: true });
  return { dataDir, catalogueUrl: catalogue.url, server, client };
}

describe('INV-A1', () => {
  it('never puts fake keys into files, RPC replies or logs', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    const { dataDir, catalogueUrl, client } = await start();
    const replies: RpcReply[] = [];

    replies.push(
      await client.call('settings.setOpenCode', { apiKey: OPENCODE_KEY }),
      await client.call('settings.setCustom', {
        baseURL: `${catalogueUrl}/custom/v1`,
        apiKey: PROVIDER_KEY,
      }),
      await client.call('settings.setWebsearch', { enabled: false }),
      await client.call('settings.get', {}),
      await client.call('settings.setOpenCode', { apiKey: BAD_KEY }),
    );

    const replyText = JSON.stringify(replies);
    for (const key of [OPENCODE_KEY, PROVIDER_KEY, BAD_KEY]) {
      expect(replyText).not.toContain(key);
    }

    const files = await readdir(dataDir, { recursive: true });
    for (const file of files) {
      const text = await readFile(join(dataDir, file), 'utf8').catch(() => '');
      for (const key of [OPENCODE_KEY, PROVIDER_KEY, BAD_KEY]) {
        expect(text, file).not.toContain(key);
      }
    }

    const logText = [...log.mock.calls, ...info.mock.calls, ...warn.mock.calls, ...error.mock.calls]
      .map((args) => args.map(String).join(' '))
      .join('\n');
    for (const key of [OPENCODE_KEY, PROVIDER_KEY, BAD_KEY]) {
      expect(logText).not.toContain(key);
    }

    const rejected = replies[4]?.error?.data;
    expect(rejected?.code).toBe('settings.keyRejected');
    expect(typeof rejected?.messages?.ru).toBe('string');
    expect(typeof rejected?.messages?.en).toBe('string');
  });
});
