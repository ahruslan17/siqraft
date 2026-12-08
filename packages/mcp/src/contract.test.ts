import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { readPackage, QUESTION_TYPES, type NodeGetResult, type TreeNode } from '@siqraft/core';
import { afterEach, describe, expect, it } from 'vitest';

import { FileBackend, type McpBackend } from './backend.js';
import { createMcpServer } from './server.js';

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

const PRICE_SET = { minimum: 100, maximum: 500, step: 100 } as const;

/** Parameters required by question types that cannot play without them. */
const TYPE_PARAMS: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {
  stake: { stakeVisibility: 'visible' },
  stakeAll: { stakeVisibility: 'visible' },
  secret: { theme: 'Secret theme', price: PRICE_SET, selectionMode: 'any' },
  secretPublicPrice: { theme: 'Secret theme', price: PRICE_SET, selectionMode: 'any' },
  secretNoQuestion: { price: PRICE_SET, selectionMode: 'any' },
  forAll: { completionMode: 'firstCorrect' },
};

/**
 * Builds one package through the MCP tools: a round, a theme, a question of
 * every supported type, and a media file referenced from the first question.
 */
async function buildCompletePackage(
  client: Client,
  directory: string,
): Promise<{ readonly questionPaths: string[]; readonly mediaName: string }> {
  const round = await client.callTool({
    name: 'op_round_add',
    arguments: { name: 'Round One', type: 'standart' },
  });
  expect(round.isError).toBeUndefined();

  const theme = await client.callTool({
    name: 'op_theme_add',
    arguments: { round: { path: 'r1' }, name: 'Theme A' },
  });
  expect(theme.isError).toBeUndefined();

  const questionPaths: string[] = [];
  for (const [index, type] of QUESTION_TYPES.entries()) {
    const added = await client.callTool({
      name: 'op_question_add',
      arguments: {
        theme: { path: 'r1.t1' },
        type,
        text: `Question of type ${type === '' ? 'default' : type}`,
        answers: ['Right answer'],
        price: (index + 1) * 100,
      },
    });
    expect(added.isError).toBeUndefined();
    const path = structured<{ created: { path: string } }>(added).created.path;
    questionPaths.push(path);

    const typeParams = TYPE_PARAMS[type];
    if (typeParams !== undefined) {
      const configured = await client.callTool({
        name: 'op_question_setTypeParams',
        arguments: { question: { path }, ...typeParams },
      });
      expect(configured.isError).toBeUndefined();
    }
  }

  const mediaFile = join(directory, 'picture.png');
  writeFileSync(mediaFile, new Uint8Array([137, 80, 78, 71]));
  const media = await client.callTool({
    name: 'op_media_add',
    arguments: { category: 'Images', name: 'picture.png', path: mediaFile },
  });
  expect(media.isError).toBeUndefined();
  const mediaName = structured<{ created: { name: string } }>(media).created.name;

  const firstPath = questionPaths[0];
  if (firstPath === undefined) {
    throw new Error('No questions were created');
  }
  const content = await client.callTool({
    name: 'op_question_setContent',
    arguments: {
      question: { path: firstPath },
      items: [
        { type: 'text', value: 'Look at the picture and name the format.' },
        { type: 'image', value: mediaName },
      ],
    },
  });
  expect(content.isError).toBeUndefined();

  return { questionPaths, mediaName };
}

interface Oracle {
  readonly dotnet: string;
  readonly dll: string;
}

/** The C# oracle is optional: `make check` does not build it (`make oracle` does). */
function resolveOracle(): Oracle | undefined {
  const dll = join(process.cwd(), 'tools/oracle/bin/Release/net10.0/oracle.dll');
  if (!existsSync(dll)) {
    return undefined;
  }
  const localDotnet = join(homedir(), '.dotnet/dotnet');
  const dotnet = existsSync(localDotnet) ? localDotnet : 'dotnet';
  try {
    execFileSync(dotnet, ['--version'], { stdio: 'ignore' });
  } catch {
    return undefined;
  }
  return { dotnet, dll };
}

const oracle = resolveOracle();

interface OracleReport {
  readonly ok: boolean;
  readonly errors?: readonly { readonly code: string; readonly path: string }[];
}

function runOracleCheck(target: Oracle, file: string): OracleReport {
  try {
    const stdout = execFileSync(target.dotnet, [target.dll, 'check', file], {
      maxBuffer: 256 * 1024 * 1024,
      encoding: 'utf8',
    });
    return JSON.parse(stdout) as OracleReport;
  } catch (error) {
    const stdout = (error as { stdout?: unknown }).stdout;
    if (typeof stdout === 'string' && stdout.trim() !== '') {
      return JSON.parse(stdout) as OracleReport;
    }
    throw error;
  }
}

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
    const guideText = textOf({ content: guide.contents });
    expect(guideText).toContain('Siqraft package guide');

    const guideTool = await harness.client.callTool({ name: 'get_guide', arguments: {} });
    expect(guideTool.isError).toBeUndefined();
    expect(textOf(guideTool)).toBe(guideText);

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

  it('builds a question of every type with media, then reopens the file with readPackage', async () => {
    const harness = await openEmpty();
    const { questionPaths, mediaName } = await buildCompletePackage(
      harness.client,
      harness.directory,
    );
    expect(questionPaths).toHaveLength(QUESTION_TYPES.length);

    for (const [index, path] of questionPaths.entries()) {
      const node = await harness.client.callTool({
        name: 'get_node',
        arguments: { node: { path } },
      });
      const parsed = JSON.parse(textOf(node)) as { kind: string; node: { type: string } };
      expect(parsed.kind).toBe('question');
      expect(parsed.node.type).toBe(QUESTION_TYPES[index]);
    }

    const validation = await harness.client.callTool({ name: 'validate', arguments: {} });
    const issues = structured<{ issues: Array<{ code: string; severity: string }> }>(
      validation,
    ).issues;
    expect(issues.filter((issue) => issue.severity === 'error')).toEqual([]);

    const saved = await harness.client.callTool({ name: 'save', arguments: {} });
    expect(saved.isError).toBeUndefined();
    expect(structured<{ saved: boolean }>(saved).saved).toBe(true);

    const { package: reopened } = readPackage(readFileSync(harness.file));
    expect(reopened.name).toBe('pack');
    expect(reopened.rounds[0]?.themes[0]?.questions.map((question) => question.type)).toEqual([
      ...QUESTION_TYPES,
    ]);
    expect(reopened.media.Images.map((entry) => entry.name)).toEqual([mediaName]);
  });

  it.skipIf(oracle === undefined)('writes a package the oracle check accepts', async () => {
    const harness = await openEmpty();
    await buildCompletePackage(harness.client, harness.directory);

    const saved = await harness.client.callTool({ name: 'save', arguments: {} });
    expect(saved.isError).toBeUndefined();
    expect(structured<{ saved: boolean }>(saved).saved).toBe(true);

    const target = oracle;
    if (target === undefined) {
      throw new Error('Oracle is not available');
    }
    const report = runOracleCheck(target, harness.file);
    expect(report.errors ?? []).toEqual([]);
    expect(report.ok).toBe(true);
  });
});
