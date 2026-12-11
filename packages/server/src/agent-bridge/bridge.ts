import { randomBytes } from 'node:crypto';
import { chmod, rm, rmdir } from 'node:fs/promises';
import { createServer, type Server, type Socket } from 'node:net';

import {
  MEDIA_CATEGORIES,
  coreQueries,
  coreRegistry,
  validate,
  type Author,
  type Issue,
  type MediaCategory,
  type NodeId,
  type OpCall,
  type Package,
  type PackageInput,
  type QueryCall,
  type CreatedRef,
} from '@siqraft/core';
import {
  BridgeFrameReader,
  describeChanged,
  describeRef,
  encodeBridgeFrame,
  issueMessage,
  newErrors,
  parseBridgeRequest,
  pathIndex,
  unwireOpCalls,
  type BridgeApplyReport,
  type BridgeConfirm,
  type BridgeErrorBody,
  type BridgeHistoryChange,
  type BridgeHistoryEntry,
  type BridgeIssue,
  type BridgeMethod,
  type BridgeRequest,
  type BridgeResponse,
  type BridgeSaveReport,
  type BridgeSnapshot,
} from '@siqraft/mcp';

import type { DocHandle, DocumentService, HistoryResult } from '../documents/index.js';
import { bridgeEndpoint, prepareEndpointDirectory } from './endpoint.js';

/** One token binding: which agent session owns which document and turn group. */
interface SessionBinding {
  readonly token: string;
  readonly sessionId: string;
  readonly docId: string;
  currentGroup?: string;
  currentLabel?: string;
}

export interface AgentBridgeOptions {
  /**
   * Application data directory; the socket lives in `<dataDir>/run`, or in a
   * short fallback under the system temp directory when that path is too long
   * for the OS `sun_path` limit.
   */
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

/**
 * Drops the shared fallback directory once its socket is gone. Another bridge
 * of the same user may still keep a socket there, and a missing directory is
 * fine, so both outcomes are expected; anything else is worth a log line.
 */
async function removeSharedSocketDirectory(dir: string): Promise<void> {
  try {
    await rmdir(dir);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== 'ENOTEMPTY' && code !== 'ENOENT') {
      console.error(`Could not remove the bridge socket directory ${dir}:`, error);
    }
  }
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
  return unwireOpCalls([{ op, params: params['params'] }])[0] as OpCall;
}

