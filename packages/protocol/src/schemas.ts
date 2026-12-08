import {
  MEDIA_CATEGORIES,
  NodeRefSchema,
  type Author,
  type Issue,
  type JournalEntry,
  type NodeRef,
  type OpCall,
  type QueryCall,
} from '@siqraft/core';
import { z } from 'zod';

/** Non-empty document identifier. */
export const DocIdSchema = z.string().min(1);

/** Monotonic document revision, starts at 1 for the first applied operation. */
export const SeqSchema = z.number().int().nonnegative();

/** Agent session identifier (`agent:*` authors and `agent.*` methods). */
export const SessionIdSchema = z.string().min(1);

/** Media folder inside the `.siq` archive. */
export const MediaCategorySchema = z.enum(MEDIA_CATEGORIES);

/** Base64 payload of file bytes; the only transport form of binary data. */
export const Base64Schema = z.base64();

/** One operation call: `params` is validated against the operation schema. */
export const OpCallSchema: z.ZodType<OpCall> = z.strictObject({
  op: z.string().min(1),
  params: z.unknown(),
});

/** One read-only query call (C12): `params` is validated by the query schema. */
export const QueryCallSchema: z.ZodType<QueryCall> = z.strictObject({
  query: z.string().min(1),
  params: z.unknown(),
});

/** Who made a change: the user, the CLI, or an agent session. */
export const AuthorSchema: z.ZodType<Author> = z.union([
  z.literal('user'),
  z.literal('cli'),
  z.templateLiteral(['agent:', z.string()]),
]);

export const NodeRefsSchema: z.ZodType<NodeRef[]> = z.array(NodeRefSchema);

/** One journal entry as the history panel receives it (core `JournalEntry`). */
export const JournalEntrySchema: z.ZodType<JournalEntry> = z
  .strictObject({
    seq: SeqSchema,
    call: OpCallSchema,
    inverse: OpCallSchema,
    author: AuthorSchema,
    group: z.string(),
    label: z.string().optional(),
    changed: NodeRefsSchema,
  })
  .transform((value): JournalEntry => {
    const { label, ...entry } = value;
    return label === undefined ? entry : { ...entry, label };
  });

/**
 * Validator finding. The model type forbids an explicit `undefined`, so the
 * schema parses the optional `nodeId` away before returning the value.
 */
export const IssueSchema: z.ZodType<Issue> = z
  .strictObject({
    code: z.string().min(1),
    severity: z.union([z.literal('error'), z.literal('warning')]),
    path: z.string(),
    nodeId: z.string().min(1).optional(),
    params: z.record(z.string(), z.union([z.string(), z.number()])),
  })
  .transform((value): Issue =>
    value.nodeId === undefined
      ? { code: value.code, severity: value.severity, path: value.path, params: value.params }
      : {
          code: value.code,
          severity: value.severity,
          path: value.path,
          nodeId: value.nodeId,
          params: value.params,
        },
  );

/** Human text carried next to a stable error code for the UI to choose from. */
export interface RpcErrorMessages {
  readonly ru: string;
  readonly en: string;
}

export const RpcErrorMessagesSchema: z.ZodType<RpcErrorMessages> = z.strictObject({
  ru: z.string().min(1),
  en: z.string().min(1),
});

/** JSON-RPC error payload carried in `error.data`. */
export interface RpcErrorData {
  readonly code: string;
  readonly issues?: readonly Issue[] | undefined;
  readonly messages?: RpcErrorMessages | undefined;
}

export const RpcErrorDataSchema: z.ZodType<RpcErrorData> = z.strictObject({
  code: z.string().min(1),
  issues: z.array(IssueSchema).optional(),
  messages: RpcErrorMessagesSchema.optional(),
});

/** Stable error codes named by the protocol; other codes stay possible. */
export const ERROR_CODES = {
  docHasErrors: 'doc.hasErrors',
  docChangedOnDisk: 'doc.changedOnDisk',
  opInvalidParams: 'op.invalidParams',
} as const;
