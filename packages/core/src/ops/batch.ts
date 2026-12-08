import { z } from 'zod';

import type { NodeRef } from '../model/refs.js';
import { defineOp, type OpCall, type OpDef, type Registry } from './types.js';

const OpCallSchema: z.ZodType<OpCall> = z.strictObject({
  op: z.string().min(1),
  params: z.unknown(),
});

const BatchParams = z.strictObject({ ops: z.array(OpCallSchema) });

/**
 * Factory because `batch` applies its inner calls through the same registry it
 * belongs to. The registry is resolved lazily, so there is no import cycle.
 */
export function createBatchOp(getRegistry: () => Registry): OpDef<z.infer<typeof BatchParams>> {
  return defineOp({
    name: 'batch',
    description:
      'Apply several operations in order as one atomic call. If any inner operation fails, ' +
      'the model is unchanged.',
    params: BatchParams,
    apply(pkg, params, ctx) {
      let current = pkg;
      const inverses: OpCall[] = [];
      const changed: NodeRef[] = [];

      for (const call of params.ops) {
        const result = getRegistry().apply(current, call, ctx);
        current = result.pkg;
        inverses.push(result.inverse);
        changed.push(...result.changed);
      }

      inverses.reverse();
      return {
        pkg: current,
        inverse: { op: 'batch', params: { ops: inverses } },
        changed,
      };
    },
  });
}
