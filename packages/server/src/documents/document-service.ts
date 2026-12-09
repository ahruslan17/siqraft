import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { basename, dirname, join } from 'node:path';

import {
  Doc,
  coreRegistry,
  createEmptyPackage,
  createIdGenerator,
  validate,
  type Author,
  type Issue,
  type MediaCategory,
  type NodeId,
  type OpCall,
  type OpResult,
  type Package,
} from '@siqraft/core';

import type { PackageCodec } from './codec.js';
import { renameWithRetry } from './atomic-write.js';
import type { FsAdapter } from './fs-adapter.js';

export interface DocHandle {
  readonly id: string;
  readonly doc: Doc;
  path?: string;
  diskHash?: string;
  dirty: boolean;
  /** Set when a save found that the source file changed after open (INV-F10). */
  changedOnDisk: boolean;
  /** Result of the most recent save validation. */
  hasErrors: boolean;
}

export interface ChangedEvent {
  readonly docId: string;
  readonly seq: number;
  readonly changed: OpResult['changed'];
  readonly author: Author;
}

export interface SavedEvent {
  readonly docId: string;
  readonly path: string;
}

export interface SaveOptions {
  path?: string;
  force?: boolean;
}

export interface SaveResult {
  readonly path: string;
  readonly issues: Issue[];
}

export interface HistoryMeta {
  author?: Author;
}

export interface HistoryResult {
  readonly seq: number;
  readonly changed: OpResult['changed'];
  readonly author: Author;
}

export interface OpenResult {
  readonly handle: DocHandle;
  readonly warnings: Issue[];
}

export interface RecoverResult extends OpenResult {
  readonly replayed: number;
}

export interface RecoverableDocument {
  readonly docId: string;
  readonly recoveryPath: string;
  readonly path: string | undefined;
  readonly name: string;
  readonly ops: number;
  /** Journal modification time, ISO 8601. */
  readonly updatedAt: string;
}

export type DocumentErrorCode =
  | 'doc.notFound'
  | 'doc.noPath'
  | 'doc.hasErrors'
  | 'doc.changedOnDisk'
  | 'recovery.alreadyOpen'
  | 'recovery.sourceChanged'
  | 'recovery.unsupportedFs'
  | 'recovery.invalid';

/** Stable service error, mirroring the protocol error codes from S01. */
export class DocumentError extends Error {
  readonly code: DocumentErrorCode;
  readonly issues: readonly Issue[] | undefined;

  constructor(code: DocumentErrorCode, message: string, issues?: readonly Issue[]) {
    super(message);
    this.name = 'DocumentError';
    this.code = code;
    this.issues = issues;
  }
}

type RecoverySource = 'file' | 'new' | 'bytes';

interface RecoveryHeader {
  readonly path: string | null;
  readonly hash: string | null;
  readonly name: string;
  readonly source: RecoverySource;
}

interface RecoveryOperation {
  readonly seq: number;
  readonly call: OpCall;
  readonly author: Author;
  readonly group: string;
}

type RecoveryActionType = 'undo' | 'redo' | 'revertGroup';

interface RecoveryAction {
  readonly seq: number;
  readonly action: RecoveryActionType;
  readonly groupId?: string;
  readonly author: Author;
}

type RecoveryEntry = RecoveryOperation | RecoveryAction;

interface DocState extends DocHandle {
  readonly name: string;
  source: RecoverySource;
  readonly createdAt: Date;
  recoveryHeader: RecoveryHeader;
  recoveryLines: string[];
  /** Set when the in-memory journal is newer than the file on disk. */
  recoveryDirty: boolean;
  /** Timestamp of the last journal flush; pads the coalescing window. */
  recoveryLastFlushAt: number;
  /** Detached flusher, so operations do not block on `fsync`. */
  recoveryWriter: Promise<void> | undefined;
  /** Skip the coalescing delay for the next writer iteration. */
  recoveryForce: boolean;
  /** Resolves the writer's coalescing sleep early. */
  recoveryWake: (() => void) | undefined;
  /** Last detached journal write failure, surfaced by the next awaited flush. */
  recoveryError: unknown;
  queue: Promise<void>;
}

interface ParsedRecovery {
  readonly header: RecoveryHeader;
  readonly operationLines: string[];
}

interface EventPayloads {
  changed: ChangedEvent;
  saved: SavedEvent;
}

