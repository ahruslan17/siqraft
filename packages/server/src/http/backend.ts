import { isAbsolute } from 'node:path';
import { Buffer } from 'node:buffer';

import { RequestError } from '@agentclientprotocol/sdk';
import {
  OpError,
  QueryError,
  SiqReadError,
  coreQueries,
  validate,
  type OpCall,
  type QueryCall,
  type CreatedRef,
  type NodeRef,
} from '@siqraft/core';
import {
  METHODS,
  type MethodName,
  type MethodParams,
  type MethodResult,
  type RpcErrorData,
} from '@siqraft/protocol';

import { AgentError } from '../agents/errors.js';
import { DocumentError, type DocumentService } from '../documents/index.js';
import { SettingsError } from '../settings/index.js';
import { toSnapshot } from './snapshot.js';

/** Error codes from S01 that do not come from core's own errors. */
export const RPC_ERROR_CODES = {
  invalidParams: 'op.invalidParams',
  methodNotFound: 'method.notFound',
  methodNotAvailable: 'method.notAvailable',
  docAbsolutePath: 'doc.absolutePath',
  mediaNotFound: 'media.notFound',
  internal: 'internal',
} as const;

/** A JSON-RPC error ready to be serialized. */
export class RpcError extends Error {
  readonly rpcCode: number;
  readonly data: RpcErrorData;

  constructor(rpcCode: number, message: string, data: RpcErrorData) {
    super(message);
    this.name = 'RpcError';
    this.rpcCode = rpcCode;
    this.data = data;
  }
}

/** Provider text is useful to the user, but never at an unbounded length. */
const MAX_AGENT_ERROR_MESSAGE = 1_200;

function recordOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

/**
 * X25 follow-up: an agent/provider failure travels to the UI as its own code
 * and message instead of `internal`. The message may quote the provider
 * payload, so base64 blobs and key-shaped strings are redacted first (INV-A1).
 */
export function sanitizeAgentErrorMessage(message: string): string {
  let text = message.replace(
    /data:[A-Za-z0-9.+-]*\/[A-Za-z0-9.+-]+;base64,[A-Za-z0-9+/=]+/gu,
    'data:<…>',
  );
  text = text.replace(
    /(?<![A-Za-z0-9+/=])[A-Za-z0-9+/]{200,}={0,2}(?![A-Za-z0-9+/=])/gu,
    '<base64>',
  );
  text = text.replace(/Bearer\s+\S+/giu, 'Bearer <…>');
  text = text.replace(/\boc_sk_[A-Za-z0-9_-]+/gu, 'oc_sk_<…>');
  text = text.replace(/\bsk-[A-Za-z0-9_-]{8,}/gu, 'sk-<…>');
  text = text.replace(
    /((?:api[_-]?key|access[_-]?token|refresh[_-]?token|authorization)["']?\s*[:=]\s*["']?)[^\s"',}]+/giu,
    '$1<…>',
  );
  text = text.trim();
  return text.length > MAX_AGENT_ERROR_MESSAGE
    ? `${text.slice(0, MAX_AGENT_ERROR_MESSAGE)}…`
    : text;
}

/** Code OpenCode uses for a provider 4xx; also found inside its message. */
const PROVIDER_INVALID_REQUEST = 'provider.invalid-request';

/**
 * ACP `RequestError` carries the provider's own error code in `data.code` (or
 * only in the message). The JSON-RPC numeric code is transport detail, so the
 * UI gets a stable string code instead.
 */
function agentRequestError(error: RequestError): RpcErrorReply {
  const data = recordOf(error.data);
  const nested = recordOf(data?.['error']);
  const rawCode = data?.['code'] ?? nested?.['code'];
  const message = sanitizeAgentErrorMessage(
    error.message !== ''
      ? error.message
      : typeof data?.['message'] === 'string'
        ? data['message']
        : '',
  );
  const code =
    typeof rawCode === 'string' && rawCode !== ''
      ? rawCode
      : message.includes(PROVIDER_INVALID_REQUEST)
        ? PROVIDER_INVALID_REQUEST
        : 'agent.requestFailed';
  return {
    code: -32000,
    message: message === '' ? 'Agent request failed' : message,
    data: { code },
  };
}

export interface RpcErrorReply {
  readonly code: number;
  readonly message: string;
  readonly data?: RpcErrorData;
}

interface BackendContext {
  readonly service: DocumentService;
}

type HandlerMap = {
  readonly [M in MethodName]: (
    params: MethodParams<M>,
  ) => Promise<MethodResult<M>> | MethodResult<M>;
};

