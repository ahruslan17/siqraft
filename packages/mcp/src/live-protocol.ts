/**
 * Wire contract between `siqraft mcp --live` and the server-side agent bridge.
 * Both sides exchange newline-delimited JSON frames; a frame is a single
 * request or response object, never a stream of bytes.
 */

/** Methods the bridge accepts. There is deliberately no `save` or `export` (INV-A6). */
export const BRIDGE_METHODS = ['apply', 'query', 'validate', 'mediaAddFromPath'] as const;

export type BridgeMethod = (typeof BRIDGE_METHODS)[number];

export interface BridgeRequest {
  readonly token: string;
  readonly method: BridgeMethod;
  readonly params?: unknown;
}

export interface BridgeErrorBody {
  readonly code: string;
  readonly message: string;
  readonly path?: string;
}

export type BridgeResponse =
  | { readonly ok: true; readonly result: unknown }
  | { readonly ok: false; readonly error: BridgeErrorBody };

/** Frames above this size are rejected before parsing to bound server memory. */
export const MAX_BRIDGE_FRAME_BYTES = 1024 * 1024;

/** Stable error for a malformed frame or an unknown method. */
export class BridgeProtocolError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'BridgeProtocolError';
    this.code = code;
  }
}

export function isBridgeMethod(value: unknown): value is BridgeMethod {
  return typeof value === 'string' && (BRIDGE_METHODS as readonly string[]).includes(value);
}

export function encodeBridgeFrame(value: unknown): string {
  return `${JSON.stringify(value)}\n`;
}

export function parseBridgeRequest(line: string): BridgeRequest {
  let raw: unknown;
  try {
    raw = JSON.parse(line);
  } catch {
    throw new BridgeProtocolError('request.invalid', 'Bridge request is not valid JSON');
  }

  if (typeof raw !== 'object' || raw === null) {
    throw new BridgeProtocolError('request.invalid', 'Bridge request must be an object');
  }

  const record = raw as Record<string, unknown>;
  const token = record['token'];
  const method = record['method'];
  if (typeof token !== 'string' || token === '') {
    throw new BridgeProtocolError('request.invalid', 'Bridge request has no token');
  }
  if (!isBridgeMethod(method)) {
    throw new BridgeProtocolError('request.unknownMethod', 'Bridge request has an unknown method');
  }

  return { token, method, params: record['params'] };
}

export function parseBridgeResponse(line: string): BridgeResponse {
  let raw: unknown;
  try {
    raw = JSON.parse(line);
  } catch {
    throw new BridgeProtocolError('response.invalid', 'Bridge response is not valid JSON');
  }

  if (typeof raw !== 'object' || raw === null) {
    throw new BridgeProtocolError('response.invalid', 'Bridge response must be an object');
  }

  const record = raw as Record<string, unknown>;
  if (record['ok'] === true) {
    return { ok: true, result: record['result'] };
  }

  const error = record['error'];
  if (record['ok'] === false && typeof error === 'object' && error !== null) {
    const body = error as Record<string, unknown>;
    const code = body['code'];
    const message = body['message'];
    const path = body['path'];
    if (typeof code === 'string' && typeof message === 'string') {
      return {
        ok: false,
        error: typeof path === 'string' ? { code, message, path } : { code, message },
      };
    }
  }

  throw new BridgeProtocolError('response.invalid', 'Bridge response has an unknown shape');
}

/** Error raised by the live client when the bridge reports a business error. */
export class BridgeCallError extends Error {
  readonly code: string;
  readonly path?: string;

  constructor(body: BridgeErrorBody) {
    super(body.message);
    this.name = 'BridgeCallError';
    this.code = body.code;
    if (body.path !== undefined) {
      this.path = body.path;
    }
  }
}
