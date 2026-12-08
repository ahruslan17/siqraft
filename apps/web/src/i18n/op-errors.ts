import type { MessageParams } from './lang.js';
import type { MessageKey } from './ru.js';

type Translate = (key: MessageKey, params?: MessageParams) => string;

/** Stable core/protocol error codes with a short localized explanation. */
const CODE_KEYS: Readonly<Record<string, MessageKey>> = {
  'node.notFound': 'opNodeNotFound',
  'node.wrongKind': 'opWrongKind',
  'index.outOfRange': 'opIndexOutOfRange',
  'op.invalidParams': 'opInvalidParams',
  'op.paramNotAllowed': 'opParamNotAllowed',
  'op.rightRequired': 'opRightRequired',
  'op.unknown': 'opUnknown',
  'media.notFound': 'mediaNotFound',
};

function errorCode(error: unknown): string | null {
  if (typeof error !== 'object' || error === null || !('code' in error)) {
    return null;
  }
  const code = (error as { readonly code?: unknown }).code;
  return typeof code === 'string' ? code : null;
}

/** Localizes an operation failure; unknown codes fall back to the raw message. */
export function opErrorText(t: Translate, error: unknown): string {
  const code = errorCode(error);
  const key = code === null ? undefined : CODE_KEYS[code];
  if (key !== undefined) {
    return t(key);
  }
  return t('errorAction', { message: error instanceof Error ? error.message : String(error) });
}
