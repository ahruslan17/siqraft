import { z } from 'zod';

import { Base64Schema } from './schemas.js';

/**
 * ACP shapes used by the agent methods and events (R3 §2.3–2.6). ACP payloads
 * the editor does not interpret are passed through as-is.
 */

/**
 * X23: image formats the chat accepts. `avif` is deliberately absent — the
 * package validator knows it, but chat providers rarely accept it.
 */
export const AGENT_ATTACHMENT_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
] as const;

/** X23: the owner's limit is six images per chat message. */
export const MAX_AGENT_ATTACHMENTS = 6;

/** X23: every attachment must fit the package Images limit after compression. */
export const MAX_AGENT_ATTACHMENT_BYTES = 1024 * 1024;

/**
 * X23: one image attached to `agent.prompt`. The server decides what is saved
 * and what reaches the agent; the browser only sends the bytes.
 */
export const AgentAttachmentSchema = z.strictObject({
  /** Original file name; the server sanitises it when building the file path. */
  name: z.string(),
  mimeType: z.enum(AGENT_ATTACHMENT_MIME_TYPES),
  base64: Base64Schema,
});

export type AgentAttachment = z.output<typeof AgentAttachmentSchema>;

export const AGENT_STOP_REASONS = [
  'end_turn',
  'max_tokens',
  'max_turn_requests',
  'refusal',
  'cancelled',
] as const;

export const StopReasonSchema = z.enum(AGENT_STOP_REASONS);

export const PERMISSION_OPTION_KINDS = [
  'allow_once',
  'allow_always',
  'reject_once',
  'reject_always',
] as const;

export const PermissionOptionSchema = z.strictObject({
  optionId: z.string().min(1),
  name: z.string(),
  kind: z.enum(PERMISSION_OPTION_KINDS),
});

/** ACP `session/request_permission` answer: one option or a cancellation. */
export const PermissionOutcomeSchema = z.discriminatedUnion('outcome', [
  z.strictObject({ outcome: z.literal('selected'), optionId: z.string().min(1) }),
  z.strictObject({ outcome: z.literal('cancelled') }),
]);

/**
 * One ACP content block. ACP adds block types with new capabilities, so only
 * the discriminator is required and every other field is kept verbatim.
 */
export const ContentBlockSchema = z.looseObject({ type: z.string().min(1) });

/** ACP `session/update`; `update` is forwarded to the chat panel unchanged. */
export const SessionUpdateSchema = z.looseObject({ sessionUpdate: z.string().min(1) });

/** One selectable model in the chat header. */
export const AgentModelSchema = z.strictObject({
  id: z.string().min(1),
  name: z.string(),
});

/** Models grouped by provider, e.g. «OpenCode Go», «Свой API» (H03). */
export const AgentModelGroupSchema = z.strictObject({
  id: z.string().min(1),
  name: z.string(),
  models: z.array(AgentModelSchema),
});

/** `agent.models` payload: the model selector state after `session/new`. */
export const AgentModelsSchema = z.strictObject({
  sessionId: z.string().min(1),
  groups: z.array(AgentModelGroupSchema),
  selected: z.string().min(1).optional(),
});