const RECOVERY_DIR = 'recovery';
const BYTES_TAG = '$bytes';
/**
 * Sidecar with the original package bytes of a document opened from memory.
 * The journal header stores its SHA-256, so recovery can verify the source is
 * the exact bytes the operations were applied to.
 */
const BYTES_SUFFIX = '.base.siq';

/**
 * Minimum spacing between journal `fsync`s while a stream of operations is
 * arriving. Trailing writes are never delayed past this window, so the last
 * operation reaches the disk well within one second.
 */
export const RECOVERY_FLUSH_INTERVAL_MS = 300;

interface ServiceOptions {
  readonly fs: FsAdapter;
  readonly dataDir: string;
  readonly codec: PackageCodec;
  readonly clock?: () => Date;
  /** Test seam; production keeps `RECOVERY_FLUSH_INTERVAL_MS`. */
  readonly recoveryFlushIntervalMs?: number;
}

export class DocumentService {
  private readonly fs: FsAdapter;
  private readonly dataDir: string;
  private readonly codec: PackageCodec;
  private readonly clock: () => Date;
  private readonly recoveryFlushIntervalMs: number;
  private readonly documents = new Map<string, DocState>();
  private readonly changedListeners = new Set<(event: ChangedEvent) => void>();
  private readonly savedListeners = new Set<(event: SavedEvent) => void>();

  constructor(opts: ServiceOptions) {
    this.fs = opts.fs;
    this.dataDir = opts.dataDir;
    this.codec = opts.codec;
    this.clock = opts.clock ?? (() => new Date());
    this.recoveryFlushIntervalMs = opts.recoveryFlushIntervalMs ?? RECOVERY_FLUSH_INTERVAL_MS;
  }

  newDoc(name = ''): DocHandle {
    const newId = createIdGenerator();
    const pkg = createEmptyPackage(newId, name);
    const id = randomUUID();
    const doc = new Doc(pkg, coreRegistry, { newId });
    const state = this.createState({
      id,
      doc,
      name,
      source: 'new',
      header: { path: null, hash: null, name, source: 'new' },
    });
    this.documents.set(id, state);
    return state;
  }

  async open(path: string): Promise<OpenResult> {
    const bytes = await this.fs.readFile(path);
    return this.openDecoded(path, bytes, 'file');
  }

  /**
   * Opens a package that did not come from a file path (drag-and-drop, protocol
   * bytes). The bytes are kept next to the journal, so recovery can rebuild the
   * document until the first save gives it a real path.
   */
  async openBytes(bytes: Uint8Array, name: string): Promise<OpenResult> {
    return this.openDecoded(name, bytes, 'bytes');
  }

  apply(docId: string, call: OpCall, meta: { author: Author; group?: string }): Promise<OpResult> {
    const state = this.requireDocument(docId);
    return this.enqueue(state, () => {
      const result = state.doc.apply(call, meta);
      const entries = state.doc.entries();
      const entry = entries[entries.length - 1];
      if (entry !== undefined) {
        this.appendRecovery(state, {
          seq: entry.seq,
          call: entry.call,
          author: entry.author,
          group: entry.group,
        } satisfies RecoveryOperation);
      }
      state.dirty = true;
      this.requestRecoveryFlush(state);
      this.emitChanged({
        docId: state.id,
        seq: state.doc.seq,
        changed: result.changed,
        author: meta.author,
      });
      return result;
    });
  }

  undo(docId: string, meta: HistoryMeta = {}): Promise<HistoryResult | undefined> {
    const state = this.requireDocument(docId);
    return this.enqueue(state, () => {
      const entries = state.doc.undo();
      if (entries === undefined) {
        return undefined;
      }

      const author = meta.author ?? 'user';
      state.dirty = true;
      this.appendRecovery(state, {
        seq: state.doc.seq,
        action: 'undo',
        author,
      } satisfies RecoveryAction);
      this.requestRecoveryFlush(state);

      const result: HistoryResult = {
        seq: state.doc.seq,
        changed: entries.flatMap((entry) => entry.changed),
        author,
      };
      this.emitChanged({ docId: state.id, ...result });
      return result;
    });
  }

  redo(docId: string, meta: HistoryMeta = {}): Promise<HistoryResult | undefined> {
    const state = this.requireDocument(docId);
    return this.enqueue(state, () => {
      const author = meta.author ?? 'user';
      const entries = state.doc.redo({ author });
      if (entries === undefined) {
        return undefined;
      }

      state.dirty = true;
      this.appendRecovery(state, {
        seq: state.doc.seq,
        action: 'redo',
        author,
      } satisfies RecoveryAction);
      this.requestRecoveryFlush(state);

      const result: HistoryResult = {
        seq: state.doc.seq,
        changed: entries.flatMap((entry) => entry.changed),
        author,
      };
      this.emitChanged({ docId: state.id, ...result });
      return result;
    });
  }

