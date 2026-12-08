import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { describe, expect, it } from 'vitest';

import { FileBackend, type McpBackend } from './backend.js';
import { createMcpServer } from './server.js';

/** The guide shipped as the `siqraft://guide` resource and read by agents. */
const GUIDE = readFileSync(new URL('./guide.md', import.meta.url), 'utf8');

/**
 * A tool mention in the guide: every `op_*` operation and every `get_*` or
 * `query_*` query. Placeholders such as `op_<operation>` and `op_*` contain no
 * identifier characters after the prefix, so they do not match.
 */
const TOOL_MENTION = /\b(?:op|query|get)_[A-Za-z0-9_]+/g;

function toolMentions(text: string): string[] {
  return [...new Set(text.match(TOOL_MENTION) ?? [])];
}

function openEmptyBackend(): McpBackend {
  return FileBackend.open({
    file: join(tmpdir(), `siqraft-mcp-guide-${randomUUID()}.siq`),
    create: true,
  });
}

/** Tool names of the file-backed server, as an agent sees them over MCP. */
async function registeredToolNames(): Promise<Set<string>> {
  const server = createMcpServer(openEmptyBackend());
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);

  const client = new Client({ name: 'siqraft-mcp-guide', version: '0.0.0' });
  await client.connect(clientTransport);

  try {
    const { tools } = await client.listTools();
    return new Set(tools.map((tool) => tool.name));
  } finally {
    await client.close();
    await server.close();
  }
}

describe('MCP guide', () => {
  it('mentions only tools the file server registers', async () => {
    const registered = await registeredToolNames();
    const unknown = toolMentions(GUIDE).filter((name) => !registered.has(name));

    expect(unknown).toEqual([]);
  });

  it('still names real operations and queries, not only placeholders', () => {
    const mentions = toolMentions(GUIDE);

    expect(mentions.length).toBeGreaterThan(10);
    expect(mentions).toContain('op_question_setPrice');
    expect(mentions).toContain('get_tree');
  });
});
