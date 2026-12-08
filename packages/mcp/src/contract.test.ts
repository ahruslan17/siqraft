import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { coreQueries, coreRegistry, type NodeGetResult, type TreeNode } from '@siqraft/core';
import { afterEach, describe, expect, it } from 'vitest';

import { FileBackend, type McpBackend } from './backend.js';
import { createMcpServer } from './server.js';
import { MEDIA_ADD_OP, opToolName, queryToolName } from './tool-definitions.js';

interface Harness {
  readonly client: Client;
  readonly server: ReturnType<typeof createMcpServer>;
  readonly directory: string;
  readonly file: string;
}

const open: Harness[] = [];

async function connect(backend: McpBackend, directory: string, file: string): Promise<Harness> {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = createMcpServer(backend);
  await server.connect(serverTransport);

  const client = new Client({ name: 'siqraft-test', version: '0.0.0' });
  await client.connect(clientTransport);

  const harness = { client, server, directory, file };
  open.push(harness);
  return harness;
}

function temporaryFile(): { directory: string; file: string } {
  const directory = mkdtempSync(join(tmpdir(), 'siqraft-mcp-'));
  return { directory, file: join(directory, 'pack.siq') };
}

async function openEmpty(): Promise<Harness> {
  const { directory, file } = temporaryFile();
  return connect(FileBackend.open({ file, create: true }), directory, file);
}

afterEach(async () => {
  while (open.length > 0) {
    const harness = open.pop();
    if (harness === undefined) {
      continue;
    }
    await harness.client.close();
    await harness.server.close();
    rmSync(harness.directory, { recursive: true, force: true });
  }
});

interface Content {
  readonly type: string;
  readonly text?: string;
}

function textOf(result: { content: unknown }): string {
  const content = result.content as Content[];
  return content.map((item) => item.text ?? '').join('\n');
}

function structured<T>(result: { structuredContent?: unknown }): T {
  return result.structuredContent as T;
}

async function buildPackage(client: Client): Promise<void> {
  const round = await client.callTool({
    name: 'op_round_add',
    arguments: { name: 'Round One' },
  });
  expect(round.isError).toBeUndefined();

  const theme = await client.callTool({
    name: 'op_theme_add',
    arguments: { round: { path: 'r1' }, name: 'Theme A' },
  });
  expect(theme.isError).toBeUndefined();

  const question = await client.callTool({
    name: 'op_question_add',
    arguments: {
      theme: { path: 'r1.t1' },
      text: 'What is 2 + 2?',
      answers: ['4'],
      price: 100,
    },
  });
  expect(question.isError).toBeUndefined();
  expect(structured<{ created: { path: string } }>(question).created.path).toBe('r1.t1.q1');
}

describe('MCP tool definitions', () => {
  it('covers every public op and query, plus validate and save', async () => {
    const harness = await openEmpty();
    const { tools } = await harness.client.listTools();
    const names = tools.map((tool) => tool.name);

    const expected = [
      ...coreRegistry.list().map((def) => opToolName(def.name)),
      ...coreQueries.list().map((def) => queryToolName(def.name)),
      'validate',
      'save',
    ];
    expect([...names].sort()).toEqual([...expected].sort());

    const media = tools.find((tool) => tool.name === opToolName(MEDIA_ADD_OP));
    expect(media?.inputSchema.properties).toHaveProperty('path');
    expect(media?.inputSchema.properties).not.toHaveProperty('data');
  });

  it('omits save when the backend cannot write', async () => {
    const backend: McpBackend = {
      apply: () => ({ changed: [], issues: [] }),
      query: () => ({}),
      validate: () => [],
      snapshotInfo: () => ({ path: 'memory', name: 'memory', seq: 0, savedSeq: 0, dirty: false }),
    };
    const { directory, file } = temporaryFile();
    const harness = await connect(backend, directory, file);

    const { tools } = await harness.client.listTools();
    expect(tools.map((tool) => tool.name)).not.toContain('save');
    expect(tools.map((tool) => tool.name)).toContain('validate');
  });
});

