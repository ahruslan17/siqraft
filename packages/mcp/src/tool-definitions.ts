import {
  coreQueries,
  coreRegistry,
  OpError,
  type AnyQueryDef,
  type OpCall,
  type OpDef,
} from '@siqraft/core';
import { z } from 'zod';

/** The only operation whose wire parameters differ from its model parameters. */
export const MEDIA_ADD_OP = 'media.add';

/** Public query names are stable; `search` deliberately has no `get_` prefix. */
const QUERY_TOOL_NAMES: Readonly<Record<string, string>> = {
  'package.info': 'get_package_info',
  tree: 'get_tree',
  'node.get': 'get_node',
  search: 'search',
  'media.list': 'get_media',
  stats: 'get_stats',
};

/** Kind of work a definition performs; A02 reuses both lists for the live backend. */
export type ToolKind = 'op' | 'query';

/**
 * One MCP tool derived from the core registries. Definitions carry no transport
 * state and no file system access: file and live backends share them.
 */
export interface ToolDefinition {
  /** MCP tool name such as `op_question_add` or `get_tree`. */
  readonly name: string;
  readonly description: string;
  readonly kind: ToolKind;
  /** Registry name the definition was built from, such as `question.add`. */
  readonly source: string;
  readonly inputSchema: z.ZodObject<z.ZodRawShape>;
}

/** `question.add` becomes `op_question_add` (dots become underscores). */
export function opToolName(opName: string): string {
  return `op_${opName.replaceAll('.', '_')}`;
}

/** Query names follow the explicit table in the ticket; unknown ones get a `get_` prefix. */
export function queryToolName(queryName: string): string {
  return QUERY_TOOL_NAMES[queryName] ?? `get_${queryName.replaceAll('.', '_')}`;
}

/**
 * `media.add` accepts a path on the wire instead of bytes. The schema is the op
 * schema with `data` replaced by `path`; `withMediaFile` substitutes the bytes
 * later, in the backend that owns the file system. The runtime schemas are
 * always strict objects, so the assertion is used only to reach `omit`.
 */
function inputSchemaForOp(def: OpDef<unknown>): z.ZodObject<z.ZodRawShape> {
  const object = def.params as z.ZodObject<z.ZodRawShape>;
  if (def.name !== MEDIA_ADD_OP) {
    return object;
  }
  return object.omit({ data: true }).extend({
    /** Path to the media file in the agent's working folder. */
    path: z.string().min(1),
  });
}

export function opToolDefinition(def: OpDef<unknown>): ToolDefinition {
  return {
    name: opToolName(def.name),
    description: `${def.description} Changes the open package.`,
    kind: 'op',
    source: def.name,
    inputSchema: inputSchemaForOp(def),
  };
}

export function queryToolDefinition(def: AnyQueryDef): ToolDefinition {
  return {
    name: queryToolName(def.name),
    description: def.description,
    kind: 'query',
    source: def.name,
    inputSchema: def.params as z.ZodObject<z.ZodRawShape>,
  };
}

/** Public operations of the core registry, without internal ones. */
export function opToolDefinitions(): ToolDefinition[] {
  return coreRegistry.list().map(opToolDefinition);
}

/** Every public read-only query of the core registry. */
export function queryToolDefinitions(): ToolDefinition[] {
  return coreQueries.list().map(queryToolDefinition);
}

/**
 * Resolves the `path` of a `media.add` call into bytes. Other calls pass
 * through untouched. A missing path is a business error, not a protocol error.
 */
export function withMediaFile(call: OpCall, readFile: (path: string) => Uint8Array): OpCall {
  if (call.op !== MEDIA_ADD_OP) {
    return call;
  }

  const params = call.params;
  if (typeof params !== 'object' || params === null) {
    return call;
  }

  const record = params as Record<string, unknown>;
  const mediaPath = record['path'];
  if (typeof mediaPath !== 'string' || mediaPath === '') {
    throw new OpError(`${MEDIA_ADD_OP}.path`, 'media.add requires a non-empty `path`');
  }

  const next: Record<string, unknown> = { ...record };
  delete next['path'];
  next['data'] = readFile(mediaPath);
  return { op: call.op, params: next };
}