const MEDIA_MIME_TYPES: Record<string, string> = {
  gif: 'image/gif',
  html: 'text/html',
  jpeg: 'image/jpeg',
  jpg: 'image/jpeg',
  js: 'text/javascript',
  mp3: 'audio/mpeg',
  mp4: 'video/mp4',
  ogg: 'audio/ogg',
  png: 'image/png',
  svg: 'image/svg+xml',
  wav: 'audio/wav',
  webm: 'video/webm',
  webp: 'image/webp',
};

/**
 * Backend API handlers over one DocumentService. Every mutating call runs
 * through the service queue; WS clients are always the `user` author.
 */
export function createHandlers(ctx: BackendContext): HandlerMap {
  const { service } = ctx;

  return {
    'doc.new': (params) => {
      const handle = service.newDoc(params.name ?? '', params.language ?? '');
      return { docId: handle.id, snapshot: toSnapshot(handle) };
    },

    'doc.open': async (params) => {
      const opened =
        'path' in params
          ? await service.open(requireAbsolute(params.path))
          : await service.openBytes(base64Bytes(params.bytes), params.name);
      return {
        docId: opened.handle.id,
        snapshot: toSnapshot(opened.handle),
        warnings: opened.warnings,
      };
    },

    'doc.save': async (params) => {
      if (params.path !== undefined) {
        requireAbsolute(params.path);
      }
      const saved = await service.save(params.docId, {
        ...(params.path === undefined ? {} : { path: params.path }),
        ...(params.force === undefined ? {} : { force: params.force }),
      });
      // The file is already on disk; bytes are only for the InProcess backend.
      return { path: saved.path, issues: saved.issues };
    },

    'doc.close': async (params) => {
      await service.close(params.docId);
      return {};
    },

    'doc.snapshot': (params) => toSnapshot(requireHandle(service, params.docId)),

    'doc.apply': async (params) => {
      const handle = requireHandle(service, params.docId);
      const result = await service.apply(params.docId, params.call as OpCall, {
        author: 'user',
        ...(params.group === undefined ? {} : { group: params.group }),
      });
      const created = nodeRefOrUndefined(result.created);
      return {
        seq: handle.doc.seq,
        changed: result.changed,
        ...(created === undefined ? {} : { created }),
      };
    },

    'doc.undo': async (params) => {
      const result = await service.undo(params.docId, { author: 'user' });
      return result === undefined ? null : { seq: result.seq };
    },

    'doc.redo': async (params) => {
      const result = await service.redo(params.docId, { author: 'user' });
      return result === undefined ? null : { seq: result.seq };
    },

    'doc.revertGroup': async (params) => {
      const result = await service.revertGroup(params.docId, params.group, { author: 'user' });
      return { seq: result.seq };
    },

    'doc.history': (params) => [...requireHandle(service, params.docId).doc.entries()],

    'doc.list': () => ({
      docs: service.list().map((handle) => ({
        docId: handle.id,
        name: handle.doc.pkg.name,
        dirty: handle.dirty,
        ...(handle.path === undefined ? {} : { path: handle.path }),
      })),
    }),

    'doc.query': (params) => {
      const handle = requireHandle(service, params.docId);
      return coreQueries.run(handle.doc.pkg, params.call as QueryCall);
    },

    'doc.validate': (params) => validate(requireHandle(service, params.docId).doc.pkg),

    // X20b: recovery journals left by a crash. Open documents are filtered out
    // by the service; the UI turns this list into the startup banner.
    'doc.recoveries': async () => ({
      recoveries: (await service.listRecoverable()).map((entry) => ({
        docId: entry.docId,
        name: entry.name,
        ...(entry.path === undefined ? {} : { path: entry.path }),
        ops: entry.ops,
        updatedAt: entry.updatedAt,
      })),
    }),

    'doc.recover': async (params) => {
      const recovered = await service.recover(params.docId, {
        ...(params.overwrite === undefined ? {} : { overwrite: params.overwrite }),
      });
      return {
        docId: recovered.handle.id,
        snapshot: toSnapshot(recovered.handle),
        warnings: recovered.warnings,
        replayed: recovered.replayed,
        ...(recovered.handle.path === undefined ? {} : { path: recovered.handle.path }),
      };
    },

    'doc.discardRecovery': async (params) => {
      await service.discardRecovery(params.docId);
      return {};
    },

    'media.get': (params) => {
      const handle = requireHandle(service, params.docId);
      const entry = handle.doc.pkg.media[params.category].find((item) => item.name === params.name);
      if (entry === undefined) {
        throw new RpcError(-32004, `Media file not found: ${params.name}`, {
          code: RPC_ERROR_CODES.mediaNotFound,
        });
      }
      return {
        mime: mediaMime(params.name),
        base64: Buffer.from(entry.data()).toString('base64'),
      };
    },

    'media.add': async (params) => {
      await service.addMediaFromBytes(
        params.docId,
        params.category,
        params.name,
        base64Bytes(params.base64),
        { author: 'user' },
      );
      return { name: params.name };
    },

    // H04: model settings are served by `settings.*`; the agent has one
    // built-in harness and takes no profile id.
    'agent.list': () => notAvailable(),
    'agent.sessions': () => notAvailable(),
    'agent.start': () => notAvailable(),
    'agent.load': () => notAvailable(),
    'agent.prompt': () => notAvailable(),
    'agent.cancel': () => notAvailable(),
    'agent.setModel': () => notAvailable(),
    'agent.permission.answer': () => notAvailable(),
    'agent.stop': () => notAvailable(),
    'settings.get': () => notAvailable(),
    'settings.setOpenCode': () => notAvailable(),
    'settings.setCustom': () => notAvailable(),
    'settings.setDefaultModel': () => notAvailable(),
    'settings.setModelImageSupport': () => notAvailable(),
    'settings.setWebsearch': () => notAvailable(),
    'settings.setAutosave': () => notAvailable(),
    'settings.setCredit': () => notAvailable(),
    'settings.refreshModels': () => notAvailable(),
  };
}

