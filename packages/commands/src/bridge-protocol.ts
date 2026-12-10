/**
 * Wire contract between a live client (`siqraft mcp --live`, `siqraft
 * <command>` with `SIQRAFT_LIVE`) and the server-side agent bridge. Both sides
 * exchange newline-delimited JSON frames; a frame is a single request or
 * response object, never a stream of bytes.
 *
 * The module lives in `@siqraft/commands` so the CLI, MCP and server share one
 * definition with no copies (K06).
 */
import type { Author, MediaCategory, NodeRef, OpCall, PackageInput, Severity } from '@siqraft/core';

import type { CreatedRefView, NodeRefView } from './refs.js';

/** Methods the bridge accepts. */
export const BRIDGE_METHODS = [
  'snapshot',
  'apply',
  'applyMany',
  'query',
  'validate',
  'mediaAdd',
  'mediaGet',
  'history',
  'undo',
  'redo',
  'revert',
  'save',
] as const;

export type BridgeMethod = (typeof BRIDGE_METHODS)[number];

/** Media metadata in a snapshot; bytes travel only through `mediaGet`. */
export interface BridgeMediaEntry {
  readonly name: string;
  readonly size: number;
}

/** The live document without media bytes and raw unknown archive entries. */
export interface BridgeSnapshot {
  readonly package: PackageInput;
  readonly media: Readonly<Record<MediaCategory, readonly BridgeMediaEntry[]>>;
}

/** A validator finding with both the machine fields and the rendered message. */
export interface BridgeIssue {
  readonly code: string;
  readonly severity: Severity;
  readonly path: string;
  readonly message: string;
  readonly params: Readonly<Record<string, string | number>>;
  readonly nodeId?: string;
}

/** One mutation report sent over the bridge. */
export interface BridgeApplyReport {
  readonly changed: readonly NodeRefView[];
  readonly created?: CreatedRefView;
  readonly issues: readonly BridgeIssue[];
  /** One entry per `applyMany` step, in request order. */
  readonly steps?: readonly { readonly created?: CreatedRefView }[];
}

/** One journal entry as the UI shows it. */
export interface BridgeHistoryEntry {
  readonly seq: number;
  readonly author: Author;
  readonly group: string;
  readonly label?: string;
  readonly changed: readonly NodeRefView[];
}

/** Result of one `undo`/`redo`/`revert` call. */
export interface BridgeHistoryChange {
  readonly seq: number;
  readonly author: Author;
  readonly changed: readonly NodeRefView[];
}

export interface BridgeHistoryOptions {
  readonly limit?: number;
  readonly author?: string;
}

export interface BridgeSaveOptions {
  readonly path?: string;
  readonly allowErrors?: boolean;
}

export interface BridgeSaveReport {
  readonly path: string;
  readonly saved: boolean;
  readonly issues: readonly BridgeIssue[];
}

/** Permission request the bridge asks the UI to confirm (INV-A6). */
export interface BridgeConfirmRequest {
  readonly kind: 'save';
  readonly path?: string;
  readonly issues: readonly BridgeIssue[];
}

export type BridgeConfirm = (sessionId: string, request: BridgeConfirmRequest) => Promise<boolean>;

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

/**
 * Frames above this size are rejected before parsing to bound memory.
 *
 * 16 MiB fits the largest media the validator allows: 10 MB of video becomes
 * ~13.3 MiB as base64 inside one JSON frame, with room for the rest of the
 * request. One frame carries one request; a bigger file is not a valid
 * package anyway.
 */
export const MAX_BRIDGE_FRAME_BYTES = 16 * 1024 * 1024;

const NEWLINE = 0x0a;

/**
 * Splits newline-delimited frames from socket chunks without re-reading the
 * whole buffer on every chunk (a 13 MiB media frame arrives as ~200 chunks).
 * The open frame is buffered as chunks and joined once, when its newline
 * arrives; the total size is checked against {@link MAX_BRIDGE_FRAME_BYTES}
 * before the join, so an oversized sender is refused early.
 */
export class BridgeFrameReader {
  private chunks: Buffer[] = [];
  private pending = 0;

  /** `side` names the direction in the too-large error: `request.tooLarge` or `response.tooLarge`. */
  constructor(private readonly side: 'request' | 'response' = 'request') {}

  /** Returns every complete frame in `chunk`; throws `request|response.tooLarge` when over the limit. */
  push(chunk: Buffer): string[] {
    const lines: string[] = [];
    let offset = 0;

    while (offset < chunk.length) {
      const newline = chunk.indexOf(NEWLINE, offset);
      if (newline < 0) {
        const rest = chunk.subarray(offset);
        this.chunks.push(rest);
        this.pending += rest.length;
        break;
      }

      const head = chunk.subarray(offset, newline);
      const size = this.pending + head.length;
      if (size > MAX_BRIDGE_FRAME_BYTES) {
        this.reset();
        throw this.tooLarge();
      }

      const line = this.chunks.length === 0 ? head : Buffer.concat([...this.chunks, head], size);
      this.chunks = [];
      this.pending = 0;
      lines.push(line.toString('utf8'));
      offset = newline + 1;
    }

    if (this.pending > MAX_BRIDGE_FRAME_BYTES) {
      this.reset();
      throw this.tooLarge();
    }
    return lines;
  }

  /** Drops the open frame after a rejection. */
  reset(): void {
    this.chunks = [];
    this.pending = 0;
  }

  private tooLarge(): BridgeProtocolError {
    return new BridgeProtocolError(`${this.side}.tooLarge`, `Bridge ${this.side} is too large`);
  }
}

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

const MEDIA_ADD = 'media.add';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** JSON-safe form of calls: `media.add` bytes become base64 under `bytes`. */
export function wireOpCalls(calls: readonly OpCall[]): unknown[] {
  return calls.map((call) => {
    if (call.op !== MEDIA_ADD || !isRecord(call.params)) {
      return call;
    }
    const data = call.params['data'];
    if (!(data instanceof Uint8Array)) {
      return call;
    }
    const rest: Record<string, unknown> = { ...call.params };
    delete rest['data'];
    return { op: call.op, params: { ...rest, bytes: Buffer.from(data).toString('base64') } };
  });
}

/** Restores `media.add` bytes after the JSON frame. */
export function unwireOpCalls(raw: readonly unknown[]): OpCall[] {
  return raw.map((value) => {
    if (!isRecord(value) || typeof value['op'] !== 'string') {
      throw new BridgeProtocolError('request.invalidParams', 'Bridge call is not an op call');
    }
    const call: OpCall = { op: value['op'], params: value['params'] };
    if (call.op !== MEDIA_ADD || !isRecord(call.params)) {
      return call;
    }
    const bytes = call.params['bytes'];
    if (typeof bytes !== 'string' || 'data' in call.params) {
      return call;
    }
    const rest: Record<string, unknown> = { ...call.params };
    delete rest['bytes'];
    return { op: call.op, params: { ...rest, data: new Uint8Array(Buffer.from(bytes, 'base64')) } };
  });
}

/** Re-exported so callers do not need a second import for ref shapes. */
export type { NodeRef };
