import { useSyncExternalStore } from 'react';
import {
  MAX_AGENT_ATTACHMENT_BYTES,
  MAX_AGENT_ATTACHMENTS,
  type AgentAttachment,
  type EventParams,
  type MethodParams,
} from '@siqraft/protocol';

import { BackendError } from '../backend/types.js';
import { allowOption, denyOption, permissionRequestView } from './permission/permission.js';
import type {
  AgentSessionUpdate,
  ChatAttachmentInput,
  ChatBackend,
  ChatError,
  ChatMentionView,
  ChatItem,
  ChatNodeRef,
  ChatState,
  PermissionRequestView,
  PlanEntryView,
  PlanStatus,
  ToolStatus,
} from './types.js';

const INITIAL: ChatState = {
  models: [],
  selectedModel: null,
  customModels: [],
  imageModels: [],
  settingsLoaded: false,
  hasModel: false,
  sessionId: null,
  status: 'loading',
  error: null,
  items: [],
  permissions: [],
  sessions: [],
  sessionsLoading: false,
  sessionsLoaded: false,
  unavailable: false,
};

const TOOL_STATUSES: ReadonlySet<string> = new Set([
  'pending',
  'in_progress',
  'completed',
  'failed',
]);

const PLAN_STATUSES: ReadonlySet<string> = new Set([
  'pending',
  'in_progress',
  'completed',
  'cancelled',
  'failed',
]);

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function optionalText(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}

function contentText(update: AgentSessionUpdate): string | null {
  if (!('content' in update)) {
    return null;
  }
  const content = update.content;
  if (typeof content !== 'object' || content === null) {
    return null;
  }
  const block = content as { type?: unknown; text?: unknown };
  return block.type === 'text' ? optionalText(block.text) : null;
}

function toolStatus(value: unknown): ToolStatus | null {
  return typeof value === 'string' && TOOL_STATUSES.has(value) ? (value as ToolStatus) : null;
}

function planStatus(value: unknown): PlanStatus {
  return typeof value === 'string' && PLAN_STATUSES.has(value) ? (value as PlanStatus) : 'pending';
}

