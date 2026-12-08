import { connect } from 'node:net';

import {
  BridgeCallError,
  MAX_BRIDGE_FRAME_BYTES,
  encodeBridgeFrame,
  parseBridgeResponse,
  type BridgeMethod,
  type BridgeResponse,
} from './bridge-protocol.js';

/** Where one live document is reachable: the server socket and a session token. */
export interface BridgeClientOptions {
  /** Unix socket path or Windows named pipe created by the server bridge. */
  readonly endpoint: string;
  /** One-time token bound to the agent session that owns this process. */
  readonly token: string;
  /** Per-request timeout; defaults to 30 seconds. */
  readonly timeoutMs?: number;
}

const DEFAULT_BRIDGE_TIMEOUT_MS = 30_000;

/**
 * One newline-delimited request over the bridge socket. Each call opens its
 * own connection, so a slow request cannot block the next one.
 */
export function requestBridge(
  options: BridgeClientOptions,
  method: BridgeMethod,
  params: unknown,
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const socket = connect(options.endpoint);
    let buffer = '';
    let settled = false;

    const finish = (error: Error | undefined, value?: unknown): void => {
      if (settled) {
        return;
      }
      settled = true;
      socket.destroy();
      if (error === undefined) {
        resolve(value);
      } else {
        reject(error);
      }
    };

    socket.setTimeout(options.timeoutMs ?? DEFAULT_BRIDGE_TIMEOUT_MS);
    socket.on('timeout', () => {
      finish(new Error(`Bridge request timed out: ${options.endpoint}`));
    });
    socket.on('error', (error) => {
      finish(error);
    });
    socket.on('close', () => {
      finish(new Error(`Bridge closed before replying: ${options.endpoint}`));
    });
    socket.on('data', (chunk: Buffer) => {
      buffer += chunk.toString('utf8');
      if (Buffer.byteLength(buffer, 'utf8') > MAX_BRIDGE_FRAME_BYTES) {
        finish(new Error('Bridge response is too large'));
        return;
      }

      const newline = buffer.indexOf('\n');
      if (newline < 0) {
        return;
      }

      const line = buffer.slice(0, newline);
      buffer = buffer.slice(newline + 1);
      try {
        const response: BridgeResponse = parseBridgeResponse(line);
        if (response.ok) {
          finish(undefined, response.result);
        } else {
          finish(new BridgeCallError(response.error));
        }
      } catch (error) {
        finish(error instanceof Error ? error : new Error(String(error)));
      }
    });

    socket.on('connect', () => {
      try {
        socket.write(encodeBridgeFrame({ token: options.token, method, params }));
      } catch (error) {
        finish(error instanceof Error ? error : new Error(String(error)));
      }
    });
  });
}
