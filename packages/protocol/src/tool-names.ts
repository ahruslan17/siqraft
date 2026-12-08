/**
 * MCP operation tool names are the registry name with `.` replaced by `_` and
 * an `op_` prefix (`question.add` → `op_question_add`). The chat panel needs
 * the reverse direction so a tool card shows the operation the editor knows.
 *
 * `@siqraft/mcp` builds the forward names in `tool-definitions.ts`; the browser
 * may depend on protocol only, so the shared wire rule lives here.
 */
export const OP_TOOL_PREFIX = 'op_';

/** Registry operation name → MCP tool name. */
export function opToolName(opName: string): string {
  return `${OP_TOOL_PREFIX}${opName.replaceAll('.', '_')}`;
}

/** MCP tool name → registry operation name; other tool names pass through. */
export function opNameFromToolName(toolName: string): string {
  if (!toolName.startsWith(OP_TOOL_PREFIX)) {
    return toolName;
  }
  return toolName.slice(OP_TOOL_PREFIX.length).replaceAll('_', '.');
}