  revertGroup(docId: string, groupId: string, meta: HistoryMeta = {}): Promise<HistoryResult> {
    const state = this.requireDocument(docId);
    return this.enqueue(state, () => {
      const before = state.doc.entries().length;
      const author = meta.author ?? 'user';
      state.doc.revertGroup(groupId, { author });

      const added = state.doc.entries().slice(before);
      state.dirty = true;
      this.appendRecovery(state, {
        seq: state.doc.seq,
        action: 'revertGroup',
        groupId,
        author,
      } satisfies RecoveryAction);
      this.requestRecoveryFlush(state);

      const result: HistoryResult = {
        seq: state.doc.seq,
        changed: added.flatMap((entry) => entry.changed),
        author,
      };
      this.emitChanged({ docId: state.id, ...result });
      return result;
    });
  }

  addMediaFromBytes(
    docId: string,
    category: MediaCategory,
    name: string,
    data: Uint8Array,
    meta: { author: Author; group?: string },
  ): Promise<OpResult> {
    return this.apply(docId, { op: 'media.add', params: { category, name, data } }, meta);
  }

  save(docId: string, opts: SaveOptions = {}): Promise<SaveResult> {
    const state = this.requireDocument(docId);
    return this.enqueue(state, async () => {
      const target = opts.path ?? state.path;
      if (target === undefined) {
        throw new DocumentError('doc.noPath', 'Document has no path; pass one to save');
      }

      const samePath = state.path === target;
      if (samePath && state.diskHash !== undefined && opts.force !== true) {
        const disk = await this.readIfPresent(target);
        if (disk === undefined || sha256(disk) !== state.diskHash) {
          state.changedOnDisk = true;
          throw new DocumentError(
            'doc.changedOnDisk',
            `File changed on disk since it was opened: ${target}`,
          );
        }
      }

      const issues = validate(state.doc.pkg);
      const errors = issues.filter((issue) => issue.severity === 'error');
      state.hasErrors = errors.length > 0;
      if (errors.length > 0 && opts.force !== true) {
        throw new DocumentError(
          'doc.hasErrors',
          'Package has validation errors; save with force to write it anyway',
          errors,
        );
      }

      const bytes = this.codec.write(state.doc.pkg);
      await this.writeAtomically(target, bytes);

      const previousSource = state.source;
      const hash = sha256(bytes);
      state.path = target;
      state.diskHash = hash;
      state.dirty = false;
      state.changedOnDisk = false;
      // After a successful save the journal restarts from the fresh file:
      // the header points at the new bytes and there is nothing left to replay.
      // Keeping the older header/ops would make `recover()` reject the journal
      // with "Source changed since the recovery journal was written".
      state.source = 'file';
      state.recoveryHeader = { path: target, hash, name: basename(target), source: 'file' };
      state.recoveryLines = [];
      state.recoveryDirty = true;
      await this.flushRecoveryNow(state).catch(() => {
        // The `.siq` is already durable; a journal failure must not turn a
        // successful save into an error. The dirty journal is retried by the
        // next operation and by the next awaited flush.
      });
      if (previousSource === 'bytes') {
        await safeUnlink(this.fs, this.bytesPath(state.id));
      }

      this.emitSaved({ docId: state.id, path: target });
      return { path: target, issues };
    });
  }

  /** Forces pending journal writes to disk; used by tests and orderly shutdown. */
  async flushRecovery(docId?: string): Promise<void> {
    if (docId !== undefined) {
      await this.flushRecoveryNow(this.requireDocument(docId));
      return;
    }
    for (const state of this.documents.values()) {
      await this.flushRecoveryNow(state);
    }
  }

  async close(docId: string): Promise<void> {
    const state = this.documents.get(docId);
    if (state === undefined) {
      return;
    }
    this.documents.delete(docId);
    await this.enqueue(state, async () => {
      await this.settleRecoveryWriter(state);
      await this.deleteRecovery(state);
    });
  }

  list(): DocHandle[] {
    return [...this.documents.values()];
  }

  get(docId: string): DocHandle | undefined {
    return this.documents.get(docId);
  }

