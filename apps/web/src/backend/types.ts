import type { Backend, EventHandlers, EventName, EventParams } from '@siqraft/protocol';

export type BackendKind = 'remote' | 'inprocess';

/**
 * The UI-facing backend: the shared `Backend` methods plus a push-event
 * subscription. Events are what keeps the mirrored document in sync.
 */
export type UiBackend = Backend & {
  readonly kind: BackendKind;
  on<E extends EventName>(event: E, handler: EventHandlers[E]): () => void;
  dispose(): void;
};

/** Error with a stable code, mirroring the JSON-RPC error data of the server. */
export class BackendError extends Error {
  readonly code: string;
  /** Prepared RU/EN text for settings failures (`messages.ru|en`). */
  readonly messages: { readonly ru: string; readonly en: string } | null;

  constructor(
    code: string,
    message: string,
    messages: { readonly ru: string; readonly en: string } | null = null,
  ) {
    super(message);
    this.name = 'BackendError';
    this.code = code;
    this.messages = messages;
  }
}

export type { EventName, EventParams };
