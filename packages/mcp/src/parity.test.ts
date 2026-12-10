import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { commandMcpName, commandRegistry } from '@siqraft/commands';
import { z } from 'zod';
import { afterEach, describe, expect, it } from 'vitest';

import { FileBackend } from './backend.js';
import { createMcpServer } from './server.js';
import { mcpInputSchema, toolDefinitions } from './tool-definitions.js';

interface Harness {
  readonly client: Client;
  readonly server: ReturnType<typeof createMcpServer>;
  readonly directory: string;
}

const open: Harness[] = [];

async function connect(backend = openEmptyBackend()): Promise<Harness> {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = createMcpServer(backend);
  await server.connect(serverTransport);

  const client = new Client({ name: 'siqraft-parity', version: '0.0.0' });
  await client.connect(clientTransport);

  const directory = mkdtempSync(join(tmpdir(), 'siqraft-mcp-parity-'));
  const harness = { client, server, directory };
  open.push(harness);
  return harness;
}

async function listToolNames(backend = openEmptyBackend()): Promise<string[]> {
  const harness = await connect(backend);
  const { tools } = await harness.client.listTools();
  return tools.map((tool) => tool.name);
}

function openEmptyBackend(): FileBackend {
  return FileBackend.open({
    file: join(tmpdir(), `siqraft-mcp-parity-${randomUUID()}.siq`),
    create: true,
  });
}

function structured<T>(result: { structuredContent?: unknown }): T {
  return result.structuredContent as T;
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

const REGISTRY_TOOL_NAMES = commandRegistry.list().map(commandMcpName);
const EXPECTED_TOOLS = [...REGISTRY_TOOL_NAMES, 'get_guide'];

describe('MCP tool registry parity (INV-K1)', () => {
  it('exposes exactly the registry commands plus the get_guide alias', async () => {
    const names = await listToolNames();

    expect([...names].sort()).toEqual([...EXPECTED_TOOLS].sort());
    expect(new Set(names).size).toBe(names.length);
    expect(names).toContain('round_add');
    expect(names).toContain('question_set_type');
    expect(names).toContain('question_set_content');
    expect(names).toContain('package_set_credit');
    expect(names).toContain('apply');
    expect(names).toContain('get_guide');
  });

  it('publishes no op_* tool and no raw op command', async () => {
    const names = await listToolNames();
    expect(names.filter((name) => name.startsWith('op_'))).toEqual([]);
    expect(names).not.toContain('op');
  });

  it('builds one definition per tool from the registry', () => {
    const definitions = toolDefinitions();
    const names = definitions.map((definition) => definition.name);
    expect(new Set(names).size).toBe(names.length);
    for (const definition of definitions) {
      expect(commandRegistry.get(definition.source)).toBeDefined();
    }
  });

  it('advertises the JSON Schema generated from the same zod definition', async () => {
    const harness = await connect();
    const { tools } = await harness.client.listTools();
    const definitions = new Map(
      toolDefinitions().map((definition) => [definition.name, definition]),
    );

    let compared = 0;
    for (const tool of tools) {
      const definition = definitions.get(tool.name);
      expect(definition, tool.name).toBeDefined();
      if (definition === undefined) {
        continue;
      }
      expect(tool.inputSchema).toEqual(z.toJSONSchema(definition.inputSchema));
      compared += 1;
    }
    expect(compared).toBe(definitions.size);
  });

  it('shows ordered content as native items, not CLI order flags', async () => {
    const harness = await connect();
    const { tools } = await harness.client.listTools();
    const content = tools.find((tool) => tool.name === 'question_set_content');

    expect(content?.inputSchema.properties).toHaveProperty('items');
    expect(content?.inputSchema.properties).not.toHaveProperty('order');
    expect(content?.inputSchema.properties).not.toHaveProperty('itemsFile');

    const answerContent = tools.find((tool) => tool.name === 'question_set_answer_content');
    expect(answerContent?.inputSchema.properties).toHaveProperty('items');
    expect(answerContent?.inputSchema.properties).not.toHaveProperty('order');
  });

  it('publishes apply with the native steps array and no script path', async () => {
    const harness = await connect();
    const { tools } = await harness.client.listTools();
    const apply = tools.find((tool) => tool.name === 'apply');
    const properties = (apply?.inputSchema.properties ?? {}) as Record<
      string,
      { readonly type?: string }
    >;

    expect(properties).toHaveProperty('steps');
    expect(properties).not.toHaveProperty('script');
    expect(properties['steps']?.type).toBe('array');
    expect(apply?.inputSchema.required).toContain('steps');
  });

  it('keeps the order shape only in the CLI command schema', () => {
    const definition = commandRegistry.get('question set-content');
    if (definition === undefined) {
      throw new Error('question set-content is missing from the registry');
    }
    const mcp = mcpInputSchema(definition.params);
    expect(mcp.shape).toHaveProperty('items');
    expect(mcp.shape).not.toHaveProperty('order');
  });
});

describe('MCP mutation contract (INV-K2)', () => {
  it('returns id and path for every changed and created node', async () => {
    const harness = await connect();

    const round = await harness.client.callTool({
      name: 'round_add',
      arguments: { name: 'Round One' },
    });
    expect(round.isError).toBeUndefined();
    const roundBody = structured<{
      changed: Array<{ id: string; path: string }>;
      created?: { id: string; path: string };
      issues: unknown[];
    }>(round);
    expect(roundBody.changed[0]).toMatchObject({ path: 'r1' });
    expect(roundBody.changed[0]?.id).toEqual(expect.any(String));
    expect(roundBody.created).toMatchObject({ path: 'r1' });

    const theme = await harness.client.callTool({
      name: 'theme_add',
      arguments: { round: 'r1', name: 'Theme A' },
    });
    expect(theme.isError).toBeUndefined();

    const question = await harness.client.callTool({
      name: 'question_add',
      arguments: { theme: 'r1.t1', text: 'What is 2 + 2?', answers: ['4'], price: 100 },
    });
    expect(question.isError).toBeUndefined();
    const questionBody = structured<{ created: { id: string; path: string } }>(question);
    expect(questionBody.created).toMatchObject({ path: 'r1.t1.q1' });
    expect(questionBody.created.id).toEqual(expect.any(String));
  });

  it('returns command errors with code, message, hint and see', async () => {
    const harness = await connect();
    const result = await harness.client.callTool({
      name: 'question_add',
      arguments: { theme: 'r1.t9', text: 'x' },
    });

    expect(result.isError).toBe(true);
    const error = structured<{
      error: { code: string; message: string; hint: string; see: string };
    }>(result).error;
    expect(error.code).toBe('node.notFound');
    expect(error.message).toContain('r1.t9');
    expect(error.hint.length).toBeGreaterThan(0);
    expect(error.see.length).toBeGreaterThan(0);
  });
});