  on<K extends keyof EventPayloads>(event: K, fn: (event: EventPayloads[K]) => void): () => void {
    if (event === 'changed') {
      const listener = fn as (event: ChangedEvent) => void;
      this.changedListeners.add(listener);
      return () => {
        this.changedListeners.delete(listener);
      };
    }

    const listener = fn as (event: SavedEvent) => void;
    this.savedListeners.add(listener);
    return () => {
      this.savedListeners.delete(listener);
    };
  }

  async listRecoverable(): Promise<RecoverableDocument[]> {
    // Journals are written with a short coalescing delay; reading recovery
    // state must observe everything the service has already accepted.
    for (const state of this.documents.values()) {
      await this.flushRecoveryNow(state);
    }

    const dir = this.recoveryDir();
    let names: string[];
    const readdir = this.fs.readdir?.bind(this.fs);
    if (readdir === undefined) {
      throw new DocumentError(
        'recovery.unsupportedFs',
        'The filesystem adapter does not support readdir',
      );
    }
    try {
      names = await readdir(dir);
    } catch (error) {
      if (errorCode(error) === 'ENOENT') {
        return [];
      }
      throw error;
    }

    const result: RecoverableDocument[] = [];
    for (const fileName of names.sort()) {
      if (!fileName.endsWith('.jsonl')) {
        continue;
      }

      const docId = fileName.slice(0, -'.jsonl'.length);
      // A journal of an open document belongs to the running service: it is not
      // a crash leftover and must not appear in the recovery banner.
      if (this.documents.has(docId)) {
        continue;
      }

      const recoveryPath = join(dir, fileName);
      try {
        const parsed = parseRecovery(await this.fs.readFile(recoveryPath));
        // `save` keeps the journal but resets it to a header with no operations;
        // there is nothing to replay, so such journals are not recoverable.
        if (parsed.operationLines.length === 0) {
          continue;
        }
        const stat = await this.fs.stat(recoveryPath);
        result.push({
          docId,
          recoveryPath,
          path: parsed.header.path ?? undefined,
          name: parsed.header.name,
          ops: parsed.operationLines.length,
          updatedAt: new Date(stat?.mtimeMs ?? this.now()).toISOString(),
        });
      } catch {
        // A corrupt journal must not hide the other recoverable documents.
      }
    }
    return result;
  }

  /**
   * Deletes journals that no longer carry operations (written by `save` or by
   * opening a document before its first edit). Best-effort and safe to call at
   * startup: a failure to remove one journal leaves it for the next run.
   */
  async pruneEmptyRecoveries(): Promise<void> {
    const readdir = this.fs.readdir?.bind(this.fs);
    if (readdir === undefined) {
      return;
    }

    const dir = this.recoveryDir();
    let names: string[];
    try {
      names = await readdir(dir);
    } catch {
      return;
    }

    for (const fileName of names) {
      if (!fileName.endsWith('.jsonl')) {
        continue;
      }
      const docId = fileName.slice(0, -'.jsonl'.length);
      if (this.documents.has(docId)) {
        continue;
      }
      const recoveryPath = join(dir, fileName);
      try {
        const parsed = parseRecovery(await this.fs.readFile(recoveryPath));
        if (
          parsed.operationLines.length === 0 &&
          (await this.sourceMatches(docId, parsed.header))
        ) {
          await safeUnlink(this.fs, recoveryPath);
          await safeUnlink(this.fs, this.bytesPath(docId));
        }
      } catch {
        // Corrupt or unreadable journal: leave it for the manual recovery flow.
      }
    }
  }

  /** Whether the journal source is still the exact file or sidecar it pins. */
  private async sourceMatches(docId: string, header: RecoveryHeader): Promise<boolean> {
    if (header.source === 'new') {
      return true;
    }
    const path = header.source === 'file' ? header.path : this.bytesPath(docId);
    if (path === null) {
      return false;
    }
    try {
      const bytes = await this.fs.readFile(path);
      return header.hash === null || sha256(bytes) === header.hash;
    } catch {
      return false;
    }
  }

  /**
   * Deletes one recovery journal from disk. Only the journal file is touched;
   * the source `.siq` and the sidecar of an already open document are separate.
   */
  async discardRecovery(docId: string): Promise<void> {
    if (docId === '' || basename(docId) !== docId) {
      throw new DocumentError('recovery.invalid', `Invalid recovery id: ${docId}`);
    }
    await safeUnlink(this.fs, this.recoveryPath(docId));
    await safeUnlink(this.fs, this.bytesPath(docId));
  }

