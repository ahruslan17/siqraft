import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { describe, expect, it } from 'vitest';

import { FileBackend } from './backend.js';
import { GUIDE_TEXT } from './guide.js';
import { PROMPT_NAMES } from './prompts.js';
import { createMcpServer } from './server.js';

/** The guide shipped as the `siqraft://guide` resource and read by agents. */
const GUIDE = GUIDE_TEXT;

/** Command tool names use at least one underscore; placeholders do not. */
const TOOL_MENTION = /\b[a-z][a-z0-9]*_[a-z0-9_]+\b/g;

function toolMentions(text: string): string[] {
  return [...new Set(text.match(TOOL_MENTION) ?? [])];
}

function openEmptyBackend(): FileBackend {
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
    // The guide also names prompts and describes the naming rule itself.
    const notTools = new Set<string>([...PROMPT_NAMES, 'snake_case']);
    const unknown = toolMentions(GUIDE).filter(
      (name) => !registered.has(name) && !notTools.has(name),
    );

    expect(unknown).toEqual([]);
  });

  it('names the new command tools, not the removed op_* tools', () => {
    const mentions = toolMentions(GUIDE);

    expect(mentions.length).toBeGreaterThan(10);
    expect(mentions).toContain('question_set_type');
    expect(mentions).toContain('question_set_content');
    expect(mentions).toContain('get_guide');
    expect(mentions.filter((name) => name.startsWith('op_'))).toEqual([]);
  });
});
