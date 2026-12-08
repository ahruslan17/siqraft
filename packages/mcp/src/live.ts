import { connect } from 'node:net';

import { OpError } from '@siqraft/core';
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';

import type { ApplyReport, McpBackend, SnapshotInfo } from './backend.js';
import type { IssueView } from './issues.js';
import type { QueryCall, OpCall } from '@siqraft/core';
import {
  BridgeCallError,
  MAX_BRIDGE_FRAME_BYTES,
  parseBridgeResponse,
  encodeBridgeFrame,
  type BridgeMethod,
} from './live-protocol.js';
import { createMcpServer } from './server.js';
import { MEDIA_ADD_OP } from './tool-definitions.js';

export interface LiveBackendOptions {
  /** Unix socket path or Windows named pipe created by the server bridge. */
  readonly endpoint: string;
  /** One-time token bound to the agent session that owns this MCP process. */
  readonly token: string;
}

const BRIDGE_REQUEST_TIMEOUT_MS = 30_000;

function requestBridge(
  options: LiveBackendOptions,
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

    socket.setTimeout(BRIDGE_REQUEST_TIMEOUT_MS);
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
        const response = parseBridgeResponse(line);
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

/** `media.add` carries a path on the wire; the bridge reads bytes from the session folder. */
function mediaPathParams(params: unknown): {
  readonly category: string;
  readonly name: string;
  readonly path: string;
} {
  if (typeof params !== 'object' || params === null) {
    throw new OpError('request.invalidParams', `${MEDIA_ADD_OP} requires parameters`);
  }

  const record = params as Record<string, unknown>;
  const category = record['category'];
  const name = record['name'];
  const path = record['path'];
  if (typeof path !== 'string' || path === '') {
    throw new OpError(`${MEDIA_ADD_OP}.path`, `${MEDIA_ADD_OP} requires a non-empty \`path\``);
  }
  if (typeof category !== 'string' || typeof name !== 'string') {
    throw new OpError(
      'request.invalidParams',
      `${MEDIA_ADD_OP} requires \`category\` and \`name\``,
    );
  }

  return { category, name, path };
}

/**
 * MCP backend that forwards every call to the running server over its local
 * bridge. It owns no document and writes no file, so `save` is absent (INV-A6).
 */
export class LiveBackend implements McpBackend {
  private readonly options: LiveBackendOptions;

  constructor(options: LiveBackendOptions) {
    this.options = options;
  }

  async apply(call: OpCall): Promise<ApplyReport> {
    if (call.op === MEDIA_ADD_OP) {
      const result = await requestBridge(
        this.options,
        'mediaAddFromPath',
        mediaPathParams(call.params),
      );
      return result as ApplyReport;
    }

    const result = await requestBridge(this.options, 'apply', call);
    return result as ApplyReport;
  }

  async query(call: QueryCall): Promise<unknown> {
    return requestBridge(this.options, 'query', call);
  }

  async validate(): Promise<IssueView[]> {
    const result = await requestBridge(this.options, 'validate', {});
    return result as IssueView[];
  }

  /**
   * The agent never learns the `.siq` path (INV-A2); the live document is
   * identified only by its display name.
   */
  snapshotInfo(): SnapshotInfo {
    return { path: 'live', name: 'live package', seq: 0, savedSeq: 0, dirty: false };
  }
}

export type ServeLiveOptions = LiveBackendOptions;

/** Runs the MCP server over stdio, backed by the server bridge. */
export async function serveLiveMcp(options: ServeLiveOptions): Promise<void> {
  const backend = new LiveBackend(options);
  const server = createMcpServer(backend);
  await server.connect(new StdioServerTransport());
}
