import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { writePackage, type TreeNode } from '@siqraft/core';
import { FileBackend, createMcpServer, type ApplyReport, type IssueView } from '@siqraft/mcp';
import { afterEach, describe, expect, it } from 'vitest';

import {
  DocumentService,
  nodeFsAdapter,
  readCodecPart,
  type ChangedEvent,
} from '../documents/index.js';
import { AgentBridge } from './index.js';

const CLI = fileURLToPath(new URL('../../../cli/dist/main.js', import.meta.url));

interface LiveClient {
  readonly client: Client;
  close(): Promise<void>;
}

interface Harness {
  readonly directory: string;
  readonly dataDir: string;
  readonly documents: DocumentService;
  readonly docId: string;
  readonly bridge: AgentBridge;
  endpoint: string;
  token: string;
  readonly changed: ChangedEvent[];
  readonly clients: LiveClient[];
}

const open: Harness[] = [];

async function startHarness(): Promise<Harness> {
  const directory = await mkdtemp(join(tmpdir(), 'siqraft-bridge-'));
  const dataDir = join(directory, 'data');
  const documents = new DocumentService({
    fs: nodeFsAdapter,
    dataDir,
    codec: { read: readCodecPart, write: writePackage },
  });
  const handle = documents.newDoc('Live package');
  const changed: ChangedEvent[] = [];
  documents.on('changed', (event) => changed.push(event));

  const bridge = new AgentBridge({ dataDir, documents });
  const endpoint = await bridge.start();
  const token = bridge.issueToken('test', handle.id);

  const harness: Harness = {
    directory,
    dataDir,
    documents,
    docId: handle.id,
    bridge,
    endpoint,
    token,
    changed,
    clients: [],
  };
  open.push(harness);
  return harness;
}

async function connectLive(harness: Harness, token = harness.token): Promise<Client> {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [CLI, 'mcp', '--live', harness.endpoint, '--token', token],
  });
  const client = new Client({ name: 'siqraft-bridge-test', version: '0.0.0' });
  await client.connect(transport);
  harness.clients.push({
    client,
    close: () => client.close(),
  });
  return client;
}

afterEach(async () => {
  while (open.length > 0) {
    const harness = open.pop();
    if (harness === undefined) {
      continue;
    }
    for (const live of harness.clients) {
      await live.close();
    }
    await harness.bridge.close();
    await harness.documents.close(harness.docId);
    await rm(harness.directory, { recursive: true, force: true });
  }
});

function textOf(result: { content: unknown }): string {
  const content = result.content as Array<{ text?: string }>;
  return content.map((item) => item.text ?? '').join('\n');
}

function structured<T>(result: { structuredContent?: unknown }): T {
  return result.structuredContent as T;
}

async function fileToolNames(harness: Harness): Promise<string[]> {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = createMcpServer(
    FileBackend.open({ file: join(harness.directory, 'file.siq'), create: true }),
  );
  await server.connect(serverTransport);
  const client = new Client({ name: 'siqraft-file-test', version: '0.0.0' });
  await client.connect(clientTransport);
  try {
    const { tools } = await client.listTools();
    return tools.map((tool) => tool.name);
  } finally {
    await client.close();
    await server.close();
  }
}