/** Finds the first `{id}` or `{path}` object inside an ACP payload. */
export function nodeRefOf(value: unknown, depth = 0): ChatNodeRef | null {
  if (depth > 6 || typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  const record = value as Record<string, unknown>;
  const id = optionalText(record['id']);
  const path = optionalText(record['path']);
  if (id !== null) {
    return path === null ? { id } : { id, path };
  }
  if (path !== null) {
    return { path };
  }
  for (const child of Object.values(record)) {
    const found = nodeRefOf(child, depth + 1);
    if (found !== null) {
      return found;
    }
  }
  return null;
}

/**
 * MCP replies carry the command output under `structuredContent`; an ACP
 * agent may pass that object directly. Both shapes reach the same view.
 */
export function toolResultData(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  const record = value as Record<string, unknown>;
  const structured = record['structuredContent'];
  if (typeof structured === 'object' && structured !== null && !Array.isArray(structured)) {
    return structured as Record<string, unknown>;
  }
  return record;
}

export function toolResultNodeRef(value: unknown): ChatNodeRef | null {
  const record = toolResultData(value);
  if (record === null) {
    return null;
  }
  const created = record['created'];
  if (created !== undefined) {
    const ref = nodeRefOf(created);
    if (ref !== null) {
      return ref;
    }
  }
  const changed = record['changed'];
  if (Array.isArray(changed)) {
    for (const item of changed) {
      const ref = nodeRefOf(item);
      if (ref !== null) {
        return ref;
      }
    }
  }
  return null;
}

/**
 * Chat state and `agent.*` calls for the A05 panel. The store is deliberately
 * plain: React reads it through `useSyncExternalStore`, tests drive it with a
 * fake backend and synchronous event sequences.
 */
export class ChatStore {
  private state: ChatState = INITIAL;
  private readonly listeners = new Set<() => void>();
  private readonly unsubscribeUpdate: () => void;
  private readonly unsubscribePermission: () => void;
  private readonly unsubscribeModels: () => void;
  /** Prompt text that the agent may echo as `user_message_chunk`. */
  private promptEcho: string | null = null;
  /** "Always allow" lasts for the current agent session only. */
  private autoAllow = false;
  private nextItemId = 1;

  constructor(private readonly backend: ChatBackend) {
    this.state = {
      ...INITIAL,
      status: backend.kind === 'inprocess' ? 'idle' : 'loading',
      unavailable: backend.kind === 'inprocess',
    };
    this.unsubscribeUpdate = backend.on('agent.update', (event) => {
      if (event.sessionId !== this.state.sessionId) {
        return;
      }
      this.applyUpdate(event.update);
    });
    this.unsubscribePermission = backend.on('agent.permission', (event) => {
      if (event.sessionId !== this.state.sessionId) {
        return;
      }
      this.applyPermission(event);
    });
    this.unsubscribeModels = backend.on('agent.models', (event) => {
      // The server emits models inside `session/new`, before `agent.start`
      // resolves and the store knows the session id.
      if (this.state.sessionId !== null && event.sessionId !== this.state.sessionId) {
        return;
      }
      this.set({
        models: event.groups,
        selectedModel: event.selected ?? event.groups[0]?.models[0]?.id ?? null,
      });
    });
  }

  getState = (): ChatState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  dispose(): void {
    this.unsubscribeUpdate();
    this.unsubscribePermission();
    this.unsubscribeModels();
    this.listeners.clear();
  }

  /** Reads the connected providers; the selector shows a default before start. */
  async loadSettings(force = false): Promise<void> {
    if (this.state.settingsLoaded && !force) {
      return;
    }
    if (this.state.unavailable) {
      this.set({ settingsLoaded: true, status: 'idle' });
      return;
    }

    try {
      const settings = await this.backend['settings.get']({});
      const hasModel = settings.opencode.hasKey || settings.custom.hasKey;
      const remembered = settings.agent.selectedModel ?? settings.custom.selectedModel;
      this.set({
        settingsLoaded: true,
        hasModel,
        customModels: settings.custom.models,
        imageModels: settings.custom.imageModels,
        selectedModel:
          this.state.sessionId === null
            ? (remembered ?? this.state.selectedModel)
            : this.state.selectedModel,
        status: 'idle',
        error: null,
      });
    } catch (error) {
      this.set({
        settingsLoaded: true,
        status: 'idle',
        error: classify(error, 'chatSettingsError'),
      });
    }
  }

  /**
   * X39: reads the past sessions of the open package for the history menu.
   * The server returns them newest first, so the menu keeps the response
   * order. A failed read uses the usual chat error banner.
   */
  async loadSessions(docId: string | null): Promise<void> {
    if (this.state.unavailable || docId === null || this.state.sessionsLoading) {
      return;
    }
    this.set({ sessionsLoading: true });
    try {
      const { sessions } = await this.backend['agent.sessions']({ docId });
      this.set({ sessions, sessionsLoading: false, sessionsLoaded: true });
    } catch (error) {
      this.set({
        sessionsLoading: false,
        sessionsLoaded: false,
        error: classify(error, 'chatSessionsError'),
      });
    }
  }

  /**
   * X40: continues a past session. The server replays the stored history as
   * ordinary `agent.update` events before `agent.load` resolves, so the target
   * id becomes current first and the usual update parsing fills the feed. The
   * turn in flight and a repeated click on the current session are ignored.
   * A failed load restores the previous feed and session.
   */
  async loadSession(sessionId: string, docId: string | null): Promise<void> {
    if (this.state.unavailable || docId === null) {
      return;
    }
    if (this.state.sessionId === sessionId || this.state.status === 'thinking') {
      return;
    }
    // A session that is still starting would overwrite the picked id on resolve.
    if (this.state.status === 'starting') {
      return;
    }

    const previous = {
      sessionId: this.state.sessionId,
      items: this.state.items,
      permissions: this.state.permissions,
      status: this.state.status,
      autoAllow: this.autoAllow,
    };
    this.promptEcho = null;
    this.autoAllow = false;
    this.set({
      sessionId,
      items: [],
      permissions: [],
      status: 'starting',
      error: null,
    });
    try {
      const loaded = await this.backend['agent.load']({ sessionId, docId });
      this.set({ sessionId: loaded.sessionId, status: 'ready' });
      // The loaded session replaces the live one, as in `newChat`; a session
      // that already exited needs no stop.
      if (previous.sessionId !== null && previous.sessionId !== loaded.sessionId) {
        try {
          await this.backend['agent.stop']({ sessionId: previous.sessionId });
        } catch {
          // Stopping is best effort; the picked session is already open.
        }
      }
    } catch (error) {
      this.promptEcho = null;
      this.autoAllow = previous.autoAllow;
      this.set({
        sessionId: previous.sessionId,
        items: previous.items,
        permissions: previous.permissions,
        status: previous.status === 'ready' ? 'ready' : 'idle',
        error: classify(error, 'chatSessionsError'),
      });
    }
  }

  selectModel(model: string): void {
    if (model === '') {
      return;
    }
    this.set({ selectedModel: model, error: null });
    const sessionId = this.state.sessionId;
    if (sessionId === null) {
      return;
    }
    void this.backend['agent.setModel']({ sessionId, model }).catch((error: unknown) => {
      this.set({ error: classify(error, 'chatModelError') });
    });
  }

  async newChat(docId: string | null): Promise<void> {
    if (this.state.unavailable) {
      return;
    }
    if (docId === null) {
      this.set({ error: { text: 'chatNoDocument', detail: null } });
      return;
    }
    if (!this.state.hasModel) {
      this.set({ error: { text: 'chatNeedModel', detail: null } });
      return;
    }

    const previous = this.state.sessionId;
    if (previous !== null) {
      try {
        await this.backend['agent.stop']({ sessionId: previous });
      } catch {
        // A session that already exited needs no stop; starting still has to work.
      }
    }

    this.promptEcho = null;
    this.autoAllow = false;
    this.set({
      status: 'starting',
      sessionId: null,
      models: [],
      items: [],
      permissions: [],
      error: null,
    });
    try {
      const { sessionId } = await this.backend['agent.start']({ docId });
      this.set({ sessionId, status: 'ready' });
    } catch (error) {
      this.set({ status: 'idle', error: classify(error, 'chatStartError') });
    }
  }

  /** Starts a session for the first prompt; `newChat` is the explicit path. */
  async startIfNeeded(docId: string | null): Promise<boolean> {
    if (this.state.sessionId !== null) {
      return true;
    }
    if (docId === null || !this.state.hasModel) {
      return false;
    }
    await this.newChat(docId);
    return this.state.sessionId !== null;
  }

  /**
   * Sends one turn. X24: images may arrive without text; the server adds the
   * placeholder block. `false` means nothing was accepted (validation, start
   * or request failure), so the composer can restore its draft.
   */
  async send(
    text: string,
    context?: MethodParams<'agent.prompt'>['context'],
    docId?: string | null,
    attachments: readonly ChatAttachmentInput[] = [],
    mentions: readonly ChatMentionView[] = [],
  ): Promise<boolean> {
    const prompt = text.trim();
    if ((prompt === '' && attachments.length === 0) || this.state.unavailable) {
      return false;
    }
    if (
      attachments.length > MAX_AGENT_ATTACHMENTS ||
      attachments.some((attachment) => attachment.size > MAX_AGENT_ATTACHMENT_BYTES)
    ) {
      this.set({ error: { text: 'chatAttachmentRejected', detail: null } });
      return false;
    }
    if (this.state.sessionId === null) {
      const started = await this.startIfNeeded(docId ?? null);
      if (!started) {
        if (this.state.error === null) {
          this.set({
            error: {
              text: docId === undefined || docId === null ? 'chatNoDocument' : 'chatNeedModel',
              detail: null,
            },
          });
        }
        return false;
      }
    }
    const sessionId = this.state.sessionId;
    if (sessionId === null) {
      this.set({ error: { text: 'chatNoSession', detail: null } });
      return false;
    }
    if (this.state.status === 'thinking') {
      return false;
    }

    this.promptEcho = prompt === '' ? null : prompt;
    const promptId = this.takeId();
    this.append({
      kind: 'user',
      id: promptId,
      text: prompt,
      mentions: mentions.map((mention) => ({ path: mention.path, label: mention.label })),
      attachments: attachments.map((attachment) => ({
        id: attachment.id,
        name: attachment.name,
        mimeType: attachment.mimeType,
        size: attachment.size,
        url: attachment.url,
      })),
      group: null,
    });
    this.set({ status: 'thinking', error: null });

    const blocks: MethodParams<'agent.prompt'>['prompt'] =
      prompt === '' ? [] : [{ type: 'text', text: prompt }];
    try {
      const { stopReason, group } = await this.backend['agent.prompt']({
        sessionId,
        prompt: blocks,
        ...(context === undefined ? {} : { context }),
        ...(attachments.length === 0
          ? {}
          : {
              attachments: attachments.map((attachment): AgentAttachment => ({
                name: attachment.name,
                mimeType: attachment.mimeType as AgentAttachment['mimeType'],
                base64: attachment.base64,
              })),
            }),
      });
      this.setUserGroup(promptId, group);
      if (stopReason === 'cancelled') {
        this.append({ kind: 'notice', id: this.takeId(), tone: 'info', text: 'chatCancelled' });
      }
      return true;
    } catch (error) {
      this.set({ error: classify(error, 'chatPromptError') });
      return false;
    } finally {
      this.promptEcho = null;
      this.set({ status: 'ready' });
    }
  }

  async cancel(): Promise<void> {
    const sessionId = this.state.sessionId;
    if (sessionId === null || this.state.status !== 'thinking') {
      return;
    }
    try {
      await this.backend['agent.cancel']({ sessionId });
      // A cancelled turn drops its pending permission requests.
      this.set({ permissions: [] });
    } catch (error) {
      this.set({ error: classify(error, 'chatCancelError') });
    }
  }

  /** Answers the oldest pending permission request with one of its options. */
  async answerPermission(optionId: string): Promise<void> {
    const request = this.state.permissions[0];
    if (request === undefined) {
      return;
    }
    const option = request.options.find((candidate) => candidate.optionId === optionId);
    if (option === undefined) {
      return;
    }
    if (option.kind === 'allow_always') {
      this.autoAllow = true;
    }
    this.removePermission(request.requestId);
    await this.sendPermissionOutcome(request, {
      outcome: 'selected',
      optionId: option.optionId,
    });
  }

  /** Closes the dialog: refuses the request or cancels it (INV-A7). */
  async denyPermission(): Promise<void> {
    const request = this.state.permissions[0];
    if (request === undefined) {
      return;
    }
    const reject = denyOption(request.options);
    this.removePermission(request.requestId);
    await this.sendPermissionOutcome(
      request,
      reject === undefined
        ? { outcome: 'cancelled' }
        : { outcome: 'selected', optionId: reject.optionId },
    );
  }

  private applyPermission(event: EventParams<'agent.permission'>): void {
    if (this.state.permissions.some((request) => request.requestId === event.requestId)) {
      return;
    }
    const request = permissionRequestView(event, Date.now());

    // "Always allow" is remembered for this session, so later requests are
    // answered without showing the dialog again.
    if (this.autoAllow) {
      const option = allowOption(request.options);
      if (option !== undefined) {
        void this.sendPermissionOutcome(request, {
          outcome: 'selected',
          optionId: option.optionId,
        });
        return;
      }
    }

    this.set({ permissions: [...this.state.permissions, request] });
  }

  private async sendPermissionOutcome(
    request: PermissionRequestView,
    outcome: MethodParams<'agent.permission.answer'>['outcome'],
  ): Promise<void> {
    try {
      await this.backend['agent.permission.answer']({
        sessionId: request.sessionId,
        requestId: request.requestId,
        outcome,
      });
    } catch (error) {
      this.set({ error: classify(error, 'chatPermissionError') });
    }
  }

  private removePermission(requestId: string): void {
    this.set({
      permissions: this.state.permissions.filter((request) => request.requestId !== requestId),
    });
  }

  private applyUpdate(update: AgentSessionUpdate): void {
    const type = update.sessionUpdate;
    if (type !== 'user_message_chunk') {
      this.promptEcho = null;
    }

    switch (type) {
      case 'user_message_chunk':
        this.applyUserChunk(contentText(update));
        break;
      case 'agent_message_chunk':
        this.applyTextChunk('agent', contentText(update));
        break;
      case 'agent_thought_chunk':
        this.applyTextChunk('thought', contentText(update));
        break;
      case 'plan':
        this.applyPlan(update);
        break;
      case 'tool_call':
        this.applyToolCall(update);
        break;
      case 'tool_call_update':
        this.applyToolCallUpdate(update);
        break;
      default:
        break;
    }
  }

  private applyUserChunk(text: string | null): void {
    if (text === null) {
      return;
    }
    if (this.promptEcho !== null && this.promptEcho.includes(text)) {
      return;
    }
    this.append({
      kind: 'user',
      id: this.takeId(),
      text,
      mentions: [],
      attachments: [],
      group: null,
    });
  }

  /** Pins the closed journal group to the user message that started the turn. */
  private setUserGroup(id: number, group: string): void {
    const items = this.state.items.map((item): ChatItem =>
      item.kind === 'user' && item.id === id ? { ...item, group } : item,
    );
    this.set({ items });
  }

  private applyTextChunk(kind: 'agent' | 'thought', text: string | null): void {
    if (text === null) {
      return;
    }
    const last = this.state.items[this.state.items.length - 1];
    if (last !== undefined && last.kind === kind) {
      const merged: ChatItem =
        kind === 'agent'
          ? { kind: 'agent', id: last.id, text: last.text + text }
          : { kind: 'thought', id: last.id, text: last.text + text };
      this.replaceLast(merged);
      return;
    }
    this.append({ kind, id: this.takeId(), text });
  }

  private applyPlan(update: AgentSessionUpdate): void {
    if (!('entries' in update)) {
      return;
    }
    const rawEntries: unknown = update.entries;
    if (!Array.isArray(rawEntries)) {
      return;
    }
    const entries: PlanEntryView[] = rawEntries.map((entry: unknown) => {
      const record =
        typeof entry === 'object' && entry !== null ? (entry as Record<string, unknown>) : {};
      return {
        content: typeof record['content'] === 'string' ? record['content'] : '',
        status: planStatus(record['status']),
      };
    });

    const index = this.state.items.findLastIndex((item) => item.kind === 'plan');
    if (index === -1) {
      this.append({ kind: 'plan', id: this.takeId(), entries });
      return;
    }
    const items = [...this.state.items];
    const existing = items[index];
    if (existing !== undefined) {
      items[index] = { kind: 'plan', id: existing.id, entries };
      this.set({ items });
    }
  }

  private applyToolCall(update: AgentSessionUpdate): void {
    if (!('toolCallId' in update) || typeof update.toolCallId !== 'string') {
      return;
    }
    const toolCallId = update.toolCallId;
    const index = this.state.items.findIndex(
      (item) => item.kind === 'tool' && item.toolCallId === toolCallId,
    );
    const rawInput = 'rawInput' in update ? update.rawInput : undefined;
    const target = null;
    const name =
      optionalText('name' in update ? update.name : null) ??
      optionalText('title' in update ? update.title : null) ??
      toolCallId;
    const status = toolStatus('status' in update ? update.status : null) ?? 'pending';

    if (index === -1) {
      this.append({
        kind: 'tool',
        id: this.takeId(),
        toolCallId,
        name,
        status,
        target,
        rawInput,
        rawOutput: undefined,
        rawContent: undefined,
      });
      return;
    }
    this.mergeTool(index, { name, status, target, rawInput, rawOutput: undefined });
  }

  private applyToolCallUpdate(update: AgentSessionUpdate): void {
    if (!('toolCallId' in update) || typeof update.toolCallId !== 'string') {
      return;
    }
    const index = this.state.items.findIndex(
      (item) => item.kind === 'tool' && item.toolCallId === update.toolCallId,
    );
    if (index === -1) {
      return;
    }
    const rawInput = 'rawInput' in update ? update.rawInput : undefined;
    const rawOutput = 'rawOutput' in update ? update.rawOutput : undefined;
    const rawContent = 'content' in update ? update.content : undefined;
    this.mergeTool(index, {
      name:
        optionalText('name' in update ? update.name : null) ??
        optionalText('title' in update ? update.title : null),
      status: toolStatus('status' in update ? update.status : null),
      target: toolResultNodeRef(rawOutput),
      rawInput,
      rawOutput,
      rawContent,
    });
  }

  private mergeTool(
    index: number,
    patch: {
      readonly name: string | null;
      readonly status: ToolStatus | null;
      readonly target: ChatNodeRef | null;
      readonly rawInput: unknown;
      readonly rawOutput: unknown;
      readonly rawContent?: unknown;
    },
  ): void {
    const items = [...this.state.items];
    const existing = items[index];
    if (existing === undefined || existing.kind !== 'tool') {
      return;
    }
    items[index] = {
      kind: 'tool',
      id: existing.id,
      toolCallId: existing.toolCallId,
      name: patch.name ?? existing.name,
      status: patch.status ?? existing.status,
      target: patch.target ?? existing.target,
      rawInput: patch.rawInput ?? existing.rawInput,
      rawOutput: patch.rawOutput ?? existing.rawOutput,
      rawContent: patch.rawContent ?? existing.rawContent,
    };
    this.set({ items });
  }

  private append(item: ChatItem): void {
    this.set({ items: [...this.state.items, item] });
  }

  private replaceLast(item: ChatItem): void {
    const items = [...this.state.items];
    items[items.length - 1] = item;
    this.set({ items });
  }

  private takeId(): number {
    const id = this.nextItemId;
    this.nextItemId += 1;
    return id;
  }

  private set(patch: Partial<ChatState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) {
      listener();
    }
  }
}

