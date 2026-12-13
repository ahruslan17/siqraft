import {
  EVENTS,
  METHODS,
  type EventHandlers,
  type EventName,
  type MethodName,
  type MethodParams,
  type MethodResult,
} from '@siqraft/protocol';

import { BackendError, type UiBackend } from './types.js';

const RECONNECT_BASE_MS = 500;
const RECONNECT_MAX_MS = 10_000;
/** The server mounts the JSON-RPC endpoint here (S03). */
const WS_PATH = '/ws';

interface RpcErrorBody {
  readonly code: number;
  readonly message: string;
  readonly data?: {
    readonly code?: string;
    readonly messages?: { readonly ru?: string; readonly en?: string };
  };
}

interface RpcResponse {
  readonly jsonrpc: '2.0';
  readonly id: number;
  readonly result?: unknown;
  readonly error?: RpcErrorBody;
}

interface RpcNotification {
  readonly jsonrpc: '2.0';
  readonly method: string;
  readonly params?: unknown;
}

interface PendingCall {
  readonly resolve: (value: unknown) => void;
  readonly reject: (error: BackendError) => void;
}

/** Reads the session token from `location.hash` (`#token=...`), per S03. */
export function tokenFromHash(hash: string): string | null {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  const token = new URLSearchParams(raw).get('token');
  return token === null || token === '' ? null : token;
}

function defaultSocketUrl(): string {
  const scheme = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${scheme}//${window.location.host}${WS_PATH}`;
}

/**
 * WebSocket JSON-RPC client for Desktop/Local modes. Every (re)connection sends
 * `auth` first; on a drop the client reconnects with backoff and authenticates
 * again, while pending calls fail fast.
 */
export class RemoteBackend implements UiBackend {
  readonly kind = 'remote' as const;

  private socket: WebSocket | null = null;
  private ready: Promise<void>;
  private markReady: (() => void) | null = null;
  private readonly pending = new Map<number, PendingCall>();
  private readonly handlers = new Map<EventName, Set<(params: never) => void>>();
  private nextId = 1;
  private attempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;

  constructor(
    private readonly token: string,
    private readonly url: string = defaultSocketUrl(),
  ) {
    this.ready = new Promise<void>((resolve) => {
      this.markReady = resolve;
    });
    this.connect();
  }

  on<E extends EventName>(event: E, handler: EventHandlers[E]): () => void {
    let set = this.handlers.get(event);
    if (set === undefined) {
      set = new Set();
      this.handlers.set(event, set);
    }
    set.add(handler);
    return () => {
      set.delete(handler);
    };
  }

  dispose(): void {
    this.disposed = true;
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.failPending('rpc.closed', 'The backend was disposed');
    this.socket?.close();
    this.socket = null;
  }

  async 'doc.new'(params: MethodParams<'doc.new'>): Promise<MethodResult<'doc.new'>> {
    return this.call('doc.new', params);
  }

  async 'doc.open'(params: MethodParams<'doc.open'>): Promise<MethodResult<'doc.open'>> {
    return this.call('doc.open', params);
  }

  async 'doc.save'(params: MethodParams<'doc.save'>): Promise<MethodResult<'doc.save'>> {
    return this.call('doc.save', params);
  }

  async 'doc.close'(params: MethodParams<'doc.close'>): Promise<MethodResult<'doc.close'>> {
    return this.call('doc.close', params);
  }

  async 'doc.snapshot'(
    params: MethodParams<'doc.snapshot'>,
  ): Promise<MethodResult<'doc.snapshot'>> {
    return this.call('doc.snapshot', params);
  }

  async 'doc.apply'(params: MethodParams<'doc.apply'>): Promise<MethodResult<'doc.apply'>> {
    return this.call('doc.apply', params);
  }

  async 'doc.undo'(params: MethodParams<'doc.undo'>): Promise<MethodResult<'doc.undo'>> {
    return this.call('doc.undo', params);
  }

  async 'doc.redo'(params: MethodParams<'doc.redo'>): Promise<MethodResult<'doc.redo'>> {
    return this.call('doc.redo', params);
  }

  async 'doc.revertGroup'(
    params: MethodParams<'doc.revertGroup'>,
  ): Promise<MethodResult<'doc.revertGroup'>> {
    return this.call('doc.revertGroup', params);
  }

