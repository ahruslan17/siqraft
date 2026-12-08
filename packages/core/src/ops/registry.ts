import { z } from 'zod';

import { OpError } from './errors.js';
import { createBatchOp } from './batch.js';
import { internalOps } from './internal.js';
import { internalMediaOps, mediaOps } from './media/media.js';
import { packageOps } from './package/package.js';
import { questionOps } from './question/index.js';
import { structuralOps } from './structural.js';
import type { OpCall, OpContext, OpDef, OpResult, Registry } from './types.js';

// Heterogeneous registry per the C09 API: each definition has its own params type.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyOpDef = OpDef<any>;

function validationPath(error: z.ZodError): string | undefined {
  const issue = error.issues[0];
  if (issue === undefined) {
    return undefined;
  }
  return issue.path.length === 0 ? undefined : issue.path.map(String).join('.');
}

export function createRegistry(defs: AnyOpDef[]): Registry {
  const byName = new Map<string, AnyOpDef>();

  for (const def of defs) {
    if (byName.has(def.name)) {
      throw new Error(`Duplicate operation name: ${def.name}`);
    }
    byName.set(def.name, def);
  }

  return {
    list(opts) {
      return [...byName.values()].filter(
        (def) => opts?.includeInternal === true || def.internal !== true,
      );
    },

    get(name) {
      return byName.get(name);
    },

    apply(pkg, call: OpCall, ctx: OpContext): OpResult {
      const def = byName.get(call.op);
      if (def === undefined) {
        throw new OpError('op.unknown', `Unknown operation: ${call.op}`);
      }

      let params: unknown;
      try {
        params = def.params.parse(call.params);
      } catch (error) {
        if (error instanceof z.ZodError) {
          throw new OpError(
            'op.invalidParams',
            `Invalid params for ${call.op}: ${error.message}`,
            validationPath(error),
          );
        }
        throw error;
      }

      return def.apply(pkg, params, ctx);
    },
  };
}

/**
 * `batch` needs the registry it belongs to, so it is created lazily against
 * this same registry. The closure is only called during `apply`, after the
 * constant is initialized.
 */
export const coreRegistry: Registry = createRegistry([
  ...structuralOps,
  ...questionOps,
  ...mediaOps,
  ...packageOps,
  ...internalOps,
  ...internalMediaOps,
  createBatchOp(() => coreRegistry),
]);
