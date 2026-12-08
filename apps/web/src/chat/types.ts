import type { EventHandlers, EventParams, MethodParams, MethodResult } from '@siqraft/protocol';

import type { BackendKind } from '../backend/types.js';
import type { MessageKey } from '../i18n/ru.js';

export type AgentProfileView = MethodResult<'agent.profiles'>['profiles'][number];

/** One ACP `session/update` as the server forwards it in `agent.update`. */
export type AgentSessionUpdate = EventParams<'agent.update'>['update'];

export type ChatStatus = 'loading' | 'idle' | 'starting' | 'ready' | 'thinking';

export type ToolStatus = 'pending' | 'in_progress' | 'completed' | 'failed';

export type PlanStatus = 'pending' | 'in_progress' | 'completed' | 'cancelled';

/** A reference to a package node, taken from tool arguments or output. */
export interface ChatNodeRef {
  readonly id?: string;
  readonly path?: string;
}

export interface PlanEntryView {
  readonly content: string;
  readonly status: PlanStatus;
}

export interface UserChatItem {
  readonly kind: 'user';
  readonly id: number;
  readonly text: string;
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
  readonly target: ChatNodeRef | null;
  /** Raw input summary when no node reference describes the call. */
  readonly input: string | null;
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

export interface ChatState {
  readonly profiles: readonly AgentProfileView[];
  readonly profilesLoaded: boolean;
  readonly selectedProfileId: string | null;
  readonly sessionId: string | null;
  readonly status: ChatStatus;
  readonly error: ChatError | null;
  readonly items: readonly ChatItem[];
  /** Web mode has no server, so agent methods answer with a fixed notice. */
  readonly unavailable: boolean;
}

/**
 * The slice of a backend the chat panel needs. A fake implementation in tests
 * keeps the panel independent from WebSocket and core code.
 */
export interface ChatBackend {
  readonly kind: BackendKind;
  'agent.profiles'(params: MethodParams<'agent.profiles'>): Promise<MethodResult<'agent.profiles'>>;
  'agent.start'(params: MethodParams<'agent.start'>): Promise<MethodResult<'agent.start'>>;
  'agent.prompt'(params: MethodParams<'agent.prompt'>): Promise<MethodResult<'agent.prompt'>>;
  'agent.cancel'(params: MethodParams<'agent.cancel'>): Promise<MethodResult<'agent.cancel'>>;
  'agent.stop'(params: MethodParams<'agent.stop'>): Promise<MethodResult<'agent.stop'>>;
  on<E extends 'agent.update'>(event: E, handler: EventHandlers[E]): () => void;
}

export type AgentUpdateParams = EventParams<'agent.update'>;