  async 'doc.history'(params: MethodParams<'doc.history'>): Promise<MethodResult<'doc.history'>> {
    return this.call('doc.history', params);
  }

  async 'doc.list'(params: MethodParams<'doc.list'>): Promise<MethodResult<'doc.list'>> {
    return this.call('doc.list', params);
  }

  async 'doc.query'(params: MethodParams<'doc.query'>): Promise<MethodResult<'doc.query'>> {
    return this.call('doc.query', params);
  }

  async 'doc.validate'(
    params: MethodParams<'doc.validate'>,
  ): Promise<MethodResult<'doc.validate'>> {
    return this.call('doc.validate', params);
  }

  async 'doc.recoveries'(
    params: MethodParams<'doc.recoveries'>,
  ): Promise<MethodResult<'doc.recoveries'>> {
    return this.call('doc.recoveries', params);
  }

  async 'doc.recover'(params: MethodParams<'doc.recover'>): Promise<MethodResult<'doc.recover'>> {
    return this.call('doc.recover', params);
  }

  async 'doc.discardRecovery'(
    params: MethodParams<'doc.discardRecovery'>,
  ): Promise<MethodResult<'doc.discardRecovery'>> {
    return this.call('doc.discardRecovery', params);
  }

  async 'media.get'(params: MethodParams<'media.get'>): Promise<MethodResult<'media.get'>> {
    return this.call('media.get', params);
  }

  async 'media.add'(params: MethodParams<'media.add'>): Promise<MethodResult<'media.add'>> {
    return this.call('media.add', params);
  }

  async 'agent.list'(params: MethodParams<'agent.list'>): Promise<MethodResult<'agent.list'>> {
    return this.call('agent.list', params);
  }

  async 'agent.sessions'(
    params: MethodParams<'agent.sessions'>,
  ): Promise<MethodResult<'agent.sessions'>> {
    return this.call('agent.sessions', params);
  }

  async 'agent.load'(params: MethodParams<'agent.load'>): Promise<MethodResult<'agent.load'>> {
    return this.call('agent.load', params);
  }

  async 'agent.start'(params: MethodParams<'agent.start'>): Promise<MethodResult<'agent.start'>> {
    return this.call('agent.start', params);
  }

  async 'agent.prompt'(
    params: MethodParams<'agent.prompt'>,
  ): Promise<MethodResult<'agent.prompt'>> {
    return this.call('agent.prompt', params);
  }

  async 'agent.cancel'(
    params: MethodParams<'agent.cancel'>,
  ): Promise<MethodResult<'agent.cancel'>> {
    return this.call('agent.cancel', params);
  }

  async 'agent.setModel'(
    params: MethodParams<'agent.setModel'>,
  ): Promise<MethodResult<'agent.setModel'>> {
    return this.call('agent.setModel', params);
  }

  async 'settings.get'(
    params: MethodParams<'settings.get'>,
  ): Promise<MethodResult<'settings.get'>> {
    return this.call('settings.get', params);
  }

  async 'settings.setOpenCode'(
    params: MethodParams<'settings.setOpenCode'>,
  ): Promise<MethodResult<'settings.setOpenCode'>> {
    return this.call('settings.setOpenCode', params);
  }

  async 'settings.setCustom'(
    params: MethodParams<'settings.setCustom'>,
  ): Promise<MethodResult<'settings.setCustom'>> {
    return this.call('settings.setCustom', params);
  }

  async 'settings.setDefaultModel'(
    params: MethodParams<'settings.setDefaultModel'>,
  ): Promise<MethodResult<'settings.setDefaultModel'>> {
    return this.call('settings.setDefaultModel', params);
  }

  async 'settings.setModelImageSupport'(
    params: MethodParams<'settings.setModelImageSupport'>,
  ): Promise<MethodResult<'settings.setModelImageSupport'>> {
    return this.call('settings.setModelImageSupport', params);
  }

  async 'settings.setWebsearch'(
    params: MethodParams<'settings.setWebsearch'>,
  ): Promise<MethodResult<'settings.setWebsearch'>> {
    return this.call('settings.setWebsearch', params);
  }

  async 'settings.setAutosave'(
    params: MethodParams<'settings.setAutosave'>,
  ): Promise<MethodResult<'settings.setAutosave'>> {
    return this.call('settings.setAutosave', params);
  }

