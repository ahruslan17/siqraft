import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import { LiveCommandBackend } from '@siqraft/commands';

import { createMcpServer } from './server.js';

/** Kept as the MCP type name; the implementation lives in `@siqraft/commands`. */
export { LiveCommandBackend as LiveBackend } from '@siqraft/commands';

export interface LiveBackendOptions {
  /** Unix socket path or Windows named pipe created by the server bridge. */
  readonly endpoint: string;
  /** One-time token bound to the agent session that owns this MCP process. */
  readonly token: string;
}

export type ServeLiveOptions = LiveBackendOptions;

/**
 * Runs the MCP server over stdio, backed by the document open in the app.
 * `save` goes through the same command as in file mode and asks the user for
 * permission through the bridge (INV-A6).
 */
export async function serveLiveMcp(options: ServeLiveOptions): Promise<void> {
  const backend = await LiveCommandBackend.open({
    endpoint: options.endpoint,
    token: options.token,
  });
  const server = createMcpServer(backend);
  await server.connect(new StdioServerTransport());
}