  /**
   * Reopens the source recorded in a recovery journal and replays its operations.
   * `file` is either the journal path from `listRecoverable()` or a document id.
   * When the source changed after the crash, `overwrite` replays the journal over
   * the current file; without it the call fails with `recovery.sourceChanged`.
   */
  async recover(file: string, opts: { overwrite?: boolean } = {}): Promise<RecoverResult> {
    const recoveryPath = await this.resolveRecoveryPath(file);
    const parsed = parseRecovery(await this.fs.readFile(recoveryPath));
    const docId = basename(recoveryPath, '.jsonl');
    if (this.documents.has(docId)) {
      throw new DocumentError('recovery.alreadyOpen', `Document is already open: ${docId}`);
    }

    const header = parsed.header;
    let pkg: Package;
    let warnings: Issue[] = [];
    let diskHash: string | undefined;
    let sourcePath: string | undefined;
    let overwrittenHeader: RecoveryHeader | undefined;

    if (header.source === 'file') {
      if (header.path === null) {
        throw new DocumentError('recovery.invalid', 'Recovery header has no source path');
      }
      const bytes = await this.fs.readFile(header.path);
      const hash = sha256(bytes);
      if (header.hash !== null && header.hash !== hash) {
        if (opts.overwrite !== true) {
          throw new DocumentError(
            'recovery.sourceChanged',
            `Source changed since the recovery journal was written: ${header.path}`,
          );
        }
        // The journal is replayed over the current bytes and the header is
        // rewritten to point at them; the next crash must match this file.
        overwrittenHeader = { ...header, hash };
      }
      const read = this.codec.read(bytes);
      pkg = read.package;
      warnings = read.warnings;
      diskHash = hash;
      sourcePath = header.path;
    } else if (header.source === 'new') {
      pkg = createEmptyPackage(createIdGenerator(), header.name);
    } else {
      const basePath = this.bytesPath(docId);
      const bytes = await this.readBytesSource(basePath);
      const hash = sha256(bytes);
      if (header.hash !== null && header.hash !== hash) {
        throw new DocumentError(
          'recovery.invalid',
          `Source bytes changed since the recovery journal was written: ${basePath}`,
        );
      }
      const read = this.codec.read(bytes);
      pkg = read.package;
      warnings = read.warnings;
    }

    const newId = createContinuingIdGenerator(pkg);
    const doc = new Doc(pkg, coreRegistry, { newId });
    for (const line of parsed.operationLines) {
      const entry = parseRecoveryEntry(line);
      if ('action' in entry) {
        switch (entry.action) {
          case 'undo':
            doc.undo();
            break;
          case 'redo':
            doc.redo({ author: entry.author });
            break;
          case 'revertGroup':
            if (entry.groupId === undefined) {
              throw new DocumentError(
                'recovery.invalid',
                'revertGroup recovery entry has no group id',
              );
            }
            doc.revertGroup(entry.groupId, { author: entry.author });
            break;
        }
      } else {
        doc.apply(entry.call, {
          author: entry.author,
          group: entry.group,
        });
      }
    }

    const state = this.createState({
      id: docId,
      doc,
      name: header.name,
      source: header.source,
      header,
    });
    state.recoveryLines = parsed.operationLines;
    state.dirty = parsed.operationLines.length > 0;
    if (diskHash !== undefined) {
      state.diskHash = diskHash;
    }
    if (sourcePath !== undefined) {
      state.path = sourcePath;
    }
    if (overwrittenHeader !== undefined) {
      state.recoveryHeader = overwrittenHeader;
      // The journal on disk still points at the previous bytes; rewrite it so a
      // later crash replays against the file the document was recovered over.
      state.recoveryDirty = true;
      await this.flushRecoveryNow(state).catch(() => {
        // Recovery itself succeeded in memory; a failed header rewrite is
        // retried by the next operation and the next awaited flush.
      });
    }
    this.documents.set(docId, state);

    return {
      handle: state,
      warnings,
      replayed: parsed.operationLines.length,
    };
  }

