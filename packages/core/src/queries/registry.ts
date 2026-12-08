import { z } from 'zod';

import type { Package } from '../model/index.js';

/** A call to a query: its public name and the raw parameters from a transport. */
export interface QueryCall {
  readonly query: string;
  readonly params: unknown;
}

/**
 * A read-only query over the package model. `params` is the public contract:
 * MCP read tools and `siqraft` commands build their schemas from it.
 */
export interface QueryDef<P, R> {
  readonly name: string;
  readonly description: string;
  readonly params: z.ZodType<P>;
  run(pkg: Package, params: P): R;
}

/** Type-erased query definition stored in a registry. */
export interface AnyQueryDef {
  readonly name: string;
  readonly description: string;
  readonly params: z.ZodType<unknown>;
  run(pkg: Package, params: unknown): unknown;
}

export type QueryErrorCode = 'query.unknown' | 'query.invalidParams' | 'node.notFound';

export class QueryError extends Error {
  readonly code: QueryErrorCode;

  constructor(code: QueryErrorCode, message: string) {
    super(message);
    this.name = 'QueryError';
    this.code = code;
  }
}

export interface QueryRegistry {
  /** All public queries in registration order. */
  list(): AnyQueryDef[];
  get(name: string): AnyQueryDef | undefined;
  /** Validates `call.params` with the query schema and runs it. */
  run(pkg: Package, call: QueryCall): unknown;
}

/** Identity helper that keeps the parameter and result types of a query definition. */
export function defineQuery<P, R>(def: QueryDef<P, R>): QueryDef<P, R> {
  return def;
}

/**
 * Widens one concrete definition to the type-erased shape used by the registry.
 * The cast in `run` is safe: `params` is only passed to `safeParse`, and `run`
 * receives its parsed output, so the runtime value matches the concrete type.
 */
export function toAnyQuery<P, R>(def: QueryDef<P, R>): AnyQueryDef {
  return {
    name: def.name,
    description: def.description,
    params: def.params,
    run: (pkg, params) => def.run(pkg, params as P),
  };
}

export function createQueryRegistry(defs: readonly AnyQueryDef[]): QueryRegistry {
  const byName = new Map(defs.map((def) => [def.name, def]));

  return {
    list: () => [...defs],
    get: (name) => byName.get(name),
    run(pkg, call) {
      const def = byName.get(call.query);
      if (def === undefined) {
        throw new QueryError('query.unknown', `Unknown query: ${call.query}`);
      }

      const parsed = def.params.safeParse(call.params);
      if (!parsed.success) {
        throw new QueryError(
          'query.invalidParams',
          `Invalid parameters for query ${call.query}: ${parsed.error.message}`,
        );
      }

      return def.run(pkg, parsed.data);
    },
  };
}
