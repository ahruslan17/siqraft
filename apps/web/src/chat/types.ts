import type { EventHandlers, EventParams, MethodParams, MethodResult } from '@siqraft/protocol';

import type { BackendKind } from '../backend/types.js';
import type { MessageKey } from '../i18n/ru.js';

/** One ACP `session/update` as the server forwards it in `agent.update`. */
export type AgentSessionUpdate = EventParams<'agent.update'>['update'];

/** Provider groups and selected model, as pushed by `agent.models`. */
export type AgentModels = EventParams<'agent.models'>;

export type AgentModelGroupView = AgentModels['groups'][number];

export type ChatStatus = 'loading' | 'idle' | 'starting' | 'ready' | 'thinking';

export type ToolStatus = 'pending' | 'in_progress' | 'completed' | 'failed';

export type PlanStatus = 'pending' | 'in_progress' | 'completed' | 'cancelled' | 'failed';

/** A reference to a package node, taken from tool arguments or output. */
export interface ChatNodeRef {
  readonly id?: string;
  readonly path?: string;
}

export interface PlanEntryView {
  readonly content: string;
  readonly status: PlanStatus;
}

/** X24: one image shown in the composer and in the user message. */
export interface ChatAttachmentView {
  readonly id: string;
  readonly name: string;
  readonly mimeType: string;
  readonly size: number;
  /** Object URL; lives until the attachment leaves the chat session. */
  readonly url: string;
}

/** What `chat-store.send` receives: the view plus bytes for `agent.prompt`. */
export interface ChatAttachmentInput extends ChatAttachmentView {
  readonly base64: string;
}

/** A node mentioned through `@` in a user message. */
export interface ChatMentionView {
  readonly path: string;
  readonly label: string;
}

export interface UserChatItem {
  readonly kind: 'user';
  readonly id: number;
  readonly text: string;
  /** Nodes mentioned in the message; shown as quiet pills in the feed. */
  readonly mentions: readonly ChatMentionView[];
  /** X24 images of the turn; empty for a text-only message. */
  readonly attachments: readonly ChatAttachmentView[];
  /** Journal group of the completed turn; `null` before the agent answers. */
  readonly group: string | null;
}

export interface AgentChatItem {
  readonly kind: 'agent';
  readonly id: number;
  readonly text: string;
}

export interface ThoughtChatItem {
  readonly kind: 'thought';
  readonly id: number;
  readonly text: string;
}

export interface PlanChatItem {
  readonly kind: 'plan';
  readonly id: number;
  readonly entries: readonly PlanEntryView[];
}

export interface ToolChatItem {
  readonly kind: 'tool';
  readonly id: number;
  readonly toolCallId: string;
  readonly name: string;
  readonly status: ToolStatus;
  /** Node reference from the tool result (`created` or `changed[0]`). */
  readonly target: ChatNodeRef | null;
  /** Raw ACP tool input; the card derives a query, URL or skill name from it. */
  readonly rawInput: unknown;
  /** Raw ACP tool result; the card derives node links and issue counts from it. */
  readonly rawOutput: unknown;
  /** ACP `content` blocks; OpenCode puts the human-readable result text here. */
  readonly rawContent: unknown;
}

export interface NoticeChatItem {
  readonly kind: 'notice';
  readonly id: number;
  readonly tone: 'info' | 'error';
  readonly text: MessageKey;
}

export type ChatItem =
  UserChatItem | AgentChatItem | ThoughtChatItem | PlanChatItem | ToolChatItem | NoticeChatItem;

export interface ChatError {
  readonly text: MessageKey;
  readonly detail: string | null;
}

/** X39: one past session of the package, as `agent.sessions` lists it. */
export interface AgentSessionView {
  readonly sessionId: string;
  /** First prompt text; empty until the first prompt. */
  readonly title: string;
  /** Package name at the time of the last turn. */
  readonly name: string;
  /** Last turn or start, ISO 8601. */
  readonly updatedAt: string;
}

/** One option an agent offers in a `session/request_permission` request. */
export type PermissionOptionView = EventParams<'agent.permission'>['options'][number];

/** A permission request, flattened for the dialog. */
export interface PermissionRequestView {
  readonly sessionId: string;
  readonly requestId: string;
  /** Tool name or another short call title. */
  readonly toolName: string;
  /** Compact JSON of the raw tool input, already formatted for display. */
  readonly argumentsText: string | null;
  /** Human-readable description from the agent, when it sent one. */
  readonly description: string | null;
  readonly options: readonly PermissionOptionView[];
  /** UI clock value used for the countdown; the server owns the real timeout. */
  readonly receivedAt: number;
}

export interface ChatState {
  /** Model groups from `agent.models`; empty until a session starts. */
  readonly models: readonly AgentModelGroupView[];
  /** Model id selected in the agent session, or the settings default before it. */
  readonly selectedModel: string | null;
  /** X25: models of the custom API, bare ids as the settings store them. */
  readonly customModels: readonly string[];
  /** X25: custom-API models the owner marked as accepting images. */
  readonly imageModels: readonly string[];
  /** Settings have been read; the selector can show the default model. */
  readonly settingsLoaded: boolean;
  /** At least one provider (OpenCode or custom API) is connected. */
  readonly hasModel: boolean;
  readonly sessionId: string | null;
  readonly status: ChatStatus;
  readonly error: ChatError | null;
  readonly items: readonly ChatItem[];
  /** Permission requests waiting for an answer, oldest first. */
  readonly permissions: readonly PermissionRequestView[];
  /** X39: past sessions of the open package, newest first. */
  readonly sessions: readonly AgentSessionView[];
  /** X39: the history list is being read; the menu shows its loading row. */
  readonly sessionsLoading: boolean;
  /** X39: the last history read succeeded, so an empty list is a real answer. */
  readonly sessionsLoaded: boolean;
  /** Web mode has no server, so agent methods answer with a fixed notice. */
  readonly unavailable: boolean;
}

/**
 * The slice of a backend the chat panel needs. A fake implementation in tests
 * keeps the panel independent from WebSocket and core code.
 */
export interface ChatBackend {
  readonly kind: BackendKind;
  'settings.get'(params: MethodParams<'settings.get'>): Promise<MethodResult<'settings.get'>>;
  'agent.sessions'(params: MethodParams<'agent.sessions'>): Promise<MethodResult<'agent.sessions'>>;
  'agent.start'(params: MethodParams<'agent.start'>): Promise<MethodResult<'agent.start'>>;
  'agent.load'(params: MethodParams<'agent.load'>): Promise<MethodResult<'agent.load'>>;
  'agent.prompt'(params: MethodParams<'agent.prompt'>): Promise<MethodResult<'agent.prompt'>>;
  'agent.cancel'(params: MethodParams<'agent.cancel'>): Promise<MethodResult<'agent.cancel'>>;
  'agent.setModel'(params: MethodParams<'agent.setModel'>): Promise<MethodResult<'agent.setModel'>>;
  'agent.permission.answer'(
    params: MethodParams<'agent.permission.answer'>,
  ): Promise<MethodResult<'agent.permission.answer'>>;
  'agent.stop'(params: MethodParams<'agent.stop'>): Promise<MethodResult<'agent.stop'>>;
  on<E extends 'agent.update' | 'agent.permission' | 'agent.models'>(
    event: E,
    handler: EventHandlers[E],
  ): () => void;
}

export type AgentUpdateParams = EventParams<'agent.update'>;
