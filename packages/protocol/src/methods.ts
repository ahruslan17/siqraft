import { z } from 'zod';
import { NodeRefSchema } from '@siqraft/core';

import {
  AgentAttachmentSchema,
  ContentBlockSchema,
  PermissionOutcomeSchema,
  StopReasonSchema,
} from './agent.js';
import { OpenedDocumentSchema, SnapshotSchema } from './package-json.js';
import { OpenCodeModelsSchema, SettingsViewSchema } from './settings.js';
import {
  Base64Schema,
  DocIdSchema,
  IssueSchema,
  JournalEntrySchema,
  MediaCategorySchema,
  OpCallSchema,
  QueryCallSchema,
  SeqSchema,
  SessionIdSchema,
} from './schemas.js';

/** Shared table row: request parameters and result schemas for one method. */
export interface MethodDef {
  readonly params: z.ZodType;
  readonly result: z.ZodType;
}

const DocRef = z.strictObject({ docId: DocIdSchema });

/**
 * One unapplied recovery journal (X20b): a document the server can reopen
 * after a crash. Journals of documents that are open right now are not listed.
 */
export const RecoveryInfoSchema = z.strictObject({
  docId: DocIdSchema,
  name: z.string(),
  path: z.string().min(1).optional(),
  ops: z.number().int().nonnegative(),
  /** Journal modification time, ISO 8601. */
  updatedAt: z.string().min(1),
});

/**
 * X38: one past agent session of a package, as `agent.sessions` lists it. The
 * id is the Siqraft UUID that `agent.load` takes back.
 */
export const AgentSessionSummarySchema = z.strictObject({
  sessionId: SessionIdSchema,
  /** First prompt text; empty until the first prompt. */
  title: z.string(),
  /** Package name at the time of the last turn. */
  name: z.string(),
  /** Last turn or start, ISO 8601. */
  updatedAt: z.string().min(1),
});

/**
 * Package nodes the user points the agent at (A08). The server turns them into
 * a text resource block with breadcrumbs, ids and a brief package tree.
 */
export const AgentPromptContextSchema = z.strictObject({
  selected: NodeRefSchema.optional(),
  mentions: z.array(NodeRefSchema).optional(),
});

/**
 * Backend API. Every entry is a JSON-RPC method; parameters and results are
 * validated with the schemas below. Error results travel as JSON-RPC `error`
 * with `RpcErrorData`, so no method defines an error variant here.
 */
