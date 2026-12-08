import { randomBytes } from 'node:crypto';
import { chmod, mkdir, readFile, realpath, rm } from 'node:fs/promises';
import { createServer, type Server, type Socket } from 'node:net';
import { dirname, isAbsolute, join, relative } from 'node:path';

import {
  coreQueries,
  validate,
  type Author,
  type MediaCategory,
  type OpCall,
  type QueryCall,
} from '@siqraft/core';
import {
  MAX_BRIDGE_FRAME_BYTES,
  describeChanged,
  describeCreated,
  encodeBridgeFrame,
  newErrors,
  parseBridgeRequest,
  toIssueView,
  type ApplyReport,
  type BridgeErrorBody,
  type BridgeMethod,
  type BridgeRequest,
  type BridgeResponse,
  type IssueView,
} from '@siqraft/mcp';

import type { DocHandle, DocumentService } from '../documents/index.js';

/** One token binding: which agent session owns which document and turn group. */
interface SessionBinding {
  readonly token: string;
  readonly sessionId: string;
  readonly docId: string;
  currentGroup?: string;
  currentLabel?: string;
}

export interface AgentBridgeOptions {
  /** Application data directory; the socket lives in `<dataDir>/run`. */
  readonly dataDir: string;
  readonly documents: DocumentService;
}

class BridgeError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'BridgeError';
    this.code = code;
  }
}

