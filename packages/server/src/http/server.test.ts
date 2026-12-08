import { request as httpRequest } from 'node:http';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';
import WebSocket, { type RawData } from 'ws';

import { createServer, type RunningServer, type ServerOptions } from './server.js';

interface Started {
  readonly server: RunningServer;
  readonly root: string;
  readonly webDir: string;
}

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    await cleanups.pop()?.();
  }
});

async function start(
  options: Partial<ServerOptions> & { createWeb?: boolean } = {},
): Promise<Started> {
  const { createWeb = true, ...serverOptions } = options;
  const root = await mkdtemp(join(tmpdir(), 'siqraft-s03-'));
  const webDir = join(root, 'web');
  if (createWeb) {
    await mkdir(webDir, { recursive: true });
    await writeFile(join(webDir, 'index.html'), '<!doctype html><title>UI</title><p>marker</p>\n');
  }

  const server = await createServer({
    dataDir: join(root, 'data'),
    webDir,
    port: 0,
    ...serverOptions,
  });
  cleanups.push(async () => {
    await server.close();
    await rm(root, { recursive: true, force: true });
  });
  return { server, root, webDir };
}

interface RpcReply {
  readonly id?: number | string | null;
  readonly result?: unknown;
  readonly error?: { readonly code: number; readonly message: string; readonly data?: unknown };
  readonly method?: string;
  readonly params?: unknown;
}

class TestClient {
  readonly ws: WebSocket;
  readonly closed: Promise<number>;
  private readonly queue: RpcReply[] = [];
  private readonly waiters: {
    predicate: (message: RpcReply) => boolean;
    resolve: (message: RpcReply) => void;
  }[] = [];
  private nextId = 1;

  constructor(port: number, origin: string) {
    this.ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { origin });
    this.closed = new Promise((resolveClose) => {
      this.ws.once('close', (code) => resolveClose(code));
    });
    this.ws.on('message', (data) => {
      const message = JSON.parse(messageText(data)) as RpcReply;
      const index = this.waiters.findIndex((waiter) => waiter.predicate(message));
      if (index === -1) {
        this.queue.push(message);
        return;
      }
      const [waiter] = this.waiters.splice(index, 1);
      waiter?.resolve(message);
    });
  }

  async opened(): Promise<void> {
    if (this.ws.readyState === WebSocket.OPEN) {
      return;
    }
    await new Promise<void>((resolveOpen, rejectOpen) => {
      this.ws.once('open', () => resolveOpen());
      this.ws.once('error', rejectOpen);
    });
  }

  async authenticate(token: string): Promise<RpcReply> {
    const id = this.nextId++;
    this.ws.send(JSON.stringify({ jsonrpc: '2.0', id, method: 'auth', params: { token } }));
    return this.next((message) => message.id === id);
  }

  async request(method: string, params: unknown): Promise<RpcReply> {
    const id = this.nextId++;
    this.ws.send(JSON.stringify({ jsonrpc: '2.0', id, method, params }));
    return this.next((message) => message.id === id);
  }

  next(predicate: (message: RpcReply) => boolean): Promise<RpcReply> {
    const index = this.queue.findIndex(predicate);
    if (index !== -1) {
      const [message] = this.queue.splice(index, 1);
      if (message !== undefined) {
        return Promise.resolve(message);
      }
    }
    return new Promise((resolveNext) => {
      this.waiters.push({ predicate, resolve: resolveNext });
    });
  }

  close(): void {
    this.ws.terminate();
  }
}

function originOf(server: RunningServer): string {
  return `http://127.0.0.1:${server.port}`;
}

async function connect(server: RunningServer): Promise<TestClient> {
  const client = new TestClient(server.port, originOf(server));
  await client.opened();
  const reply = await client.authenticate(server.token);
  expect(reply.result).toEqual({ ok: true });
  return client;
}

