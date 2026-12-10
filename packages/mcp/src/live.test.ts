import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import {
  Doc,
  MEDIA_CATEGORIES,
  coreRegistry,
  createEmptyPackage,
  createIdGenerator,
  dumpPackage,
  validate,
  walk,
  type Issue,
  type NodeId,
  type OpCall,
  type Package,
  type PackageInput,
} from '@siqraft/core';
import {
  FileBackend,
  commandRegistry,
  describeChanged,
  describeCreated,
  newIssues,
  unwireOpCalls,
  type BridgeApplyReport,
  type BridgeIssue,
  type BridgeMediaEntry,
  type BridgeSnapshot,
  type CommandBackend,
  type CommandResult,
} from '@siqraft/commands';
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

/** Same continuing sequence the server document uses (`DocumentService`). */
function continuingIdGenerator(pkg: Package): () => NodeId {
  let counter = 0;
  walk(pkg, (node) => {
    const match = /^n(\d+)$/u.exec(node.node.id);
    if (match?.[1] !== undefined) {
      counter = Math.max(counter, Number(match[1]));
    }
  });
  return () => {
    counter += 1;
    return `n${counter}`;
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function opFromParams(params: unknown): OpCall {
  if (!isRecord(params) || typeof params['op'] !== 'string') {
    throw new Error('apply requires an op call');
  }
  return unwireOpCalls([{ op: params['op'], params: params['params'] }])[0] as OpCall;
}

function callsFromParams(params: unknown): OpCall[] {
  if (!isRecord(params) || !Array.isArray(params['calls'])) {
    throw new Error('applyMany requires calls');
  }
  return unwireOpCalls(params['calls']);
}

function toBridgeIssue(issue: Issue): BridgeIssue {
  return {
    code: issue.code,
    severity: issue.severity,
    path: issue.path,
    message: issue.code,
    params: { ...issue.params },
    ...(issue.nodeId === undefined ? {} : { nodeId: issue.nodeId }),
  };
}

/** Minimal bridge stand-in: records calls and answers with canned results. */
class FakeBridge {
  readonly requests: RecordedRequest[] = [];
  private readonly server: Server;
  private readonly sockets = new Set<Socket>();
  private readonly socketPath: string;
  /** When set, `snapshot`/`apply`/`applyMany` run against this real document. */
  private readonly doc: Doc | undefined;

  constructor(directory: string, options: { readonly document?: boolean } = {}) {
    // Windows cannot listen on a Unix socket; mirror the production
    // `bridgeEndpoint()` split with a stable per-instance named pipe.
    this.socketPath =
      process.platform === 'win32'
        ? `\\\\.\\pipe\\siqraft-test-${randomUUID()}`
        : join(directory, 'bridge.sock');
    if (options.document === true) {
      // Mirrors `DocumentService.newDoc`: a user-created document starts with
      // the credit block (R-CREDIT-2).
      const pkg = createEmptyPackage(createIdGenerator(), 'live', { credit: true });
      this.doc = new Doc(pkg, coreRegistry, { newId: continuingIdGenerator(pkg) });
    }
    this.server = createServer((socket) => {
      this.sockets.add(socket);
      socket.on('close', () => {
        this.sockets.delete(socket);
      });
      this.accept(socket);
    });
  }

  get endpoint(): string {
    return this.socketPath;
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
      socket.write(encodeBridgeFrame(this.answer(request.token, request.method, request.params)));
    });
  }

  private documentSnapshot(): BridgeSnapshot {
    const doc = this.requireDocument();
    const media = {} as Record<(typeof MEDIA_CATEGORIES)[number], BridgeMediaEntry[]>;
    for (const category of MEDIA_CATEGORIES) {
      media[category] = doc.pkg.media[category].map((entry) => ({
        name: entry.name,
        size: entry.size,
      }));
    }
    const { media: ignoredMedia, unknownEntries: ignoredUnknown, ...rest } = doc.pkg;
    void ignoredMedia;
    void ignoredUnknown;
    return { package: rest, media };
  }

  /** Runs the calls exactly like the server bridge: one atomic `batch` op. */
  private applyDocument(calls: readonly OpCall[]): BridgeApplyReport {
    const doc = this.requireDocument();
    const before = doc.pkg;
    const beforeIssues = validate(before);
    const result =
      calls.length === 1
        ? doc.apply(calls[0] as OpCall, { author: 'agent:test' })
        : doc.apply({ op: 'batch', params: { ops: calls } }, { author: 'agent:test' });
    const after = doc.pkg;
    const created = calls.length === 1 ? describeCreated(result.created, before, after) : undefined;
    return {
      changed: describeChanged(before, after, result.changed),
      ...(created === undefined ? {} : { created }),
      issues: newIssues(beforeIssues, validate(after)).map(toBridgeIssue),
    };
  }

  private requireDocument(): Doc {
    if (this.doc === undefined) {
      throw new Error('The fake bridge has no document');
    }
    return this.doc;
  }

  private answer(token: string, method: BridgeMethod, params: unknown): BridgeResponse {
    if (token === 'foreign') {
      return { ok: false, error: { code: 'auth.denied', message: 'Unknown token' } };
    }

    if (this.doc !== undefined) {
      if (method === 'snapshot') {
        return { ok: true, result: this.documentSnapshot() };
      }
      if (method === 'apply') {
        return { ok: true, result: this.applyDocument([opFromParams(params)]) };
      }
      if (method === 'applyMany') {
        return { ok: true, result: this.applyDocument(callsFromParams(params)) };
      }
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
  readonly backend: LiveBackend;
}

const open: Harness[] = [];

async function connect(
  token: string,
  options: {
    readonly dryRun?: boolean;
    readonly strict?: boolean;
    readonly document?: boolean;
  } = {},
): Promise<Harness> {
  const directory = mkdtempSync(join(tmpdir(), 'siqraft-live-'));
  const bridge = new FakeBridge(directory, { document: options.document === true });
  await bridge.start();

  const backend = await LiveBackend.open({
    endpoint: bridge.endpoint,
    token,
    ...(options.dryRun === true ? { dryRun: true } : {}),
    ...(options.strict === true ? { strict: true } : {}),
  });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = createMcpServer(backend);
  await server.connect(serverTransport);

  const client = new Client({ name: 'siqraft-live-test', version: '0.0.0' });
  await client.connect(clientTransport);

  const harness = { client, server, bridge, directory, backend };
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

async function call(
  harness: Harness,
  name: string,
  args: Record<string, unknown> = {},
): Promise<void> {
  const result = await harness.client.callTool({ name, arguments: args });
  expect(result.isError).toBeUndefined();
}

async function runCommand(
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

  it('replaces the final round in one live apply and matches the file dump (SQ-K12)', async () => {
    const harness = await connect('token', { document: true });
    const file = FileBackend.open({ file: join(harness.directory, 'live.siq'), create: true });

    const builds = [
      { live: 'round_add', cli: 'round add', args: { name: 'Round One' } },
      { live: 'theme_add', cli: 'theme add', args: { round: 'r1', name: 'Theme A' } },
      {
        live: 'question_add',
        cli: 'question add',
        args: { theme: 'r1.t1', price: 100, text: 'Question one?', answers: ['One'] },
      },
      { live: 'round_add', cli: 'round add', args: { name: 'Round Two' } },
      { live: 'theme_add', cli: 'theme add', args: { round: 'r2', name: 'Theme B' } },
      {
        live: 'question_add',
        cli: 'question add',
        args: { theme: 'r2.t1', price: 200, text: 'Question two?', answers: ['Two'] },
      },
      { live: 'round_add', cli: 'round add', args: { name: 'Old Final', final: true } },
      { live: 'theme_add', cli: 'theme add', args: { round: 'r3', name: 'Old theme' } },
      {
        live: 'question_add',
        cli: 'question add',
        args: { theme: 'r3.t1', price: 300, text: 'Old final?', answers: ['Old'] },
      },
    ] as const;
    for (const build of builds) {
      await call(harness, build.live, build.args);
      await runCommand(file, build.cli, build.args);
    }

    const steps = [
      { cmd: 'round_remove', args: { ref: 'r3' } },
      { cmd: 'round_add', args: { name: 'New Final', final: true }, as: 'f' },
      { cmd: 'theme_add', args: { round: '$f', name: 'New theme' } },
      {
        cmd: 'question_add',
        args: { theme: '$f.t1', price: 500, text: 'New final?', answers: ['New'] },
      },
    ];

    const live = await harness.client.callTool({ name: 'apply', arguments: { steps } });
    expect(live.isError).toBeUndefined();
    const fileResult = await runCommand(file, 'apply', { steps });
    expect(fileResult.kind).toBe('mutation');

    expect(dumpPackage(harness.backend.pkg)).toBe(dumpPackage(file.pkg));
    const final = harness.backend.pkg.rounds.at(-1);
    expect(final?.name).toBe('New Final');
    expect(final?.type).toBe('final');
    expect(final?.themes[0]?.questions[0]?.right).toEqual(['New']);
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
