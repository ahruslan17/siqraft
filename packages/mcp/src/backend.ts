/**
 * MCP now runs the shared command registry over a `CommandBackend` (K07).
 * This module keeps the old MCP import path stable for consumers that still
 * import the backend types from `@siqraft/mcp`.
 */
export {
  FileBackend,
  type ApplyReport,
  type CommandBackend,
  type CommandBackend as McpBackend,
  type HistoryReport,
  type SaveReport,
} from '@siqraft/commands';