describe('MCP file backend contract', () => {
  it('applies ops and reads the tree through the SDK client', async () => {
    const harness = await openEmpty();
    await buildPackage(harness.client);

    const tree = await harness.client.callTool({ name: 'get_tree', arguments: {} });
    const parsed = JSON.parse(textOf(tree)) as TreeNode;
    expect(parsed.kind).toBe('package');
    expect(parsed.children[0]?.path).toBe('r1');
    expect(parsed.children[0]?.children[0]?.children[0]?.path).toBe('r1.t1.q1');

    const node = await harness.client.callTool({
      name: 'get_node',
      arguments: { node: { path: 'r1.t1.q1' } },
    });
    const question = JSON.parse(textOf(node)) as NodeGetResult;
    expect(question.kind).toBe('question');
    expect(question.path).toBe('r1.t1.q1');
  });

  it('returns package metadata without rounds from get_node', async () => {
    const harness = await openEmpty();
    await buildPackage(harness.client);

    const node = await harness.client.callTool({
      name: 'get_node',
      arguments: { node: { path: '' } },
    });
    const parsed = JSON.parse(textOf(node)) as { kind: string; node: Record<string, unknown> };
    expect(parsed.kind).toBe('package');
    expect(parsed.node).toHaveProperty('name');
    expect(parsed.node).not.toHaveProperty('rounds');
  });

  it('reports new validator errors and saves only with force or a clean package', async () => {
    const harness = await openEmpty();

    const validateBefore = await harness.client.callTool({ name: 'validate', arguments: {} });
    const before = structured<{ issues: Array<{ code: string; message: string }> }>(validateBefore);
    expect(before.issues.map((issue) => issue.code)).toContain('package.noPlayableQuestions');

    const blocked = await harness.client.callTool({ name: 'save', arguments: {} });
    expect(blocked.isError).toBe(true);
    expect(existsSync(harness.file)).toBe(false);

    await buildPackage(harness.client);
    const saved = await harness.client.callTool({ name: 'save', arguments: {} });
    expect(saved.isError).toBeUndefined();
    expect(structured<{ saved: boolean }>(saved).saved).toBe(true);
    expect(existsSync(harness.file)).toBe(true);

    const reopened = FileBackend.open({ file: harness.file });
    const tree = reopened.query({ query: 'tree', params: { depth: 3 } }) as TreeNode;
    expect(tree.children[0]?.children[0]?.children[0]?.path).toBe('r1.t1.q1');
  });

  it('returns business errors with a code and isError', async () => {
    const harness = await openEmpty();
    const result = await harness.client.callTool({
      name: 'op_question_add',
      arguments: { theme: { path: 'r1.t9' }, text: 'x' },
    });

    expect(result.isError).toBe(true);
    const error = structured<{ error: { code: string; message: string } }>(result);
    expect(error.error.code).toBe('node.notFound');
    expect(error.error.message).toContain('r1.t9');
  });

  it('adds media from a path and lists it', async () => {
    const harness = await openEmpty();
    const mediaFile = join(harness.directory, 'picture.png');
    writeFileSync(mediaFile, new Uint8Array([137, 80, 78, 71]));

    const added = await harness.client.callTool({
      name: 'op_media_add',
      arguments: { category: 'Images', name: 'picture.png', path: mediaFile },
    });
    expect(added.isError).toBeUndefined();
    expect(structured<{ created: { category: string; name: string } }>(added).created).toEqual({
      category: 'Images',
      name: 'picture.png',
    });

    const media = await harness.client.callTool({ name: 'get_media', arguments: {} });
    const items = JSON.parse(textOf(media)) as Array<{ category: string; name: string }>;
    expect(items).toEqual([{ category: 'Images', name: 'picture.png', size: 4, usedBy: [] }]);
  });

  it('serves the guide, the package tree resource and prompts', async () => {
    const harness = await openEmpty();

    const guide = await harness.client.readResource({ uri: 'siqraft://guide' });
    expect(guide.contents[0]?.mimeType).toBe('text/markdown');
    expect(textOf({ content: guide.contents })).toContain('Siqraft package guide');

    const tree = await harness.client.readResource({ uri: 'siqraft://package/tree' });
    expect(JSON.parse(textOf({ content: tree.contents }))).toHaveProperty('children');

    const prompts = await harness.client.listPrompts();
    expect(prompts.prompts.map((prompt) => prompt.name).sort()).toEqual([
      'balance_prices',
      'check_facts',
      'find_duplicates',
      'generate_theme',
      'import_from_text',
    ]);

    const prompt = await harness.client.getPrompt({
      name: 'generate_theme',
      arguments: { theme: 'Space' },
    });
    expect(prompt.messages[0]?.content.type).toBe('text');
  });
});
