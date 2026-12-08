import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { afterEach, describe, expect, it } from 'vitest';

import { FileBackend } from './backend.js';
import { GUIDE_HINT, PROMPT_NAMES } from './prompts.js';
import { createMcpServer } from './server.js';

interface Harness {
  readonly client: Client;
  readonly server: ReturnType<typeof createMcpServer>;
}

const open: Harness[] = [];

async function connect(): Promise<Harness> {
  const backend = FileBackend.open({
    file: join(tmpdir(), `siqraft-mcp-prompts-${randomUUID()}.siq`),
    create: true,
  });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = createMcpServer(backend);
  await server.connect(serverTransport);

  const client = new Client({ name: 'siqraft-mcp-prompts', version: '0.0.0' });
  await client.connect(clientTransport);

  const harness = { client, server };
  open.push(harness);
  return harness;
}

function textOf(message: { readonly content: unknown }): string {
  const content = message.content as { readonly type?: unknown; readonly text?: unknown };
  return content.type === 'text' && typeof content.text === 'string' ? content.text : '';
}

afterEach(async () => {
  while (open.length > 0) {
    const harness = open.pop();
    if (harness === undefined) {
      continue;
    }
    await harness.client.close();
    await harness.server.close();
  }
});

describe('MCP prompts', () => {
  it('lists the same five tasks as the web quick tasks', async () => {
    const harness = await connect();
    const { prompts } = await harness.client.listPrompts();

    expect(prompts.map((prompt) => prompt.name).sort()).toEqual([...PROMPT_NAMES].sort());
  });

  it('passes a node and theme into the generated task', async () => {
    const harness = await connect();

    const theme = await harness.client.getPrompt({
      name: 'generate_theme',
      arguments: { theme: 'Space', node: 'r1.t2', questions: 'three' },
    });
    const themeText = textOf(theme.messages[0] ?? { content: {} });
    expect(themeText).toContain('"Space"');
    expect(themeText).toContain('r1.t2');
    expect(themeText).toContain('three');
    expect(themeText).toContain(GUIDE_HINT);

    const facts = await harness.client.getPrompt({
      name: 'check_facts',
      arguments: { node: 'r1.t1' },
    });
    expect(textOf(facts.messages[0] ?? { content: {} })).toContain('r1.t1');
  });

  it('keeps the package scope when no node is given', async () => {
    const harness = await connect();
    const duplicates = await harness.client.getPrompt({
      name: 'find_duplicates',
      arguments: {},
    });
    expect(textOf(duplicates.messages[0] ?? { content: {} })).toContain('the open package');
  });
});
