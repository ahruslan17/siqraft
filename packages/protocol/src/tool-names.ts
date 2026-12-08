/**
 * The Siqraft MCP server exposes one tool per editor command (K07), named like
 * `question_add` or `get_guide`. Clients that host several MCP servers put the
 * server name in front of the tool name: OpenCode shows `siqraft_question_add`,
 * other clients use the `mcp__siqraft__question_add` form.
 *
 * The chat card shows the command itself, so the browser needs the reverse of
 * that prefixing. There is no command list here: the web package may depend on
 * protocol only (depcruise), and an unknown tool name is still useful as-is.
 */
const FLAT_SERVER_PREFIX = 'siqraft_';
const MCP_SERVER_PREFIX = 'mcp__';

/**
 * Removes the hosting server prefix from a tool name:
 * `siqraft_question_add` and `mcp__siqraft__question_add` both become
 * `question_add`; names without a server prefix pass through.
 */
export function commandNameFromToolName(toolName: string): string {
  if (toolName.startsWith(FLAT_SERVER_PREFIX)) {
    return toolName.slice(FLAT_SERVER_PREFIX.length);
  }
  if (toolName.startsWith(MCP_SERVER_PREFIX)) {
    const separator = toolName.indexOf('__', MCP_SERVER_PREFIX.length);
    if (separator !== -1) {
      return toolName.slice(separator + 2);
    }
  }
  return toolName;
}
