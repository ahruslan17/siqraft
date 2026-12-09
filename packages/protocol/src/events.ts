import { z } from 'zod';
import { NodeRefSchema } from '@siqraft/core';

import { AgentModelsSchema, PermissionOptionSchema, SessionUpdateSchema } from './agent.js';
import { AuthorSchema, DocIdSchema, SeqSchema, SessionIdSchema } from './schemas.js';

/** Shared table row: a server → UI notification has parameters only. */
export interface EventDef {
  readonly params: z.ZodType;
}

/** Notifications pushed by the server (JSON-RPC without `id`). */
export const EVENTS = {
  'doc.changed': {
    params: z.strictObject({
      docId: DocIdSchema,
      seq: SeqSchema,
      changed: z.array(NodeRefSchema),
      author: AuthorSchema,
    }),
  },
  'doc.saved': {
    params: z.strictObject({
      docId: DocIdSchema,
      path: z.string().min(1),
      /** X21: `true` when the server saved the package on its own. */
      auto: z.boolean(),
      /** Time of the write, ISO 8601, shown as «Сохранено · чч:мм». */
      at: z.string().min(1),
    }),
  },
  /**
   * X21 autosave status of one document. Only documents with a path produce
   * this event; a pathless document keeps its changes in the recovery journal.
   * `paused` means the file changed on disk (INV-F10) and autosave will not
   * overwrite it silently.
   */
  'doc.autosave': {
    params: z.strictObject({
      docId: DocIdSchema,
      status: z.enum(['saving', 'saved', 'paused', 'error']),
      /** Last successful write time, ISO 8601. */
      at: z.string().min(1).optional(),
      /** `true` when the written package still has validator errors (X21). */
      errors: z.boolean().optional(),
      /** Save failure text; never contains a path to secrets (INV-A1). */
      message: z.string().min(1).optional(),
    }),
  },
  'agent.update': {
    params: z.strictObject({
      sessionId: SessionIdSchema,
      update: SessionUpdateSchema,
    }),
  },
  'agent.permission': {
    params: z.strictObject({
      sessionId: SessionIdSchema,
      requestId: z.string().min(1),
      toolCall: z.unknown(),
      options: z.array(PermissionOptionSchema),
    }),
  },
  'agent.models': {
    params: AgentModelsSchema,
  },
} as const satisfies Record<string, EventDef>;

export type EventName = keyof typeof EVENTS;

export type EventParams<E extends EventName> = z.output<(typeof EVENTS)[E]['params']>;

/** Handlers a backend must be able to register, one per event. */
export type EventHandlers = {
  readonly [E in EventName]: (params: EventParams<E>) => void;
};
