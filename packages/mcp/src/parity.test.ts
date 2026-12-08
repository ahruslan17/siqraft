import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { coreQueries, coreRegistry } from '@siqraft/core';
import { z } from 'zod';
import { afterEach, describe, expect, it } from 'vitest';

import { FileBackend, type McpBackend } from './backend.js';
import { createMcpServer } from './server.js';
import {
  MEDIA_ADD_OP,
  opToolDefinitions,
  opToolName,
  queryToolDefinitions,
  queryToolName,
} from './tool-definitions.js';

interface Harness {
  readonly client: Client;
  readonly server: ReturnType<typeof createMcpServer>;
  readonly directory: string;
}

const open: Harness[] = [];

/**
 * Tools a live backend must not expose (`INV-A6`). A02 adds the live
 * transport; until then parity is checked over a backend without `save`.
 * `export` is listed for the same reason: it will never write to disk.
 */
const LIVE_EXCLUDED_TOOLS: ReadonlySet<string> = new Set(['save', 'export']);

async function connect(backend: McpBackend): Promise<Harness> {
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

async function listToolNames(backend: McpBackend): Promise<string[]> {
  const harness = await connect(backend);
  const { tools } = await harness.client.listTools();
  return tools.map((tool) => tool.name);
}

function openEmptyBackend(): McpBackend {
  // The backend only stores the path until `save` runs, so no directory is needed.
  return FileBackend.open({
    file: join(tmpdir(), `siqraft-mcp-parity-${randomUUID()}.siq`),
    create: true,
  });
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

describe('MCP tool registry parity', () => {
  it('exposes every public op and query, plus validate and save', async () => {
    const backend = openEmptyBackend();
    const names = await listToolNames(backend);

    const expected = [
      ...coreRegistry.list().map((def) => opToolName(def.name)),
      ...coreQueries.list().map((def) => queryToolName(def.name)),
      'validate',
      'get_guide',
      'save',
    ];

    expect([...names].sort()).toEqual([...expected].sort());
    expect(new Set(names).size).toBe(names.length);
  });

  it('maps every registry entry to exactly one tool name', () => {
    const definitions = [...opToolDefinitions(), ...queryToolDefinitions()];
    const names = definitions.map((definition) => definition.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toContain(opToolName(MEDIA_ADD_OP));
  });

  it('advertises the JSON Schema generated from the same zod definition', async () => {
    const backend = openEmptyBackend();
    const harness = await connect(backend);
    const { tools } = await harness.client.listTools();
    const definitions = new Map(
      [...opToolDefinitions(), ...queryToolDefinitions()].map((definition) => [
        definition.name,
        definition,
      ]),
    );

    let compared = 0;
    for (const tool of tools) {
      const definition = definitions.get(tool.name);
      if (definition === undefined) {
        continue;
      }
      expect(tool.inputSchema).toEqual(z.toJSONSchema(definition.inputSchema));
      compared += 1;
    }
    expect(compared).toBe(definitions.size);

    const validate = tools.find((tool) => tool.name === 'validate');
    expect(validate?.inputSchema).toEqual(z.toJSONSchema(z.strictObject({})));

    const guide = tools.find((tool) => tool.name === 'get_guide');
    expect(guide?.inputSchema).toEqual(z.toJSONSchema(z.strictObject({})));

    const save = tools.find((tool) => tool.name === 'save');
    expect(save?.inputSchema).toEqual(
      z.toJSONSchema(z.strictObject({ force: z.boolean().optional() })),
    );
  });

  it('passes media.add as a path, not as inline bytes', async () => {
    const backend = openEmptyBackend();
    const harness = await connect(backend);
    const { tools } = await harness.client.listTools();

    const media = tools.find((tool) => tool.name === opToolName(MEDIA_ADD_OP));
    expect(media?.inputSchema.properties).toHaveProperty('path');
    expect(media?.inputSchema.properties).not.toHaveProperty('data');
  });
});

describe('MCP live tool parity', () => {
  it('keeps every op, query and validate when the backend cannot write', async () => {
    const backend: McpBackend = {
      apply: () => ({ changed: [], issues: [] }),
      query: () => ({}),
      validate: () => [],
      snapshotInfo: () => ({ path: 'memory', name: 'memory', seq: 0, savedSeq: 0, dirty: false }),
    };
    const live = await listToolNames(backend);

    const expectedLive = [
      ...coreRegistry.list().map((def) => opToolName(def.name)),
      ...coreQueries.list().map((def) => queryToolName(def.name)),
      'validate',
      'get_guide',
    ];
    expect([...live].sort()).toEqual([...expectedLive].sort());
    expect(live).not.toContain('save');
    expect(live).not.toContain('export');
  });

  it('defines the live set as the file set minus save and export', async () => {
    const fileBackend = openEmptyBackend();
    const file = await listToolNames(fileBackend);
    expect(file).toContain('save');

    const live = file.filter((name) => !LIVE_EXCLUDED_TOOLS.has(name));
    expect(live).not.toContain('save');
    expect(live).not.toContain('export');

    // L03 has no export tool yet; A02 must keep this true when it adds one.
    expect(file).not.toContain('export');
  });
});