function errorBody(error: unknown): BridgeErrorBody {
  if (error instanceof Error) {
    const code = (error as { code?: unknown }).code;
    const path = (error as { path?: unknown }).path;
    return {
      code: typeof code === 'string' ? code : 'internal',
      message: error.message,
      ...(typeof path === 'string' ? { path } : {}),
    };
  }

  return { code: 'internal', message: String(error) };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function opCallFrom(params: unknown): OpCall {
  if (!isRecord(params)) {
    throw new BridgeError('request.invalidParams', 'apply requires an op call');
  }
  const op = params['op'];
  if (typeof op !== 'string' || op === '') {
    throw new BridgeError('request.invalidParams', 'apply requires an op name');
  }
  return { op, params: params['params'] };
}

function queryCallFrom(params: unknown): QueryCall {
  if (!isRecord(params)) {
    throw new BridgeError('request.invalidParams', 'query requires a query call');
  }
  const query = params['query'];
  if (typeof query !== 'string' || query === '') {
    throw new BridgeError('request.invalidParams', 'query requires a query name');
  }
  return { query, params: params['params'] };
}

function mediaParamsFrom(params: unknown): {
  readonly category: MediaCategory;
  readonly name: string;
  readonly path: string;
} {
  if (!isRecord(params)) {
    throw new BridgeError('request.invalidParams', 'mediaAddFromPath requires parameters');
  }
  const category = params['category'];
  const name = params['name'];
  const path = params['path'];
  if (typeof category !== 'string' || typeof name !== 'string' || typeof path !== 'string') {
    throw new BridgeError(
      'request.invalidParams',
      'mediaAddFromPath requires category, name and path',
    );
  }
  return { category: category as MediaCategory, name, path };
}

/** True when `target` is the session folder itself or a path inside it. */
function isInside(root: string, target: string): boolean {
  const rel = relative(root, target);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

/**
 * Local IPC endpoint for the live MCP bridge. Linux/macOS use a Unix socket in
 * the data directory; Windows uses a named pipe. Both are per-process random.
 */
function bridgeEndpoint(dataDir: string): string {
  const suffix = randomBytes(8).toString('hex');
  if (process.platform === 'win32') {
    return `\\\\.\\pipe\\siqraft-${suffix}`;
  }
  return join(dataDir, 'run', `mcp-${suffix}.sock`);
}

/**
 * Server side of the live MCP bridge. It owns token bindings, the current turn
 * group and the transport; every mutation still goes through DocumentService,
 * so the document has one writer (INV-M1).
 *
 * Access is granted only to a token issued for an agent session (INV-S5).
 * Media paths are resolved through `realpath` and must stay inside
 * `<dataDir>/sessions/<sessionId>` (INV-S6).
 */
export class AgentBridge {
  private readonly dataDir: string;
  private readonly documents: DocumentService;
  private readonly bindings = new Map<string, SessionBinding>();
  private readonly sockets = new Set<Socket>();
  private server: Server | undefined;
  private endpointValue: string | undefined;

  constructor(options: AgentBridgeOptions) {
    this.dataDir = options.dataDir;
    this.documents = options.documents;
  }

  /** The socket/pipe path; available after `start()`. */
  get endpoint(): string | undefined {
    return this.endpointValue;
  }

  async start(): Promise<string> {
    if (this.server !== undefined) {
      throw new Error('Agent bridge is already started');
    }

    const endpoint = bridgeEndpoint(this.dataDir);
    if (process.platform !== 'win32') {
      await mkdir(dirname(endpoint), { recursive: true });
    }

    const server = createServer((socket) => {
      this.accept(socket);
    });
    await new Promise<void>((resolve, reject) => {
      const onError = (error: Error): void => {
        server.off('listening', onListening);
        reject(error);
      };
      const onListening = (): void => {
        server.off('error', onError);
        resolve();
      };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(endpoint);
    });

    if (process.platform !== 'win32') {
      await chmod(endpoint, 0o600);
    }

    this.server = server;
    this.endpointValue = endpoint;
    return endpoint;
  }

  async close(): Promise<void> {
    const server = this.server;
    this.server = undefined;

    for (const socket of this.sockets) {
      socket.destroy();
    }
    this.sockets.clear();

    if (server !== undefined) {
      await new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
      });
    }

    const endpoint = this.endpointValue;
    this.endpointValue = undefined;
    if (endpoint !== undefined && process.platform !== 'win32') {
      await rm(endpoint, { force: true });
    }
    this.bindings.clear();
  }

  /**
   * Issues the token for one agent session and document. A session has one
   * active token: issuing again revokes the previous one.
   */
  issueToken(sessionId: string, docId: string): string {
    if (sessionId === '' || docId === '') {
      throw new Error('issueToken requires a session id and a document id');
    }

    this.revokeSession(sessionId);
    const token = randomBytes(32).toString('base64url');
    this.bindings.set(token, { token, sessionId, docId });
    return token;
  }

  revokeToken(token: string): void {
    this.bindings.delete(token);
  }

  /** Kills every token of the session, for example when the agent process ends. */
  revokeSession(sessionId: string): void {
    for (const [token, binding] of this.bindings) {
      if (binding.sessionId === sessionId) {
        this.bindings.delete(token);
      }
    }
  }

  /** Opens the journal group for one agent turn. */
  beginTurn(sessionId: string, group: string, label?: string): void {
    for (const binding of this.bindings.values()) {
      if (binding.sessionId === sessionId) {
        binding.currentGroup = group;
        if (label === undefined) {
          delete binding.currentLabel;
        } else {
          binding.currentLabel = label;
        }
      }
    }
  }

  /** Closes the group; later calls without a turn get their own journal group. */
  endTurn(sessionId: string): void {
    for (const binding of this.bindings.values()) {
      if (binding.sessionId === sessionId) {
        delete binding.currentGroup;
        delete binding.currentLabel;
      }
    }
  }

  private accept(socket: Socket): void {
    this.sockets.add(socket);
    let buffer = '';

    socket.on('close', () => {
      this.sockets.delete(socket);
    });
    socket.on('error', () => {
      this.sockets.delete(socket);
    });
    socket.on('data', (chunk: Buffer) => {
      buffer += chunk.toString('utf8');
      if (Buffer.byteLength(buffer, 'utf8') > MAX_BRIDGE_FRAME_BYTES) {
        this.reply(socket, {
          ok: false,
          error: { code: 'request.tooLarge', message: 'Bridge request is too large' },
        });
        socket.destroy();
        buffer = '';
        return;
      }

      let newline = buffer.indexOf('\n');
      while (newline >= 0) {
        const line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 1);
        if (line.trim() !== '') {
          void this.answer(socket, line);
        }
        newline = buffer.indexOf('\n');
      }
    });
  }

  private async answer(socket: Socket, line: string): Promise<void> {
    let request: BridgeRequest;
    try {
      request = parseBridgeRequest(line);
    } catch (error) {
      this.reply(socket, { ok: false, error: errorBody(error) });
      return;
    }

    const response = await this.dispatch(request);
    this.reply(socket, response);
  }

  private reply(socket: Socket, response: BridgeResponse): void {
    if (!socket.destroyed) {
      socket.write(encodeBridgeFrame(response));
    }
  }

  private async dispatch(request: BridgeRequest): Promise<BridgeResponse> {
    try {
      const binding = this.bindings.get(request.token);
      if (binding === undefined) {
        throw new BridgeError('auth.denied', 'Unknown or revoked bridge token');
      }

      const result = await this.run(binding, request.method, request.params);
      return { ok: true, result };
    } catch (error) {
      return { ok: false, error: errorBody(error) };
    }
  }

  private async run(
    binding: SessionBinding,
    method: BridgeMethod,
    params: unknown,
  ): Promise<unknown> {
    switch (method) {
      case 'apply':
        return this.applyCall(binding, opCallFrom(params));
      case 'query':
        return this.queryCall(binding, queryCallFrom(params));
      case 'validate':
        return this.validateDocument(binding);
      case 'mediaAddFromPath':
        return this.addMediaFromPath(binding, params);
      default:
        throw new BridgeError('request.unknownMethod', 'Unsupported bridge method');
    }
  }

  private async applyCall(binding: SessionBinding, call: OpCall): Promise<ApplyReport> {
    const state = this.requireDocument(binding);
    const before = state.doc.pkg;
    const beforeIssues = validate(before);
    const result = await this.documents.apply(binding.docId, call, this.meta(binding));
    const after = state.doc.pkg;

    const report: ApplyReport = {
      changed: describeChanged(before, after, result.changed),
      issues: newErrors(beforeIssues, validate(after)).map(toIssueView),
    };
    const created = describeCreated(result.created, before, after);
    return created === undefined ? report : { ...report, created };
  }

  private queryCall(binding: SessionBinding, call: QueryCall): unknown {
    return coreQueries.run(this.requireDocument(binding).doc.pkg, call);
  }

  private validateDocument(binding: SessionBinding): IssueView[] {
    return validate(this.requireDocument(binding).doc.pkg).map(toIssueView);
  }

  private async addMediaFromPath(binding: SessionBinding, params: unknown): Promise<ApplyReport> {
    const media = mediaParamsFrom(params);
    const data = await this.readSessionFile(binding.sessionId, media.path);
    return this.applyCall(binding, {
      op: 'media.add',
      params: { category: media.category, name: media.name, data },
    });
  }

  private async readSessionFile(sessionId: string, filePath: string): Promise<Uint8Array> {
    const rootPath = join(this.dataDir, 'sessions', sessionId);
    let root: string;
    try {
      root = await realpath(rootPath);
    } catch {
      throw new BridgeError(
        'media.pathOutsideSession',
        `Session folder does not exist: ${rootPath}`,
      );
    }

    let target: string;
    try {
      target = await realpath(filePath);
    } catch {
      throw new BridgeError('media.pathNotFound', `Media file does not exist: ${filePath}`);
    }

    if (!isInside(root, target)) {
      throw new BridgeError(
        'media.pathOutsideSession',
        `Media path is outside the session folder: ${filePath}`,
      );
    }

    return readFile(target);
  }

  private requireDocument(binding: SessionBinding): DocHandle {
    const state = this.documents.get(binding.docId);
    if (state === undefined) {
      throw new BridgeError('doc.notFound', `Document is not open: ${binding.docId}`);
    }
    return state;
  }

  private meta(binding: SessionBinding): { author: Author; group?: string; label?: string } {
    const author: Author = `agent:${binding.sessionId}`;
    if (binding.currentGroup === undefined) {
      return { author };
    }
    return binding.currentLabel === undefined
      ? { author, group: binding.currentGroup }
      : { author, group: binding.currentGroup, label: binding.currentLabel };
  }
}
