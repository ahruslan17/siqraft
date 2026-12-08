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
    params: z.strictObject({ docId: DocIdSchema, path: z.string().min(1) }),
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
