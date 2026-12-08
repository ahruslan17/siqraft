import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';

import { FileBackend } from './backend.js';
import { createMcpServer } from './server.js';

export interface ServeFileOptions {
  readonly file: string;
  /** Create an empty in-memory package when the file is missing. */
  readonly create?: boolean;
}

/**
 * Runs the file-backed MCP server over stdio. The document is read once at
 * start and written only through the `save` tool.
 */
export async function serveFileMcp(options: ServeFileOptions): Promise<void> {
  const backend = FileBackend.open(options);
  const server = createMcpServer(backend);
  await server.connect(new StdioServerTransport());
}