  async 'settings.setCredit'(
    params: MethodParams<'settings.setCredit'>,
  ): Promise<MethodResult<'settings.setCredit'>> {
    return this.call('settings.setCredit', params);
  }

  async 'settings.refreshModels'(
    params: MethodParams<'settings.refreshModels'>,
  ): Promise<MethodResult<'settings.refreshModels'>> {
    return this.call('settings.refreshModels', params);
  }

  async 'agent.permission.answer'(
    params: MethodParams<'agent.permission.answer'>,
  ): Promise<MethodResult<'agent.permission.answer'>> {
    return this.call('agent.permission.answer', params);
  }

  async 'agent.stop'(params: MethodParams<'agent.stop'>): Promise<MethodResult<'agent.stop'>> {
    return this.call('agent.stop', params);
  }

  private async call<M extends MethodName>(
    method: M,
    params: MethodParams<M>,
  ): Promise<MethodResult<M>> {
    await this.ready;
    const raw = await this.request(method, params);
    return METHODS[method].result.parse(raw) as MethodResult<M>;
  }

  private request(method: string, params: unknown): Promise<unknown> {
    const socket = this.socket;
    if (socket === null || socket.readyState !== WebSocket.OPEN) {
      return Promise.reject(new BackendError('rpc.closed', 'The WebSocket is not connected'));
    }

    return new Promise<unknown>((resolve, reject) => {
      const id = this.nextId;
      this.nextId += 1;
      this.pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ jsonrpc: '2.0', id, method, params }));
    });
  }

  private connect(): void {
    if (this.disposed) {
      return;
    }

    const socket = new WebSocket(this.url);
    this.socket = socket;

    socket.onopen = () => {
      // The token never goes into the URL; the first frame authenticates.
      this.request('auth', { token: this.token })
        .then(() => {
          this.attempt = 0;
          this.markReady?.();
          this.markReady = null;
        })
        .catch(() => {
          socket.close();
        });
    };

    socket.onmessage = (event: MessageEvent) => {
      this.handleMessage(event.data);
    };

    socket.onclose = () => {
      this.socket = null;
      this.failPending('rpc.disconnected', 'The WebSocket connection closed');
      this.scheduleReconnect();
    };

    socket.onerror = () => {
      socket.close();
    };
  }

  private handleMessage(data: unknown): void {
    if (typeof data !== 'string') {
      return;
    }

    let message: RpcResponse | RpcNotification;
    try {
      message = JSON.parse(data) as RpcResponse | RpcNotification;
    } catch {
      return;
    }

    if ('id' in message) {
      const pending = this.pending.get(message.id);
      if (pending === undefined) {
        return;
      }
      this.pending.delete(message.id);
      if (message.error !== undefined) {
        const messages = message.error.data?.messages;
        pending.reject(
          new BackendError(
            message.error.data?.code ?? 'rpc.error',
            message.error.message,
            messages?.ru !== undefined && messages.en !== undefined
              ? { ru: messages.ru, en: messages.en }
              : null,
          ),
        );
        return;
      }
      pending.resolve(message.result);
      return;
    }

    this.dispatchNotification(message);
  }

  private dispatchNotification(message: RpcNotification): void {
    const eventName = message.method;
    if (!isEventName(eventName)) {
      return;
    }

    const params = EVENTS[eventName].params.safeParse(message.params);
    if (!params.success) {
      return;
    }

    const set = this.handlers.get(eventName);
    if (set === undefined) {
      return;
    }
    const value: unknown = params.data;
    for (const handler of set) {
      (handler as (payload: unknown) => void)(value);
    }
  }

  private scheduleReconnect(): void {
    if (this.disposed || this.reconnectTimer !== null) {
      return;
    }

    const delay = Math.min(RECONNECT_BASE_MS * 2 ** this.attempt, RECONNECT_MAX_MS);
    this.attempt += 1;
    this.ready = new Promise<void>((resolve) => {
      this.markReady = resolve;
    });
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  private failPending(code: string, message: string): void {
    for (const pending of this.pending.values()) {
      pending.reject(new BackendError(code, message));
    }
    this.pending.clear();
  }
}

function isEventName(value: string): value is EventName {
  return Object.prototype.hasOwnProperty.call(EVENTS, value);
}