function classify(error: unknown, fallback: ChatError['text']): ChatError {
  if (error instanceof BackendError) {
    if (error.code === 'rpc.disconnected' || error.code === 'rpc.closed') {
      return { text: 'chatAgentDisconnected', detail: error.message };
    }
    if (error.code === 'agent.binaryMissing') {
      return { text: 'chatBinaryMissing', detail: null };
    }
    if (error.code === 'agent.binaryTampered') {
      return { text: 'chatBinaryTampered', detail: null };
    }
    if (error.code === 'agent.exited') {
      return { text: 'chatAgentDisconnected', detail: error.message };
    }
    if (error.code === 'agent.unsupported') {
      return { text: 'chatInProcess', detail: null };
    }
    if (error.code === 'agent.imageUnsupported') {
      return { text: 'chatImageUnsupported', detail: null };
    }
    if (error.code === 'agent.attachmentRejected') {
      return { text: 'chatAttachmentRejected', detail: error.message };
    }
    // X25: a provider that refuses an image gets a human hint instead of its
    // raw JSON payload.
    if (
      /provider\.invalid-request|image|картин/iu.test(error.message) &&
      (error.code === 'provider.invalid-request' ||
        error.code === 'internal' ||
        error.code === 'agent.requestFailed')
    ) {
      return { text: 'chatImageProviderRejected', detail: null };
    }
    if (isLimitError(error)) {
      return { text: 'chatLimitError', detail: null };
    }
    if (error.code === 'agent.startFailed' && /provider|model|entitlement/iu.test(error.message)) {
      return { text: 'chatProviderError', detail: null };
    }
    return { text: fallback, detail: error.message };
  }
  return { text: fallback, detail: messageOf(error) };
}

/** Agent limits arrive as provider text; the UI must not show raw JSON. */
function isLimitError(error: BackendError): boolean {
  const text = `${error.code} ${error.message}`;
  return /go-limit|free-limit|Entitlement|entitlement|quota|rate.?limit/iu.test(text);
}

export function useChatState(store: ChatStore): ChatState {
  return useSyncExternalStore(store.subscribe, store.getState);
}

/** X25: what the chat knows about images for the selected model. */
export type ImageSendSupport = 'ok' | 'notSupported' | 'unknown';

/**
 * `notSupported` blocks the send before any request: the model belongs to the
 * custom API and the owner left the image checkbox off. `unknown` means a
 * hosted model, whose capability cannot be checked without a network call
 * (INV-A4), so the composer only warns.
 */
export function imageSendSupport(state: ChatState): ImageSendSupport {
  const selected = state.selectedModel;
  if (selected === null) {
    return 'unknown';
  }
  const slash = selected.indexOf('/');
  const model = slash === -1 ? selected : selected.slice(slash + 1);
  if (!state.customModels.includes(model)) {
    return 'unknown';
  }
  return state.imageModels.includes(model) ? 'ok' : 'notSupported';
}