describe('createServer transport', () => {
  it('publishes a tokenized URL and rejects a wrong token with 4401', async () => {
    const { server } = await start();
    expect(server.url).toBe(`http://127.0.0.1:${server.port}/#token=${server.token}`);

    const client = new TestClient(server.port, originOf(server));
    await client.opened();
    client.ws.send(
      JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'auth', params: { token: 'wrong' } }),
    );
    expect(await client.closed).toBe(4401);
  });

  it('closes a connection that skips auth with 4401', async () => {
    const { server } = await start();
    const client = new TestClient(server.port, originOf(server));
    await client.opened();
    client.ws.send(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'doc.new', params: {} }));
    expect(await client.closed).toBe(4401);
  });

  it('rejects a non-canonical auth message with 4401', async () => {
    const { server } = await start();
    const client = new TestClient(server.port, originOf(server));
    await client.opened();
    client.ws.send(JSON.stringify({ auth: server.token }));
    expect(await client.closed).toBe(4401);
  });

  it('rejects a foreign Origin with 4403', async () => {
    const { server } = await start();
    const client = new TestClient(server.port, 'http://evil.example');
    expect(await client.closed).toBe(4403);
  });

  it('broadcasts doc.changed to a second authenticated client', async () => {
    const { server } = await start();
    const first = await connect(server);
    const second = await connect(server);

    const created = await first.request('doc.new', { name: 'Demo' });
    expect(created.error).toBeUndefined();
    const docId = docIdOf(created.result);

    const applied = await first.request('doc.apply', {
      docId,
      call: { op: 'round.add', params: { name: 'Round 1' } },
    });
    expect(applied.error).toBeUndefined();
    expect(resultOf(applied).seq).toBe(1);

    const event = await second.next((message) => message.method === 'doc.changed');
    expect(event.params).toMatchObject({ docId, seq: 1, author: 'user' });
    const changed = event.params as { changed: unknown[] };
    expect(changed.changed).toHaveLength(1);

    first.close();
    second.close();
  });

  it('lists open documents and exposes the startup file', async () => {
    const { server } = await start();
    const client = await connect(server);

    const empty = await client.request('doc.list', {});
    expect(empty.error).toBeUndefined();
    expect((empty.result as { docs: unknown[] }).docs).toEqual([]);

    const created = await client.request('doc.new', { name: 'Listed' });
    const docId = docIdOf(created.result);
    const listed = await client.request('doc.list', {});
    expect((listed.result as { docs: unknown[] }).docs).toEqual([
      { docId, name: 'Listed', dirty: false },
    ]);

    await client.request('doc.apply', {
      docId,
      call: { op: 'round.add', params: { name: 'R1' } },
    });
    const dirty = await client.request('doc.list', {});
    expect((dirty.result as { docs: { dirty: boolean }[] }).docs[0]?.dirty).toBe(true);

    client.close();
  });

  it('lists the package passed as openPath', async () => {
    const fixture = fileURLToPath(new URL('../../../../fixtures/si/test.siq', import.meta.url));
    const { server } = await start({ openPath: fixture });
    const client = await connect(server);

    const listed = await client.request('doc.list', {});
    const docs = (
      listed.result as { docs: { docId: string; name: string; path?: string; dirty: boolean }[] }
    ).docs;
    expect(docs).toHaveLength(1);
    expect(docs[0]).toMatchObject({ name: 'test', path: fixture, dirty: false });
    expect(typeof docs[0]?.docId).toBe('string');

    client.close();
  });

  it('returns op.invalidParams for invalid method parameters', async () => {
    const { server } = await start();
    const client = await connect(server);
    const created = await client.request('doc.new', {});
    const docId = docIdOf(created.result);

    const reply = await client.request('doc.apply', { docId });
    expect(reply.error?.code).toBe(-32602);
    expect(reply.error?.data).toMatchObject({ code: 'op.invalidParams' });

    client.close();
  });

  it('saves through the core codec and omits bytes in the remote reply', async () => {
    const { server, root } = await start();
    const client = await connect(server);
    const created = await client.request('doc.new', { name: 'Saved' });
    const docId = docIdOf(created.result);
    await client.request('doc.apply', {
      docId,
      call: { op: 'round.add', params: { name: 'R1' } },
    });

    const path = join(root, 'saved.siq');
    const reply = await client.request('doc.save', { docId, path, force: true });
    expect(reply.error).toBeUndefined();
    const saved = reply.result as { path: string; bytes?: string };
    expect(saved.path).toBe(path);
    expect(saved.bytes).toBeUndefined();

    const bytes = await readFile(path);
    expect(bytes.byteLength).toBeGreaterThan(0);

    client.close();
  });

  it('closes the socket when the startup file cannot be opened', async () => {
    const root = await mkdtemp(join(tmpdir(), 'siqraft-s03-'));
    try {
      await expect(
        createServer({
          dataDir: join(root, 'data'),
          webDir: join(root, 'web'),
          port: 0,
          openPath: join(root, 'missing.siq'),
        }),
      ).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe('static files', () => {
  it('serves the web build and does not allow path traversal', async () => {
    const { server, root } = await start();
    await writeFile(join(root, 'outside.txt'), 'SECRET');

    const index = await get(server.port, '/');
    expect(index.status).toBe(200);
    expect(index.body).toContain('marker');

    for (const path of ['/..%2foutside.txt', '/%2e%2e/outside.txt', '/../outside.txt']) {
      const reply = await get(server.port, path);
      expect([400, 404]).toContain(reply.status);
      expect(reply.body).not.toContain('SECRET');
    }

    const missing = await get(server.port, '/does-not-exist.js');
    expect(missing.status).toBe(404);
  });

  it('serves a placeholder when the web build is absent', async () => {
    const { server } = await start({ createWeb: false });
    const index = await get(server.port, '/');
    expect(index.status).toBe(200);
    expect(index.body).toContain('not built');
  });
});

function docIdOf(result: unknown): string {
  if (
    typeof result !== 'object' ||
    result === null ||
    typeof (result as { docId?: unknown }).docId !== 'string'
  ) {
    throw new Error('doc.new result has no docId');
  }
  return (result as { docId: string }).docId;
}

function resultOf(reply: RpcReply): { seq?: number } {
  if (typeof reply.result !== 'object' || reply.result === null) {
    throw new Error('reply has no result');
  }
  return reply.result;
}

function messageText(data: RawData): string {
  if (Array.isArray(data)) {
    return Buffer.concat(data).toString('utf8');
  }
  if (Buffer.isBuffer(data)) {
    return data.toString('utf8');
  }
  return Buffer.from(data).toString('utf8');
}

interface HttpReply {
  readonly status: number;
  readonly body: string;
}

function get(port: number, path: string): Promise<HttpReply> {
  return new Promise((resolveReply, rejectReply) => {
    const request = httpRequest({ host: '127.0.0.1', port, path, method: 'GET' }, (response) => {
      const chunks: Buffer[] = [];
      response.on('data', (chunk: Buffer) => chunks.push(chunk));
      response.on('end', () => {
        resolveReply({
          status: response.statusCode ?? 0,
          body: Buffer.concat(chunks).toString('utf8'),
        });
      });
    });
    request.on('error', rejectReply);
    request.end();
  });
}
