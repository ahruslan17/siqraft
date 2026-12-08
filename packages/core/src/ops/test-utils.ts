import type { Package } from '../model/types.js';
import { coreRegistry } from './registry.js';
import type { OpContext, OpResult } from './types.js';

/** Context with ids far above the fixture range, so generated nodes stay unique. */
export function createOpContext(start = 1000): OpContext {
  let counter = start;
  return {
    newId: () => {
      counter += 1;
      return `n${counter}`;
    },
  };
}

export function applyOp(
  pkg: Package,
  op: string,
  params: unknown,
  ctx: OpContext = createOpContext(),
): OpResult {
  return coreRegistry.apply(pkg, { op, params }, ctx);
}

/** Reads the created node id from a result; add ops always return an id ref. */
export function createdNodeId(result: OpResult): string {
  if (result.created === undefined || !('id' in result.created)) {
    throw new Error('Operation did not return a created node id');
  }
  return result.created.id;
}

/** Freezes the whole model so accidental mutation throws in strict mode tests. */
export function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) {
      deepFreeze(child);
    }
    Object.freeze(value);
  }
  return value;
}
