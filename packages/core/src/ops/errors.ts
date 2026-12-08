/**
 * Error thrown by registry and operations. `code` is a public contract: CLI,
 * server and MCP clients switch on it, so new codes must be documented.
 */
export class OpError extends Error {
  readonly code: string;
  readonly path?: string;

  constructor(code: string, message: string, path?: string) {
    super(message);
    this.name = 'OpError';
    this.code = code;
    if (path !== undefined) {
      this.path = path;
    }
  }
}
