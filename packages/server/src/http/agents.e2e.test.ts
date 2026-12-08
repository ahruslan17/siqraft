import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';
import WebSocket, { type RawData } from 'ws';

import { createServer, type RunningServer } from './server.js';

const CLI = fileURLToPath(new URL('../../../cli/dist/main.js', import.meta.url));
const AGENT = fileURLToPath(new URL('../../test-agent/fake-acp-agent.ts', import.meta.url));

interface RpcReply {
  readonly id?: number | string | null;
  readonly result?: unknown;
  readonly error?: { readonly code: number; readonly message: string; readonly data?: unknown };
  readonly method?: string;
  readonly params?: unknown;
}

class TestClient {
  readonly ws: WebSocket;
  private readonly queue: RpcReply[] = [];
  private readonly waiters: {
    predicate: (message: RpcReply) => boolean;
    resolve: (message: RpcReply) => void;
  }[] = [];
  private nextId = 1;

  constructor(port: number, origin: string) {
    this.ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { origin });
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

  opened(): Promise<void> {
    if (this.ws.readyState === WebSocket.OPEN) {
      return Promise.resolve();
    }
    return new Promise((resolveOpen, rejectOpen) => {
      this.ws.once('open', () => resolveOpen());
      this.ws.once('error', rejectOpen);
    });
  }

  authenticate(token: string): Promise<RpcReply> {
    const id = this.nextId++;
    this.ws.send(JSON.stringify({ jsonrpc: '2.0', id, method: 'auth', params: { token } }));
    return this.next((message) => message.id === id);
  }

  request(method: string, params: unknown): Promise<RpcReply> {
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

function messageText(data: RawData): string {
  if (Array.isArray(data)) {
    return Buffer.concat(data).toString('utf8');
  }
  if (Buffer.isBuffer(data)) {
    return data.toString('utf8');
  }
  return Buffer.from(data).toString('utf8');
}

interface Harness {
  readonly root: string;
  readonly server: RunningServer;
  readonly client: TestClient;
}

const harnesses: Harness[] = [];

afterEach(async () => {
  while (harnesses.length > 0) {
    const harness = harnesses.pop();
    if (harness === undefined) {
      continue;
    }
    harness.client.close();
    await harness.server.close();
    await rm(harness.root, { recursive: true, force: true });
  }
});

async function startHarness(): Promise<Harness> {
  const root = await mkdtemp(join(tmpdir(), 'siqraft-agent-e2e-'));
  const server = await createServer({
    dataDir: join(root, 'data'),
    webDir: join(root, 'web'),
    port: 0,
    cliMain: CLI,
  });
  const client = new TestClient(server.port, `http://127.0.0.1:${server.port}`);
  await client.opened();
  const auth = await client.authenticate(server.token);
  expect(auth.result).toEqual({ ok: true });
  const harness = { root, server, client };
  harnesses.push(harness);
  return harness;
}

function resultOf<T>(reply: RpcReply): T {
  expect(reply.error).toBeUndefined();
  return reply.result as T;
}

describe('agent over WebSocket', () => {
  it('runs a custom fake agent whose MCP tool changes the document', async () => {
    const { client } = await startHarness();

    const created = resultOf<{ docId: string }>(
      await client.request('doc.new', { name: 'Agent package' }),
    );
    const docId = created.docId;
    await client.request('doc.apply', {
      docId,
      call: { op: 'round.add', params: { name: 'Round One' } },
    });
    await client.request('doc.apply', {
      docId,
      call: { op: 'theme.add', params: { round: { path: 'r1' }, name: 'Theme A' } },
    });

    const saved = resultOf<{ profile: { id: string } }>(
      await client.request('agent.saveCustom', {
        name: 'Fake ACP',
        command: process.execPath,
        args: ['--experimental-strip-types', AGENT],
      }),
    );
    const profileId = saved.profile.id;

    const started = resultOf<{ sessionId: string }>(
      await client.request('agent.start', { profileId, docId }),
    );
    const sessionId = started.sessionId;

    const updates = client.next(
      (message) =>
        message.method === 'agent.update' &&
        (message.params as { sessionId?: string }).sessionId === sessionId,
    );
    const changed = client.next(
      (message) =>
        message.method === 'doc.changed' &&
        (message.params as { author?: string }).author === `agent:${sessionId}`,
    );

    const prompt = [
      'say Working',
      `tool op_question_add ${JSON.stringify({
        theme: { path: 'r1.t1' },
        text: 'What is 2 + 2?',
        answers: ['4'],
        price: 100,
      })}`,
      'end end_turn',
    ];
    const prompted = resultOf<{ stopReason: string; group: string }>(
      await client.request('agent.prompt', {
        sessionId,
        prompt: [{ type: 'text', text: `#script:${JSON.stringify(prompt)}` }],
      }),
    );
    expect(prompted.stopReason).toBe('end_turn');
    expect(prompted.group).toMatch(/^turn-1-/u);

    const update = await updates;
    expect(update.params).toMatchObject({ sessionId });

    const event = await changed;
    expect(event.params).toMatchObject({ docId, author: `agent:${sessionId}` });

    const snapshot = resultOf<{ package: unknown }>(
      await client.request('doc.snapshot', { docId }),
    );
    expect(JSON.stringify(snapshot.package)).toContain('What is 2 + 2?');

    const stopped = await client.request('agent.stop', { sessionId });
    expect(stopped.error).toBeUndefined();
  }, 20_000);

  it('returns stable codes with the reason when an agent fails', async () => {
    const { client } = await startHarness();
    const created = resultOf<{ docId: string }>(
      await client.request('doc.new', { name: 'Failure package' }),
    );
    const docId = created.docId;

    const missing = await client.request('agent.start', { profileId: 'missing', docId });
    expect(missing.error?.data).toMatchObject({ code: 'agent.notFound' });
    expect(missing.error?.message).toContain('missing');

    const crashing = resultOf<{ profile: { id: string } }>(
      await client.request('agent.saveCustom', {
        name: 'Crash on start',
        command: process.execPath,
        args: ['-e', 'process.exit(1)'],
      }),
    );
    const failed = await client.request('agent.start', {
      profileId: crashing.profile.id,
      docId,
    });
    expect(failed.error?.data).toMatchObject({ code: 'agent.startFailed' });
    expect(failed.error?.message).not.toBe('');

    const fake = resultOf<{ profile: { id: string } }>(
      await client.request('agent.saveCustom', {
        name: 'Fake ACP',
        command: process.execPath,
        args: ['--experimental-strip-types', AGENT],
      }),
    );
    const started = resultOf<{ sessionId: string }>(
      await client.request('agent.start', { profileId: fake.profile.id, docId }),
    );
    await client.request('agent.stop', { sessionId: started.sessionId });
    const exited = await client.request('agent.prompt', {
      sessionId: started.sessionId,
      prompt: [{ type: 'text', text: 'still there?' }],
    });
    expect(exited.error?.data).toMatchObject({ code: 'agent.exited' });
    expect(exited.error?.message).toContain('Unknown agent session');
  }, 20_000);
});
