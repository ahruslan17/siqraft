import type { z } from 'zod';

import type { NodeId, Package } from '../model/types.js';
import type { NodeRef } from '../model/refs.js';

/** One operation invocation. `params` is validated by the operation schema. */
export interface OpCall {
  readonly op: string;
  readonly params: unknown;
}

/** Services an operation may use while staying pure with respect to the model. */
export interface OpContext {
  newId: () => NodeId;
}

export interface OpResult {
  readonly pkg: Package;
  readonly inverse: OpCall;
  readonly changed: NodeRef[];
  readonly created?: NodeRef;
}

export interface OpDef<P> {
  /** Public name such as `round.add`; internal names start with `_`. */
  readonly name: string;
  /** English, one or two sentences: used as the MCP tool description. */
  readonly description: string;
  readonly params: z.ZodType<P>;
  readonly internal?: boolean;
  /** Pure: never mutates `pkg`; throws `OpError` on invalid input. */
  readonly apply: (pkg: Package, params: P, ctx: OpContext) => OpResult;
}

export function defineOp<P>(def: OpDef<P>): OpDef<P> {
  return def;
}

export type Author = 'user' | 'cli' | `agent:${string}`;

export interface JournalEntry {
  readonly seq: number;
  readonly call: OpCall;
  readonly inverse: OpCall;
  readonly author: Author;
  readonly group: string;
  readonly changed: NodeRef[];
}

export interface Registry {
  list(opts?: { includeInternal?: boolean }): OpDef<unknown>[];
  get(name: string): OpDef<unknown> | undefined;
  /** Validates `call.params` with the op schema, then applies the op. */
  apply(pkg: Package, call: OpCall, ctx: OpContext): OpResult;
}