/** Validates one method call against the S01 table and runs its handler. */
export async function dispatch<M extends MethodName>(
  handlers: HandlerMap,
  name: M,
  rawParams: unknown,
): Promise<MethodResult<M>> {
  const parsed = METHODS[name].params.safeParse(rawParams);
  if (!parsed.success) {
    throw new RpcError(-32602, `Invalid params for ${name}`, {
      code: RPC_ERROR_CODES.invalidParams,
    });
  }

  const handler = handlers[name] as (params: MethodParams<M>) => Promise<MethodResult<M>>;
  const result = METHODS[name].result.safeParse(await handler(parsed.data as MethodParams<M>));
  if (!result.success) {
    throw new RpcError(-32603, `Handler returned an invalid ${name} result`, {
      code: RPC_ERROR_CODES.internal,
    });
  }
  return result.data as MethodResult<M>;
}

/** Maps an exception to a JSON-RPC error payload. */
export function toRpcError(error: unknown): RpcErrorReply {
  if (error instanceof RpcError) {
    return { code: error.rpcCode, message: error.message, data: error.data };
  }

  if (error instanceof RequestError) {
    return agentRequestError(error);
  }

  if (error instanceof AgentError) {
    // INV-A1: the message names the profile or command, never its environment.
    return { code: -32000, message: error.message, data: { code: error.code } };
  }

  if (error instanceof SettingsError) {
    // INV-A1: prepared text only; no key, URL credentials or request headers.
    return {
      code: -32000,
      message: error.message,
      data: { code: error.code, messages: error.messages },
    };
  }

  if (error instanceof DocumentError) {
    return {
      code: -32000,
      message: error.message,
      data: { code: error.code, ...(error.issues === undefined ? {} : { issues: error.issues }) },
    };
  }

  if (error instanceof OpError) {
    return { code: -32000, message: error.message, data: { code: error.code } };
  }

  if (error instanceof QueryError) {
    return { code: -32000, message: error.message, data: { code: error.code } };
  }

  if (error instanceof SiqReadError) {
    return { code: -32000, message: error.message, data: { code: error.code } };
  }

  return {
    code: -32603,
    message: 'Internal error',
    data: { code: RPC_ERROR_CODES.internal },
  };
}

function requireHandle(service: DocumentService, docId: string) {
  const handle = service.get(docId);
  if (handle === undefined) {
    throw new DocumentError('doc.notFound', `Document is not open: ${docId}`);
  }
  return handle;
}

/** `media.*` operations report a media ref; S01 only transports node refs. */
function nodeRefOrUndefined(created: CreatedRef | undefined): NodeRef | undefined {
  if (created === undefined || 'name' in created) {
    return undefined;
  }
  return created;
}

function requireAbsolute(path: string): string {
  if (!isAbsolute(path)) {
    throw new RpcError(-32602, `Path must be absolute: ${path}`, {
      code: RPC_ERROR_CODES.docAbsolutePath,
    });
  }
  return path;
}

function base64Bytes(value: string): Uint8Array {
  return Uint8Array.from(Buffer.from(value, 'base64'));
}

function mediaMime(name: string): string {
  const dot = name.lastIndexOf('.');
  const extension = dot === -1 ? '' : name.slice(dot + 1).toLowerCase();
  return MEDIA_MIME_TYPES[extension] ?? 'application/octet-stream';
}

function notAvailable(): never {
  throw new RpcError(-32601, 'Method is not available yet', {
    code: RPC_ERROR_CODES.methodNotAvailable,
  });
}