describe('agent bridge over siqraft mcp --live', () => {
  it('applies question.add through the live MCP server and reports the agent as author', async () => {
    const harness = await startHarness();
    const client = await connectLive(harness);

    const liveNames = (await client.listTools()).tools.map((tool) => tool.name);
    expect([...liveNames].sort()).toEqual([...(await fileToolNames(harness))].sort());
    expect(liveNames).toContain('save');
    expect(liveNames).not.toContain('export');
    expect(liveNames.filter((name) => name.startsWith('op_'))).toEqual([]);

    harness.bridge.beginTurn('test', 'turn-1', 'Make a round');
    await client.callTool({ name: 'round_add', arguments: { name: 'Round One' } });
    await client.callTool({
      name: 'theme_add',
      arguments: { round: 'r1', name: 'Theme A' },
    });
    const question = await client.callTool({
      name: 'question_add',
      arguments: {
        theme: 'r1.t1',
        text: 'What is 2 + 2?',
        answers: ['4'],
        price: 100,
      },
    });
    expect(question.isError).toBeUndefined();
    expect(structured<ApplyReport>(question).created).toMatchObject({ path: 'r1.t1.q1' });
    harness.bridge.endTurn('test');

    const handle = harness.documents.get(harness.docId);
    expect(handle?.doc.pkg.rounds[0]?.themes[0]?.questions[0]?.right).toEqual(['4']);
    expect(harness.changed.at(-1)).toMatchObject({
      docId: harness.docId,
      author: 'agent:test',
    });
    expect(handle?.doc.entries().map((entry) => entry.group)).toEqual([
      'turn-1',
      'turn-1',
      'turn-1',
    ]);
    expect(handle?.doc.entries()[0]?.label).toBe('Make a round');

    const tree = await client.callTool({ name: 'tree', arguments: {} });
    expect(tree.isError).toBeUndefined();
    expect((JSON.parse(textOf(tree)) as TreeNode).children[0]?.path).toBe('r1');
  });

  it('denies a foreign token and a token revoked with its session', async () => {
    const harness = await startHarness();

    // The live backend reads the snapshot while attaching, so a bad token
    // fails before a tool can be called.
    await expect(connectLive(harness, 'foreign-token')).rejects.toThrow();

    const client = await connectLive(harness);
    const allowed = await client.callTool({ name: 'validate', arguments: {} });
    expect(allowed.isError).toBeUndefined();

    harness.bridge.revokeToken(harness.token);
    const revoked = await client.callTool({ name: 'tree', arguments: {} });
    expect(revoked.isError).toBe(true);
    expect(structured<{ error: { code: string } }>(revoked).error.code).toBe('auth.denied');
  });

  it('adds media as bytes and reports the created file', async () => {
    const harness = await startHarness();
    const client = await connectLive(harness);
    const file = join(harness.directory, 'picture.png');
    await writeFile(file, new Uint8Array([137, 80, 78, 71]));

    const added = await client.callTool({
      name: 'media_add',
      arguments: { source: file, category: 'Images', name: 'picture.png' },
    });
    expect(added.isError).toBeUndefined();
    expect(structured<ApplyReport>(added).created).toEqual({
      category: 'Images',
      name: 'picture.png',
    });

    const handle = harness.documents.get(harness.docId);
    expect(handle?.doc.pkg.media.Images.map((entry) => entry.name)).toEqual(['picture.png']);
    expect(handle?.doc.pkg.media.Images[0]?.size).toBe(4);
  });

  it('adds a 1 MiB image and a 5 MB audio from disk through the bridge', async () => {
    const harness = await startHarness();
    const client = await connectLive(harness);
    const image = Buffer.alloc(1024 * 1024, 7);
    const audio = Buffer.alloc(5 * 1024 * 1024, 9);
    const imageFile = join(harness.directory, 'big.png');
    const audioFile = join(harness.directory, 'big.mp3');
    await writeFile(imageFile, image);
    await writeFile(audioFile, audio);

    const addedImage = await client.callTool({
      name: 'media_add',
      arguments: { source: imageFile, category: 'Images', name: 'big.png' },
    });
    expect(addedImage.isError).toBeUndefined();
    expect(structured<ApplyReport>(addedImage).created).toEqual({
      category: 'Images',
      name: 'big.png',
    });

    const addedAudio = await client.callTool({
      name: 'media_add',
      arguments: { source: audioFile, category: 'Audio', name: 'big.mp3' },
    });
    expect(addedAudio.isError).toBeUndefined();

    const handle = harness.documents.get(harness.docId);
    expect(handle?.doc.pkg.media.Images[0]?.size).toBe(image.length);
    expect(handle?.doc.pkg.media.Audio[0]?.size).toBe(audio.length);
  });

  it('reports validator issues through the live validate tool', async () => {
    const harness = await startHarness();
    const client = await connectLive(harness);

    const result = await client.callTool({ name: 'validate', arguments: {} });
    expect(result.isError).toBeUndefined();
    const issues = structured<{ issues: IssueView[] }>(result).issues;
    expect(issues.map((issue) => issue.code)).toContain('package.noPlayableQuestions');
  });
});