  private async openDecoded(
    path: string,
    bytes: Uint8Array,
    source: RecoverySource,
  ): Promise<OpenResult> {
    const decoded = this.codec.read(bytes);
    const id = randomUUID();
    const hash = sha256(bytes);
    const name = source === 'file' ? basename(path) : path;
    const header: RecoveryHeader = {
      path: source === 'file' ? path : null,
      // `bytes` documents keep their original package next to the journal and
      // pin it by hash, so recovery can replay operations on the same model.
      hash: source === 'new' ? null : hash,
      name,
      source,
    };
    const newId = createContinuingIdGenerator(decoded.package);
    const doc = new Doc(decoded.package, coreRegistry, { newId });
    const state = this.createState({
      id,
      doc,
      name,
      source,
      header,
    });
    if (source === 'file') {
      state.path = path;
      state.diskHash = hash;
    }
    if (source === 'bytes') {
      await this.writeBytesSource(state, bytes);
    }
    if (source !== 'new') {
      // The header must exist before the first operation; failure to write it
      // means we cannot promise recovery, so the document is not opened.
      try {
        await this.writeInitialRecovery(state);
      } catch (error) {
        if (source === 'bytes') {
          await safeUnlink(this.fs, this.bytesPath(state.id));
        }
        throw error;
      }
    }
    this.documents.set(id, state);

    return { handle: state, warnings: decoded.warnings };
  }

  private createState(opts: {
    id: string;
    doc: Doc;
    name: string;
    source: RecoverySource;
    header: RecoveryHeader;
  }): DocState {
    return {
      id: opts.id,
      doc: opts.doc,
      dirty: false,
      changedOnDisk: false,
      hasErrors: false,
      name: opts.name,
      source: opts.source,
      createdAt: this.clock(),
      recoveryHeader: opts.header,
      recoveryLines: [],
      recoveryDirty: false,
      recoveryLastFlushAt: 0,
      recoveryWriter: undefined,
      recoveryForce: false,
      recoveryWake: undefined,
      recoveryError: undefined,
      queue: Promise.resolve(),
    };
  }

  private requireDocument(docId: string): DocState {
    const state = this.documents.get(docId);
    if (state === undefined) {
      throw new DocumentError('doc.notFound', `Document is not open: ${docId}`);
    }
    return state;
  }

