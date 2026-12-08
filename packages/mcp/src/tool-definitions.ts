import {
  commandCliName,
  commandMcpName,
  commandRegistry,
  type CommandDefinition,
  type CommandRegistry,
} from '@siqraft/commands';
import { z } from 'zod';

/** The agent prompt names this alias; it returns exactly the `guide` text. */
export const GUIDE_TOOL = 'get_guide';

/**
 * One MCP tool built from the shared command registry (K07). There is no
 * per-command MCP code: the name, summary, example and zod schema all come
 * from the `CommandDefinition`.
 */
export interface ToolDefinition {
  /** MCP tool name such as `question_set_type` or `get_guide`. */
  readonly name: string;
  readonly description: string;
  /** CLI name the definition was built from, such as `question set-type`. */
  readonly source: string;
  readonly inputSchema: z.ZodObject<z.ZodRawShape>;
  readonly definition: CommandDefinition<unknown>;
}

function isObjectSchema(params: z.ZodType<unknown>): params is z.ZodObject<z.ZodRawShape> {
  return params instanceof z.ZodObject;
}

/**
 * Ordered CLI flags (`order: [{flag, value}]`) are a command-line artifact
 * (K03). MCP clients get the native `items` form instead: the command already
 * accepts both shapes, so only the advertised schema changes. No command is
 * named here, so every current and future ordered command is handled.
 */
export function mcpInputSchema(params: z.ZodType<unknown>): z.ZodObject<z.ZodRawShape> {
  if (!isObjectSchema(params)) {
    // Every command declares a strict object schema; keep the cast local.
    return params as z.ZodObject<z.ZodRawShape>;
  }
  if (!('order' in params.shape)) {
    return params;
  }
  const rest = Object.fromEntries(
    Object.entries(params.shape).filter(([key]) => key !== 'order' && key !== 'itemsFile'),
  ) as z.ZodRawShape;
  return z.strictObject(rest);
}

/** Summary plus the first runnable example, as the ticket requires. */
export function toolDescription(definition: CommandDefinition<unknown>): string {
  const example = definition.examples[0];
  if (example === undefined) {
    return definition.summary;
  }
  return `${definition.summary}\n\nExample: ${example.cli}`;
}

export function toolDefinition(definition: CommandDefinition<unknown>): ToolDefinition {
  return {
    name: commandMcpName(definition),
    description: toolDescription(definition),
    source: commandCliName(definition),
    inputSchema: mcpInputSchema(definition.params),
    definition,
  };
}

/**
 * The `get_guide` alias shares the `guide` command's schema and text but uses
 * the name already present in agent prompts.
 */
function guideAlias(guide: CommandDefinition<unknown>): ToolDefinition {
  return {
    name: GUIDE_TOOL,
    description: toolDescription(guide),
    source: commandCliName(guide),
    inputSchema: mcpInputSchema(guide.params),
    definition: guide,
  };
}

/**
 * Every registry command is one MCP tool. The raw `op` command is not in the
 * registry at all (it stays CLI-only). `get_guide` is an explicit alias.
 */
export function toolDefinitions(registry: CommandRegistry = commandRegistry): ToolDefinition[] {
  const definitions = registry.list().map(toolDefinition);
  const guide = registry.get('guide');
  return guide === undefined ? definitions : [...definitions, guideAlias(guide)];
}