export const METHODS = {
  'doc.new': {
    params: z.strictObject({ name: z.string().optional(), language: z.string().optional() }),
    result: OpenedDocumentSchema,
  },
  'doc.open': {
    params: z.union([
      z.strictObject({ path: z.string().min(1) }),
      z.strictObject({ bytes: Base64Schema, name: z.string().min(1) }),
    ]),
    result: z.strictObject({
      docId: DocIdSchema,
      snapshot: SnapshotSchema,
      warnings: z.array(IssueSchema),
    }),
  },
  'doc.save': {
    params: z.strictObject({
      docId: DocIdSchema,
      path: z.string().min(1).optional(),
      force: z.boolean().optional(),
    }),
    result: z.strictObject({
      path: z.string().min(1),
      // Remote clients already have the file on disk; only InProcess needs bytes.
      bytes: Base64Schema.optional(),
      issues: z.array(IssueSchema),
    }),
  },
  'doc.close': {
    params: DocRef,
    result: z.strictObject({}),
  },
  'doc.snapshot': {
    params: DocRef,
    result: SnapshotSchema,
  },
  'doc.apply': {
    params: z.strictObject({
      docId: DocIdSchema,
      call: OpCallSchema,
      group: z.string().min(1).optional(),
    }),
    result: z.strictObject({
      seq: SeqSchema,
      changed: z.array(NodeRefSchema),
      created: NodeRefSchema.optional(),
    }),
  },
  'doc.undo': {
    params: DocRef,
    result: z.union([z.strictObject({ seq: SeqSchema }), z.null()]),
  },
  'doc.redo': {
    params: DocRef,
    result: z.union([z.strictObject({ seq: SeqSchema }), z.null()]),
  },
  'doc.revertGroup': {
    params: z.strictObject({ docId: DocIdSchema, group: z.string().min(1) }),
    result: z.strictObject({ seq: SeqSchema }),
  },
  'doc.history': {
    params: DocRef,
    result: z.array(JournalEntrySchema),
  },
  'doc.list': {
    params: z.strictObject({}),
    result: z.strictObject({
      docs: z.array(
        z.strictObject({
          docId: DocIdSchema,
          name: z.string(),
          path: z.string().min(1).optional(),
          dirty: z.boolean(),
        }),
      ),
    }),
  },
  // X20b: crash recovery journals, listed for the UI banner and reopened on
  // demand. A journal whose source file changed after the crash is reported as
  // `recovery.sourceChanged`; `overwrite` replays it over the current file.
  'doc.recoveries': {
    params: z.strictObject({}),
    result: z.strictObject({ recoveries: z.array(RecoveryInfoSchema) }),
  },
  'doc.recover': {
    params: z.strictObject({
      docId: DocIdSchema,
      overwrite: z.boolean().optional(),
    }),
    result: z.strictObject({
      docId: DocIdSchema,
      snapshot: SnapshotSchema,
      warnings: z.array(IssueSchema),
      replayed: z.number().int().nonnegative(),
      path: z.string().min(1).optional(),
    }),
  },
  'doc.discardRecovery': {
    params: DocRef,
    result: z.strictObject({}),
  },
  'doc.query': {
    params: z.strictObject({ docId: DocIdSchema, call: QueryCallSchema }),
    result: z.unknown(),
  },
  'doc.validate': {
    params: DocRef,
    result: z.array(IssueSchema),
  },
  'media.get': {
    params: z.strictObject({
      docId: DocIdSchema,
      category: MediaCategorySchema,
      name: z.string().min(1),
    }),
    result: z.strictObject({ mime: z.string().min(1), base64: Base64Schema }),
  },
  'media.add': {
    params: z.strictObject({
      docId: DocIdSchema,
      category: MediaCategorySchema,
      name: z.string().min(1),
      base64: Base64Schema,
    }),
    result: z.strictObject({ name: z.string().min(1) }),
  },

  // Model connection settings and secrets (H02). Keys travel only into the
  // SecretStore; every result carries `hasKey`/`persisted` instead (INV-A1).
  'settings.get': {
    params: z.strictObject({}),
    result: SettingsViewSchema,
  },
  'settings.setOpenCode': {
    params: z.strictObject({ apiKey: z.string().min(1).nullable() }),
    result: z.strictObject({
      settings: SettingsViewSchema,
      opencode: OpenCodeModelsSchema.optional(),
    }),
  },
  'settings.setCustom': {
    params: z.strictObject({ baseURL: z.string().min(1), apiKey: z.string().nullable() }),
    result: z.strictObject({
      settings: SettingsViewSchema,
      models: z.array(z.string()),
    }),
  },
  'settings.setDefaultModel': {
    params: z.strictObject({ model: z.string().min(1) }),
    result: z.strictObject({ settings: SettingsViewSchema }),
  },
  /** X25: marks one custom-API model as accepting images (default off). */
  'settings.setModelImageSupport': {
    params: z.strictObject({ model: z.string().min(1), supported: z.boolean() }),
    result: z.strictObject({ settings: SettingsViewSchema }),
  },
  'settings.setWebsearch': {
    params: z.strictObject({ enabled: z.boolean() }),
    result: z.strictObject({ settings: SettingsViewSchema }),
  },
  'settings.setAutosave': {
    params: z.strictObject({ enabled: z.boolean() }),
    result: z.strictObject({ settings: SettingsViewSchema }),
  },
  /** R-CREDIT-4: global «add the Siqraft credit to packages» switch. */
  'settings.setCredit': {
    params: z.strictObject({ enabled: z.boolean() }),
    result: z.strictObject({ settings: SettingsViewSchema }),
  },
  'settings.refreshModels': {
    params: z.strictObject({}),
    result: z.strictObject({
      custom: z.array(z.string()),
      opencode: OpenCodeModelsSchema.optional(),
    }),
  },

  // Agent methods (A03+). Only the transport contract is fixed here; the
  // AgentManager implementation lands in A03/A04. There is one built-in agent
  // (H03), so starting does not take a profile id.
  'agent.list': {
    params: z.strictObject({}),
    result: z.unknown(),
  },
  /**
   * X38: past sessions of one open package, newest first. The server resolves
   * the package path the same way as the session registry does.
   */
  'agent.sessions': {
    params: z.strictObject({ docId: DocIdSchema }),
    result: z.strictObject({ sessions: z.array(AgentSessionSummarySchema) }),
  },
  'agent.start': {
    params: z.strictObject({ docId: DocIdSchema }),
    result: z.strictObject({ sessionId: SessionIdSchema }),
  },
  /** X38: brings a recorded session back to life for the given package. */
  'agent.load': {
    params: z.strictObject({ sessionId: SessionIdSchema, docId: DocIdSchema }),
    result: z.strictObject({ sessionId: SessionIdSchema }),
  },
  'agent.prompt': {
    params: z.strictObject({
      sessionId: SessionIdSchema,
      prompt: z.array(ContentBlockSchema),
      context: AgentPromptContextSchema.optional(),
      /**
       * X23: images for this turn. A message may carry images without text;
       * the server then sends the agent a placeholder text block.
       */
      attachments: z.array(AgentAttachmentSchema).optional(),
    }),
    result: z.strictObject({
      stopReason: StopReasonSchema,
      /** Journal group of the turn, for rolling the turn back from chat (A07). */
      group: z.string().min(1),
    }),
  },
  'agent.cancel': {
    params: z.strictObject({ sessionId: SessionIdSchema }),
    result: z.strictObject({}),
  },
  'agent.setModel': {
    params: z.strictObject({
      sessionId: SessionIdSchema,
      /** ACP config option value, e.g. `opencode-go/kimi-k3`. */
      model: z.string().min(1),
    }),
    result: z.strictObject({}),
  },
  'agent.permission.answer': {
    params: z.strictObject({
      sessionId: SessionIdSchema,
      requestId: z.string().min(1),
      outcome: PermissionOutcomeSchema,
    }),
    result: z.strictObject({}),
  },
  'agent.stop': {
    params: z.strictObject({ sessionId: SessionIdSchema }),
    result: z.strictObject({}),
  },
} as const satisfies Record<string, MethodDef>;

export type MethodName = keyof typeof METHODS;

/** What a caller passes in, before validation (zod input). */
export type MethodParams<M extends MethodName> = z.input<(typeof METHODS)[M]['params']>;

/** What a validated reply contains (zod output). */
export type MethodResult<M extends MethodName> = z.output<(typeof METHODS)[M]['result']>;