  private enqueue<T>(state: DocState, task: () => T | Promise<T>): Promise<T> {
    const run = state.queue.then(task, task);
    state.queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private async writeInitialRecovery(state: DocState): Promise<void> {
    state.recoveryLines = [];
    state.recoveryDirty = true;
    await this.flushRecoveryNow(state);
  }

  private appendRecovery(state: DocState, entry: RecoveryEntry): void {
    state.recoveryLines.push(JSON.stringify(entry, recoveryReplacer));
  }

  /**
   * Marks the journal dirty and starts a detached writer. Operations never wait
   * for `fsync`; consecutive edits are coalesced into one journal rewrite per
   * `recoveryFlushIntervalMs` window, and the last edit is always flushed no
   * later than that window.
   */
  private requestRecoveryFlush(state: DocState): void {
    state.recoveryDirty = true;
    if (state.recoveryWriter !== undefined) {
      return;
    }
    state.recoveryWriter = this.runRecoveryWriter(state).finally(() => {
      state.recoveryWriter = undefined;
    });
  }

  private async runRecoveryWriter(state: DocState): Promise<void> {
    while (state.recoveryDirty) {
      const forced = state.recoveryForce;
      state.recoveryForce = false;
      const waitMs = forced
        ? 0
        : state.recoveryLastFlushAt + this.recoveryFlushIntervalMs - this.now();
      if (waitMs > 0) {
        await this.waitForNextFlush(state, waitMs);
      }
      if (!state.recoveryDirty) {
        return;
      }

      state.recoveryDirty = false;
      state.recoveryLastFlushAt = this.now();
      try {
        await this.writeRecovery(state);
        state.recoveryError = undefined;
      } catch (error) {
        // Keep the journal dirty so the next operation retries; the error is
        // rethrown from the next flush that somebody awaits.
        state.recoveryError = error;
        state.recoveryDirty = true;
        return;
      }
    }
  }

  /** Sleeps for the coalescing window unless an awaited flush wakes us up. */
  private async waitForNextFlush(state: DocState, ms: number): Promise<void> {
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        state.recoveryWake = undefined;
        resolve();
      }, ms);
      state.recoveryWake = () => {
        clearTimeout(timer);
        state.recoveryWake = undefined;
        resolve();
      };
    });
  }

  private wakeRecoveryWriter(state: DocState): void {
    state.recoveryWake?.();
  }

  private async awaitRecoveryWriter(state: DocState): Promise<void> {
    const writer = state.recoveryWriter;
    if (writer !== undefined) {
      await writer;
    }
  }

  /** Ends any pending coalescing sleep so the writer finishes right away. */
  private async settleRecoveryWriter(state: DocState): Promise<void> {
    if (state.recoveryDirty) {
      state.recoveryForce = true;
      this.wakeRecoveryWriter(state);
    }
    await this.awaitRecoveryWriter(state);
  }

  /** Writes the current journal synchronously (still atomically). */
  private async flushRecoveryNow(state: DocState): Promise<void> {
    await this.settleRecoveryWriter(state);
    if (!state.recoveryDirty) {
      this.throwRecoveryError(state);
      return;
    }

    state.recoveryForce = false;
    state.recoveryDirty = false;
    state.recoveryLastFlushAt = this.now();
    try {
      await this.writeRecovery(state);
      state.recoveryError = undefined;
    } catch (error) {
      state.recoveryError = error;
      state.recoveryDirty = true;
      throw error;
    }
  }

  private throwRecoveryError(state: DocState): void {
    if (state.recoveryError === undefined) {
      return;
    }
    const error = state.recoveryError;
    state.recoveryError = undefined;
    throw error instanceof Error ? error : new Error('Recovery journal write failed');
  }

  private async writeRecovery(state: DocState): Promise<void> {
    await this.fs.mkdir(this.recoveryDir());
    const content = [JSON.stringify(state.recoveryHeader), ...state.recoveryLines].join('\n');
    await this.writeAtomically(this.recoveryPath(state.id), utf8(`${content}\n`));
  }

  private async writeBytesSource(state: DocState, bytes: Uint8Array): Promise<void> {
    await this.fs.mkdir(this.recoveryDir());
    await this.writeAtomically(this.bytesPath(state.id), bytes);
  }

  private async readBytesSource(path: string): Promise<Uint8Array> {
    try {
      return await this.fs.readFile(path);
    } catch (error) {
      if (errorCode(error) === 'ENOENT') {
        throw new DocumentError(
          'recovery.invalid',
          `Recovery journal has no source bytes: ${path}`,
        );
      }
      throw error;
    }
  }

  private async deleteRecovery(state: DocState): Promise<void> {
    await safeUnlink(this.fs, this.recoveryPath(state.id));
    await safeUnlink(this.fs, this.bytesPath(state.id));
  }

  private async writeAtomically(path: string, bytes: Uint8Array): Promise<void> {
    const directory = dirname(path);
    const temp = join(
      directory,
      `.${basename(path)}.siqraft-tmp-${randomBytes(6).toString('hex')}`,
    );

    try {
      await this.fs.writeFile(temp, bytes);
      await this.fs.fsync(temp);
      await renameWithRetry(this.fs, temp, path);
    } catch (error) {
      await safeUnlink(this.fs, temp);
      throw error;
    }

    await this.fs.fsyncDirectory(directory);
  }

  private async readIfPresent(path: string): Promise<Uint8Array | undefined> {
    const stat = await this.fs.stat(path);
    if (stat === undefined) {
      return undefined;
    }
    return this.fs.readFile(path);
  }

  private async resolveRecoveryPath(file: string): Promise<string> {
    const stat = await this.fs.stat(file);
    if (stat !== undefined) {
      return file;
    }
    return join(this.recoveryDir(), `${file}.jsonl`);
  }

  private recoveryDir(): string {
    return join(this.dataDir, RECOVERY_DIR);
  }

  private recoveryPath(docId: string): string {
    return join(this.recoveryDir(), `${docId}.jsonl`);
  }

  private bytesPath(docId: string): string {
    return join(this.recoveryDir(), `${docId}${BYTES_SUFFIX}`);
  }

  private now(): number {
    return this.clock().getTime();
  }

  private emitChanged(event: ChangedEvent): void {
    for (const listener of this.changedListeners) {
      listener(event);
    }
  }

  private emitSaved(event: SavedEvent): void {
    for (const listener of this.savedListeners) {
      listener(event);
    }
  }
}

function utf8(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function errorCode(error: unknown): string | undefined {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code: unknown = error.code;
    return typeof code === 'string' ? code : undefined;
  }
  return undefined;
}

async function safeUnlink(fs: FsAdapter, path: string): Promise<void> {
  try {
    await fs.unlink(path);
  } catch {
    // Best-effort cleanup: the file may already be gone.
  }
}

function recoveryReplacer(_key: string, value: unknown): unknown {
  if (value instanceof Uint8Array) {
    return { [BYTES_TAG]: Buffer.from(value).toString('base64') };
  }
  return value;
}

