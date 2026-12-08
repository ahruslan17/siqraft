import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import type { PackageInput } from '@siqraft/core';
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

/** Minimal valid snapshot: no rounds, media metadata only. */
const PACKAGE: PackageInput = {
  id: 'n0',
  name: 'live',
  version: 5,
  packageId: '',
  restriction: '',
  date: '',
  publisher: '',
  contactUri: '',
  difficulty: 0,
  logo: '',
  language: '',
  tags: [],
  global: { authors: [], sources: [] },
  info: { authors: [], sources: [], comments: '', showmanComments: '' },
  rounds: [],
  quality: false,
};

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
      case 'snapshot':
        return {
          ok: true,
          result: { package: PACKAGE, media: { Images: [], Audio: [], Video: [], Html: [] } },
        };
      case 'apply':
        return {
          ok: true,
          result: { changed: [{ id: 'n1', path: 'r1' }], issues: [] },
        };
      case 'query':
        return { ok: true, result: { kind: 'package', children: [] } };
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

async function connect(
  token: string,
  options: { readonly dryRun?: boolean; readonly strict?: boolean } = {},
): Promise<Harness> {
  const directory = mkdtempSync(join(tmpdir(), 'siqraft-live-'));
  const bridge = new FakeBridge(directory);
  await bridge.start();

  const backend = await LiveBackend.open({ endpoint: bridge.endpoint, token, ...options });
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
  it('exposes the command tools including save and get_guide', async () => {
    const harness = await connect('token');
    const { tools } = await harness.client.listTools();
    const names = tools.map((tool) => tool.name);

    expect(names).toContain('round_add');
    expect(names).toContain('question_set_type');
    expect(names).toContain('tree');
    expect(names).toContain('validate');
    expect(names).toContain('save');
    expect(names).toContain('get_guide');
    expect(names.filter((name) => name.startsWith('op_'))).toEqual([]);
  });

  it('forwards a command mutation to the bridge as one op', async () => {
    const harness = await connect('token');

    const applied = await harness.client.callTool({
      name: 'round_add',
      arguments: { name: 'Round One' },
    });
    expect(applied.isError).toBeUndefined();
    expect(structured<{ changed: unknown[] }>(applied).changed).toEqual([{ id: 'n1', path: 'r1' }]);

    const apply = harness.bridge.requests.find((request) => request.method === 'apply');
    expect(apply?.params).toEqual({
      op: 'round.add',
      params: { name: 'Round One' },
    });
  });

  it('forwards inline steps as one atomic applyMany group', async () => {
    const harness = await connect('token');

    const applied = await harness.client.callTool({
      name: 'apply',
      arguments: {
        steps: [
          { cmd: 'round add', args: { name: 'Round One' }, as: 'r' },
          { cmd: 'theme add', args: { round: '$r', name: 'Theme A' } },
        ],
      },
    });
    expect(applied.isError).toBeUndefined();

    const groups = harness.bridge.requests.filter((request) => request.method === 'applyMany');
    expect(groups).toHaveLength(1);
    expect((groups[0]?.params as { readonly calls: readonly unknown[] }).calls).toHaveLength(2);
    expect(harness.bridge.requests.some((request) => request.method === 'apply')).toBe(false);
  });

  it('runs inline steps locally on --dry-run without touching the bridge', async () => {
    const harness = await connect('token', { dryRun: true });

    const applied = await harness.client.callTool({
      name: 'apply',
      arguments: { steps: [{ cmd: 'round add', args: { name: 'Round One' } }] },
    });
    expect(applied.isError).toBeUndefined();
    expect(structured<{ dryRun?: boolean }>(applied).dryRun).toBe(true);
    expect(
      harness.bridge.requests.filter(
        (request) => request.method === 'apply' || request.method === 'applyMany',
      ),
    ).toEqual([]);
  });

  it('refuses inline steps on --strict when they introduce validation errors', async () => {
    const harness = await connect('token', { strict: true });

    const applied = await harness.client.callTool({
      name: 'apply',
      arguments: {
        steps: [
          { cmd: 'round add', args: { name: 'Final', final: true }, as: 'r' },
          { cmd: 'theme add', args: { round: '$r', name: 'Empty theme' } },
        ],
      },
    });
    expect(applied.isError).toBe(true);
    const error = structured<{ error: { code: string; hint: string } }>(applied).error;
    expect(error.code).toBe('validation.errors');
    expect(error.hint.length).toBeGreaterThan(0);
    expect(harness.bridge.requests.some((request) => request.method === 'applyMany')).toBe(false);
  });

  it('forwards a read query to the bridge', async () => {
    const harness = await connect('token');

    const tree = await harness.client.callTool({ name: 'tree', arguments: {} });
    expect(tree.isError).toBeUndefined();
    expect(harness.bridge.requests.some((request) => request.method === 'query')).toBe(true);
  });

  it('sends media.add as base64 bytes through mediaAdd', async () => {
    const harness = await connect('token');
    const path = join(harness.directory, 'picture.png');
    writeFileSync(path, new Uint8Array([137, 80, 78, 71]));

    const added = await harness.client.callTool({
      name: 'media_add',
      arguments: { source: path, category: 'Images', name: 'picture.png' },
    });
    expect(added.isError).toBeUndefined();
    const request = harness.bridge.requests.find((entry) => entry.method === 'mediaAdd');
    expect(request?.params).toMatchObject({
      category: 'Images',
      name: 'picture.png',
      bytes: Buffer.from([137, 80, 78, 71]).toString('base64'),
    });
  });

  it('refuses a foreign token while attaching to the live document', async () => {
    await expect(connect('foreign')).rejects.toMatchObject({ code: 'auth.denied' });
  });
});