function callsFrom(params: unknown): OpCall[] {
  if (!isRecord(params) || !Array.isArray(params['calls']) || params['calls'].length === 0) {
    throw new BridgeError('request.invalidParams', 'applyMany requires a non-empty `calls` array');
  }
  return unwireOpCalls(params['calls']);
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

interface MediaParams {
  readonly category: MediaCategory;
  readonly name: string;
}

function mediaParamsFrom(params: unknown, method: string): MediaParams {
  if (!isRecord(params)) {
    throw new BridgeError('request.invalidParams', `${method} requires parameters`);
  }
  const category = params['category'];
  const name = params['name'];
  if (typeof category !== 'string' || typeof name !== 'string' || name === '') {
    throw new BridgeError('request.invalidParams', `${method} requires category and name`);
  }
  if (!(MEDIA_CATEGORIES as readonly string[]).includes(category)) {
    throw new BridgeError('request.invalidParams', `Unknown media category: ${category}`);
  }
  return { category: category as MediaCategory, name };
}

function mediaBytesFrom(params: unknown): MediaParams & { readonly bytes: Uint8Array } {
  const media = mediaParamsFrom(params, 'mediaAdd');
  const encoded = isRecord(params) ? params['bytes'] : undefined;
  if (typeof encoded !== 'string') {
    throw new BridgeError('request.invalidParams', 'mediaAdd requires base64 `bytes`');
  }
  return { ...media, bytes: new Uint8Array(Buffer.from(encoded, 'base64')) };
}

function wireIssue(issue: Issue): BridgeIssue {
  return { ...issue, message: issueMessage(issue) };
}

function changedViews(
  before: Package,
  after: Package,
  refs: Parameters<typeof describeChanged>[2],
): BridgeApplyReport['changed'] {
  return describeChanged(before, after, refs);
}

/** A continuing id generator for pure simulations; mirrors DocumentService. */
function continuingIdGenerator(pkg: Package): () => NodeId {
  let counter = 0;
  const bump = (id: string): void => {
    const match = /^n(\d+)$/u.exec(id);
    if (match?.[1] !== undefined) {
      counter = Math.max(counter, Number(match[1]));
    }
  };
  bump(pkg.id);
  for (const round of pkg.rounds) {
    bump(round.id);
    for (const theme of round.themes) {
      bump(theme.id);
      for (const question of theme.questions) {
        bump(question.id);
      }
    }
  }
  return () => {
    counter += 1;
    return `n${counter}`;
  };
}

/**
 * Server side of the live MCP/CLI bridge. It owns token bindings, the current
 * turn group and the transport; every mutation still goes through
 * DocumentService, so the document has one writer (INV-M1).
 *
 * Access is granted only to a token issued for an agent session (INV-S5).
 * Saving needs a UI confirmation through the injected `confirm` callback
 * (INV-A6); the agent never receives a file path it did not get from the user.
 */
export class AgentBridge {
  private readonly dataDir: string;
  private readonly documents: DocumentService;
  private readonly bindings = new Map<string, SessionBinding>();
  private readonly sockets = new Set<Socket>();
  private server: Server | undefined;
  private endpointValue: string | undefined;
  private endpointNamedPipe = false;
  private endpointDir: string | undefined;
  private confirm: BridgeConfirm | undefined;

  constructor(options: AgentBridgeOptions) {
    this.dataDir = options.dataDir;
    this.documents = options.documents;
  }

  /** Registers the UI confirmation dialog used by `save` (INV-A6). */
  setConfirm(handler: BridgeConfirm | undefined): void {
    this.confirm = handler;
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
    await prepareEndpointDirectory(endpoint);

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
      server.listen(endpoint.path);
    });

    if (!endpoint.namedPipe) {
      await chmod(endpoint.path, 0o600);
    }

    this.server = server;
    this.endpointValue = endpoint.path;
    this.endpointNamedPipe = endpoint.namedPipe;
    this.endpointDir = endpoint.sharedDir === true ? endpoint.dir : undefined;
    return endpoint.path;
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
    const namedPipe = this.endpointNamedPipe;
    this.endpointNamedPipe = false;
    const endpointDir = this.endpointDir;
    this.endpointDir = undefined;
    if (endpoint !== undefined && !namedPipe) {
      await rm(endpoint, { force: true });
    }
    if (endpointDir !== undefined) {
      await removeSharedSocketDirectory(endpointDir);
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
    const frames = new BridgeFrameReader();
    let rejected = false;

    socket.on('close', () => {
      this.sockets.delete(socket);
    });
    socket.on('error', () => {
      this.sockets.delete(socket);
    });
    socket.on('data', (chunk: Buffer) => {
      if (rejected) {
        return;
      }

      let lines: string[];
      try {
        lines = frames.push(chunk);
      } catch (error) {
        // Oversized frames are refused before parsing; `end()` flushes the
        // error frame, unlike `destroy()`, which could drop it.
        rejected = true;
        this.reply(socket, { ok: false, error: errorBody(error) });
        socket.end();
        return;
      }

      for (const line of lines) {
        if (line.trim() !== '') {
          void this.answer(socket, line);
        }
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
      case 'snapshot':
        return this.snapshot(binding);
      case 'apply':
        return this.applyCall(binding, opCallFrom(params));
      case 'applyMany':
        return this.applyMany(binding, callsFrom(params));
      case 'query':
        return this.queryCall(binding, queryCallFrom(params));
      case 'validate':
        return this.issues(binding);
      case 'mediaAdd':
        return this.addMedia(binding, mediaBytesFrom(params));
      case 'mediaGet':
        return this.getMedia(binding, mediaParamsFrom(params, 'mediaGet'));
      case 'history':
        return this.history(binding, params);
      case 'undo':
        return this.historyStep(binding, 'undo');
      case 'redo':
        return this.historyStep(binding, 'redo');
      case 'revert':
        return this.revertGroup(binding, params);
      case 'save':
        return this.save(binding, params);
      default:
        throw new BridgeError('request.unknownMethod', 'Unsupported bridge method');
    }
  }

  private snapshot(binding: SessionBinding): BridgeSnapshot {
    const pkg = this.requireDocument(binding).doc.pkg;
    const media = {} as Record<MediaCategory, readonly { name: string; size: number }[]>;
    for (const category of MEDIA_CATEGORIES) {
      media[category] = pkg.media[category].map((entry) => ({
        name: entry.name,
        size: entry.size,
      }));
    }
    const { media: mediaField, unknownEntries: unknown, ...rest } = pkg;
    void mediaField;
    void unknown;
    const input: PackageInput = rest;
    return { package: input, media };
  }

  private async applyCall(binding: SessionBinding, call: OpCall): Promise<BridgeApplyReport> {
    const state = this.requireDocument(binding);
    const before = state.doc.pkg;
    const beforeIssues = validate(before);
    const result = await this.documents.apply(binding.docId, call, this.meta(binding));
    const after = state.doc.pkg;

    const report: BridgeApplyReport = {
      changed: changedViews(before, after, result.changed),
      issues: this.newWireIssues(beforeIssues, after),
    };
    const created = this.createdView(result.created, before, after);
    return created === undefined ? report : { ...report, created };
  }

  private async applyMany(
    binding: SessionBinding,
    calls: readonly OpCall[],
  ): Promise<BridgeApplyReport> {
    const state = this.requireDocument(binding);
    const before = state.doc.pkg;
    const beforeIssues = validate(before);
    const simulation = this.simulate(before, calls);

    const result = await this.documents.apply(
      binding.docId,
      { op: 'batch', params: { ops: calls } },
      this.meta(binding),
    );
    const after = state.doc.pkg;

    const steps = simulation;
    const last = [...steps].reverse().find((step) => step.created !== undefined)?.created;

    return {
      changed: changedViews(before, after, result.changed),
      ...(last === undefined ? {} : { created: last }),
      issues: this.newWireIssues(beforeIssues, after),
      steps,
    };
  }

  /** Pure per-step `created` calculation; ids follow the same sequence. */
  private simulate(
    pkg: Package,
    calls: readonly OpCall[],
  ): { readonly created?: NonNullable<BridgeApplyReport['created']> }[] {
    const ctx = { newId: continuingIdGenerator(pkg) };
    const before = pathIndex(pkg);
    let current = pkg;
    const steps: { readonly created?: NonNullable<BridgeApplyReport['created']> }[] = [];

    for (const call of calls) {
      const result = coreRegistry.apply(current, call, ctx);
      const created = this.createdView(
        result.created,
        current,
        result.pkg,
        before,
        pathIndex(result.pkg),
      );
      steps.push(created === undefined ? {} : { created });
      current = result.pkg;
    }
    return steps;
  }

  private queryCall(binding: SessionBinding, call: QueryCall): unknown {
    return coreQueries.run(this.requireDocument(binding).doc.pkg, call);
  }

  private issues(binding: SessionBinding): BridgeIssue[] {
    return validate(this.requireDocument(binding).doc.pkg).map(wireIssue);
  }

  private newWireIssues(before: readonly Issue[], after: Package): BridgeIssue[] {
    return newErrors(before, validate(after)).map(wireIssue);
  }

  private async addMedia(
    binding: SessionBinding,
    media: MediaParams & { readonly bytes: Uint8Array },
  ): Promise<BridgeApplyReport> {
    return this.applyCall(binding, {
      op: 'media.add',
      params: { category: media.category, name: media.name, data: media.bytes },
    });
  }

  private getMedia(binding: SessionBinding, media: MediaParams): { readonly bytes: string } {
    const pkg = this.requireDocument(binding).doc.pkg;
    const entry = pkg.media[media.category].find((candidate) => candidate.name === media.name);
    if (entry === undefined) {
      throw new BridgeError(
        'media.notFound',
        `Media file not found: ${media.category}/${media.name}`,
      );
    }
    return { bytes: Buffer.from(entry.data()).toString('base64') };
  }

  private history(binding: SessionBinding, params: unknown): BridgeHistoryEntry[] {
    const options = isRecord(params) ? params : {};
    const state = this.requireDocument(binding);
    const index = pathIndex(state.doc.pkg);
    const limit = typeof options['limit'] === 'number' ? options['limit'] : undefined;
    const author = typeof options['author'] === 'string' ? options['author'] : undefined;

    let entries = state.doc.entries().map<BridgeHistoryEntry>((entry) => ({
      seq: entry.seq,
      author: entry.author,
      group: entry.group,
      ...(entry.label === undefined ? {} : { label: entry.label }),
      changed: entry.changed.map((ref) => describeRef(ref, index)),
    }));

    if (author !== undefined) {
      entries = entries.filter((entry) => entry.author === author);
    }
    if (limit !== undefined && limit > 0) {
      entries = entries.slice(-limit);
    }
    return entries;
  }

  private async historyStep(
    binding: SessionBinding,
    action: 'undo' | 'redo',
  ): Promise<BridgeHistoryChange | null> {
    const state = this.requireDocument(binding);
    const before = state.doc.pkg;
    const result =
      action === 'undo'
        ? await this.documents.undo(binding.docId, { author: this.author(binding) })
        : await this.documents.redo(binding.docId, { author: this.author(binding) });
    return result === undefined ? null : this.historyChange(before, state.doc.pkg, result);
  }

  private async revertGroup(
    binding: SessionBinding,
    params: unknown,
  ): Promise<BridgeHistoryChange> {
    const group = isRecord(params) ? params['group'] : undefined;
    if (typeof group !== 'string' || group === '') {
      throw new BridgeError('request.invalidParams', 'revert requires a `group` id');
    }
    const state = this.requireDocument(binding);
    const before = state.doc.pkg;
    const result = await this.documents.revertGroup(binding.docId, group, {
      author: this.author(binding),
    });
    return this.historyChange(before, state.doc.pkg, result);
  }

  private historyChange(
    before: Package,
    after: Package,
    result: HistoryResult,
  ): BridgeHistoryChange {
    return {
      seq: result.seq,
      author: result.author,
      changed: changedViews(before, after, result.changed),
    };
  }

  private async save(binding: SessionBinding, params: unknown): Promise<BridgeSaveReport> {
    const options = isRecord(params) ? params : {};
    const requested = typeof options['path'] === 'string' ? options['path'] : undefined;
    const allowErrors = options['allowErrors'] === true;
    const state = this.requireDocument(binding);
    const target = requested ?? state.path;

    const issues = validate(state.doc.pkg).map(wireIssue);
    if (this.confirm !== undefined) {
      const allowed = await this.confirm(binding.sessionId, {
        kind: 'save',
        ...(target === undefined ? {} : { path: target }),
        issues,
      });
      if (!allowed) {
        throw new BridgeError('save.denied', 'The user did not allow saving this document.');
      }
    } else {
      throw new BridgeError('save.denied', 'No permission dialog is available for this document.');
    }

    if (target === undefined) {
      throw new BridgeError('doc.noPath', 'Document has no path; save with --as');
    }

    try {
      const result = await this.documents.save(binding.docId, {
        path: target,
        ...(allowErrors ? { force: true } : {}),
      });
      return { path: result.path, saved: true, issues: result.issues.map(wireIssue) };
    } catch (error) {
      if (error instanceof Error && (error as { code?: unknown }).code === 'doc.hasErrors') {
        const failed = (error as { issues?: readonly Issue[] }).issues ?? [];
        return { path: target, saved: false, issues: failed.map(wireIssue) };
      }
      throw error;
    }
  }

  private createdView(
    created: CreatedRef | undefined,
    before: Package,
    after: Package,
    beforeIndex = pathIndex(before),
    afterIndex = pathIndex(after),
  ): BridgeApplyReport['created'] {
    if (created === undefined) {
      return undefined;
    }
    if ('category' in created) {
      return created;
    }
    return describeRef(created, new Map([...beforeIndex, ...afterIndex]));
  }

  private requireDocument(binding: SessionBinding): DocHandle {
    const state = this.documents.get(binding.docId);
    if (state === undefined) {
      throw new BridgeError('doc.notFound', `Document is not open: ${binding.docId}`);
    }
    return state;
  }

  private author(binding: SessionBinding): Author {
    return `agent:${binding.sessionId}`;
  }

  private meta(binding: SessionBinding): { author: Author; group?: string; label?: string } {
    const author = this.author(binding);
    if (binding.currentGroup === undefined) {
      return { author };
    }
    return binding.currentLabel === undefined
      ? { author, group: binding.currentGroup }
      : { author, group: binding.currentGroup, label: binding.currentLabel };
  }
}
