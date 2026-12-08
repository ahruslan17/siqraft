import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { afterEach, describe, expect, it } from 'vitest';

import { LiveBackend } from './live.js';
import {
  encodeBridgeFrame,
  parseBridgeRequest,
  type BridgeMethod,
  type BridgeResponse,
} from './live-protocol.js';
import { createMcpServer } from './server.js';

interface RecordedRequest {
  readonly token: string;
  readonly method: BridgeMethod;
  readonly params: unknown;
}

/** Minimal bridge stand-in: records calls and answers with canned results. */
class FakeBridge {
  readonly requests: RecordedRequest[] = [];
  private readonly server: Server;
  private readonly sockets = new Set<Socket>();
  private readonly directory: string;

  constructor(directory: string) {
    this.directory = directory;
    this.server = createServer((socket) => {
      this.sockets.add(socket);
      socket.on('close', () => {
        this.sockets.delete(socket);
      });
      this.accept(socket);
    });
  }

  get endpoint(): string {
    return join(this.directory, 'bridge.sock');
  }

  async start(): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      this.server.once('error', reject);
      this.server.listen(this.endpoint, () => {
        this.server.off('error', reject);
        resolve();
      });
    });
  }

  async close(): Promise<void> {
    for (const socket of this.sockets) {
      socket.destroy();
    }
    await new Promise<void>((resolve) => {
      this.server.close(() => {
        resolve();
      });
    });
  }

  private accept(socket: Socket): void {
    let buffer = '';
    socket.on('data', (chunk: Buffer) => {
      buffer += chunk.toString('utf8');
      const newline = buffer.indexOf('\n');
      if (newline < 0) {
        return;
      }
      const line = buffer.slice(0, newline);
      buffer = buffer.slice(newline + 1);
      const request = parseBridgeRequest(line);
      this.requests.push({
        token: request.token,
        method: request.method,
        params: request.params,
      });
      socket.write(encodeBridgeFrame(this.answer(request.token, request.method)));
    });
  }

  private answer(token: string, method: BridgeMethod): BridgeResponse {
    if (token === 'foreign') {
      return { ok: false, error: { code: 'auth.denied', message: 'Unknown token' } };
    }

    switch (method) {
      case 'apply':
        return {
          ok: true,
          result: { changed: [{ id: 'n1', path: 'r1' }], issues: [] },
        };
      case 'query':
        return { ok: true, result: { kind: 'package', title: 'live' } };
      case 'validate':
        return { ok: true, result: [] };
      case 'mediaAdd':
        return {
          ok: true,
          result: {
            changed: [],
            created: { category: 'Images', name: 'picture.png' },
            issues: [],
          },
        };
      case 'snapshot':
        return { ok: true, result: { package: {}, media: {} } };
      case 'applyMany':
      case 'mediaGet':
      case 'history':
      case 'undo':
      case 'redo':
      case 'revert':
      case 'save':
        return { ok: true, result: null };
    }
  }
}

interface Harness {
  readonly client: Client;
  readonly server: ReturnType<typeof createMcpServer>;
  readonly bridge: FakeBridge;
  readonly directory: string;
}

const open: Harness[] = [];

async function connect(token: string): Promise<Harness> {
  const directory = mkdtempSync(join(tmpdir(), 'siqraft-live-'));
  const bridge = new FakeBridge(directory);
  await bridge.start();

  const backend = new LiveBackend({ endpoint: bridge.endpoint, token });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = createMcpServer(backend);
  await server.connect(serverTransport);

  const client = new Client({ name: 'siqraft-live-test', version: '0.0.0' });
  await client.connect(clientTransport);

  const harness = { client, server, bridge, directory };
  open.push(harness);
  return harness;
}

afterEach(async () => {
  while (open.length > 0) {
    const harness = open.pop();
    if (harness === undefined) {
      continue;
    }
    await harness.client.close();
    await harness.server.close();
    await harness.bridge.close();
    rmSync(harness.directory, { recursive: true, force: true });
  }
});

function structured<T>(result: { structuredContent?: unknown }): T {
  return result.structuredContent as T;
}

describe('MCP live backend', () => {
  it('exposes ops, queries and validate without save or export', async () => {
    const harness = await connect('token');
    const { tools } = await harness.client.listTools();
    const names = tools.map((tool) => tool.name);

    expect(names).toContain('op_question_add');
    expect(names).toContain('get_tree');
    expect(names).toContain('validate');
    expect(names).toContain('get_guide');
    expect(names).not.toContain('save');
    expect(names).not.toContain('export');
  });

  it('forwards ops, queries and validate to the bridge', async () => {
    const harness = await connect('token');

    const guide = await harness.client.callTool({ name: 'get_guide', arguments: {} });
    expect(guide.isError).toBeUndefined();

    const applied = await harness.client.callTool({
      name: 'op_round_add',
      arguments: { name: 'Round One' },
    });
    expect(applied.isError).toBeUndefined();
    expect(structured<{ changed: unknown[] }>(applied).changed).toEqual([{ id: 'n1', path: 'r1' }]);

    const tree = await harness.client.callTool({ name: 'get_tree', arguments: {} });
    expect(tree.isError).toBeUndefined();

    const validated = await harness.client.callTool({ name: 'validate', arguments: {} });
    expect(validated.isError).toBeUndefined();

    expect(harness.bridge.requests.map((request) => request.method)).toEqual([
      'apply',
      'query',
      'validate',
    ]);
    expect(harness.bridge.requests[0]?.params).toEqual({
      op: 'round.add',
      params: { name: 'Round One' },
    });
  });

  it('sends media.add as base64 bytes through mediaAdd', async () => {
    const harness = await connect('token');
    const path = join(harness.directory, 'picture.png');
    writeFileSync(path, new Uint8Array([137, 80, 78, 71]));

    const added = await harness.client.callTool({
      name: 'op_media_add',
      arguments: { category: 'Images', name: 'picture.png', path },
    });
    expect(added.isError).toBeUndefined();
    expect(harness.bridge.requests[0]).toMatchObject({
      method: 'mediaAdd',
      params: { category: 'Images', name: 'picture.png' },
    });
    expect(harness.bridge.requests[0]?.params).toMatchObject({
      bytes: Buffer.from([137, 80, 78, 71]).toString('base64'),
    });
  });

  it('turns a bridge auth failure into a tool error with its code', async () => {
    const harness = await connect('foreign');
    const result = await harness.client.callTool({ name: 'get_tree', arguments: {} });

    expect(result.isError).toBe(true);
    expect(structured<{ error: { code: string } }>(result).error.code).toBe('auth.denied');
  });
});