function recoveryReviver(_key: string, value: unknown): unknown {
  if (typeof value === 'object' && value !== null && BYTES_TAG in value) {
    const encoded = (value as Record<string, unknown>)[BYTES_TAG];
    if (typeof encoded === 'string') {
      return new Uint8Array(Buffer.from(encoded, 'base64'));
    }
  }
  return value;
}

function parseRecovery(text: Uint8Array): ParsedRecovery {
  const lines = new TextDecoder().decode(text).split('\n');
  const nonEmpty = lines.filter((line) => line.trim() !== '');
  const headerLine = nonEmpty[0];
  if (headerLine === undefined) {
    throw new DocumentError('recovery.invalid', 'Recovery journal is empty');
  }

  const header = parseHeader(headerLine);
  const operationLines: string[] = [];
  for (let index = 1; index < nonEmpty.length; index += 1) {
    const line = nonEmpty[index];
    if (line === undefined) {
      continue;
    }
    try {
      parseRecoveryEntry(line);
      operationLines.push(line);
    } catch (error) {
      // A crash may leave the last line incomplete; earlier lines are intact.
      if (index === nonEmpty.length - 1) {
        break;
      }
      throw error;
    }
  }

  return { header, operationLines };
}

function parseHeader(line: string): RecoveryHeader {
  const raw: unknown = JSON.parse(line);
  if (typeof raw !== 'object' || raw === null) {
    throw new DocumentError('recovery.invalid', 'Recovery header is not an object');
  }

  const record = raw as Record<string, unknown>;
  const path = record.path;
  const hash = record.hash;
  const name = record.name;
  const source = record.source;

  if (
    (path !== null && typeof path !== 'string') ||
    (hash !== null && typeof hash !== 'string') ||
    typeof name !== 'string' ||
    (source !== 'file' && source !== 'new' && source !== 'bytes')
  ) {
    throw new DocumentError('recovery.invalid', 'Recovery header is malformed');
  }

  return { path, hash, name, source };
}

function parseRecoveryEntry(line: string): RecoveryEntry {
  const raw: unknown = JSON.parse(line, recoveryReviver);
  if (typeof raw !== 'object' || raw === null) {
    throw new DocumentError('recovery.invalid', 'Recovery entry is not an object');
  }

  const record = raw as Record<string, unknown>;
  if (typeof record.seq !== 'number' || typeof record.author !== 'string') {
    throw new DocumentError('recovery.invalid', 'Recovery entry is malformed');
  }

  if (typeof record.action === 'string') {
    if (record.action !== 'undo' && record.action !== 'redo' && record.action !== 'revertGroup') {
      throw new DocumentError('recovery.invalid', 'Unknown recovery action');
    }
    if (record.action === 'revertGroup' && typeof record.groupId !== 'string') {
      throw new DocumentError('recovery.invalid', 'revertGroup recovery entry has no group id');
    }

    return record.action === 'revertGroup'
      ? {
          seq: record.seq,
          action: 'revertGroup',
          groupId: record.groupId as string,
          author: record.author as Author,
        }
      : {
          seq: record.seq,
          action: record.action,
          author: record.author as Author,
        };
  }

  if (typeof record.group !== 'string' || typeof record.call !== 'object' || record.call === null) {
    throw new DocumentError('recovery.invalid', 'Recovery operation is malformed');
  }

  return {
    seq: record.seq,
    call: record.call as OpCall,
    author: record.author as Author,
    group: record.group,
  };
}

/**
 * Core's `readPackage` assigns ids from its own `n1...` sequence. Ops applied
 * afterwards must continue after the highest existing id, otherwise a new node
 * would reuse an id already present in the package.
 */
function createContinuingIdGenerator(pkg: Package): () => NodeId {
  let counter = maxNodeNumber(pkg);
  return () => {
    counter += 1;
    return `n${counter}`;
  };
}

function maxNodeNumber(pkg: Package): number {
  let max = nodeNumber(pkg.id);
  for (const round of pkg.rounds) {
    max = Math.max(max, nodeNumber(round.id));
    for (const theme of round.themes) {
      max = Math.max(max, nodeNumber(theme.id));
      for (const question of theme.questions) {
        max = Math.max(max, nodeNumber(question.id));
      }
    }
  }
  return max;
}

function nodeNumber(id: string): number {
  const match = /^n(\d+)$/u.exec(id);
  return match?.[1] === undefined ? 0 : Number(match[1]);
}
