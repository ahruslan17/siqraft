/**
 * Minimal stdio MCP server for the fake ACP agent tests (ticket A01). Exposes a
 * single `echo` tool that returns `echo:<text>`.
 */
import { McpServer } from '@modelcontextprotocol/server';
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import * as z from 'zod/v4';

const server = new McpServer({ name: 'fake-mcp-server', version: '0.0.0' });

server.registerTool(
  'echo',
  {
    description: 'Echo the given text back',
    inputSchema: z.object({ text: z.string() }),
  },
  ({ text }) => ({ content: [{ type: 'text', text: `echo:${text}` }] }),
);

await server.connect(new StdioServerTransport());
