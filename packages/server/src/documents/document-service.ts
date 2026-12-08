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
}

export type DocumentErrorCode =
  | 'doc.notFound'
  | 'doc.noPath'
  | 'doc.hasErrors'
  | 'doc.changedOnDisk'
  | 'recovery.noSource'
  | 'recovery.alreadyOpen'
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
  readonly source: RecoverySource;
  readonly createdAt: Date;
  recoveryHeader: RecoveryHeader;
  recoveryLines: string[];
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

export class DocumentService {
  private readonly fs: FsAdapter;
  private readonly dataDir: string;
  private readonly codec: PackageCodec;
  private readonly clock: () => Date;
  private readonly documents = new Map<string, DocState>();
  private readonly changedListeners = new Set<(event: ChangedEvent) => void>();
  private readonly savedListeners = new Set<(event: SavedEvent) => void>();

  constructor(opts: { fs: FsAdapter; dataDir: string; codec: PackageCodec; clock?: () => Date }) {
    this.fs = opts.fs;
    this.dataDir = opts.dataDir;
    this.codec = opts.codec;
    this.clock = opts.clock ?? (() => new Date());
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
   * bytes). Such a document has no source to reopen, so recovery of its journal
   * is not possible; it must be saved explicitly.
   */
  async openBytes(bytes: Uint8Array, name: string): Promise<OpenResult> {
    return this.openDecoded(name, bytes, 'bytes');
  }

  apply(docId: string, call: OpCall, meta: { author: Author; group?: string }): Promise<OpResult> {
    const state = this.requireDocument(docId);
    return this.enqueue(state, async () => {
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
      await this.writeRecovery(state);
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
    return this.enqueue(state, async () => {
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
      await this.writeRecovery(state);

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
    return this.enqueue(state, async () => {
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
      await this.writeRecovery(state);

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
    return this.enqueue(state, async () => {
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
      await this.writeRecovery(state);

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

      state.path = target;
      state.diskHash = sha256(bytes);
      state.dirty = false;
      state.changedOnDisk = false;
      await this.deleteRecovery(state);

      this.emitSaved({ docId: state.id, path: target });
      return { path: target, issues };
    });
  }

  async close(docId: string): Promise<void> {
    const state = this.documents.get(docId);
    if (state === undefined) {
      return;
    }
    this.documents.delete(docId);
    await this.enqueue(state, async () => {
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

      const recoveryPath = join(dir, fileName);
      try {
        const parsed = parseRecovery(await this.fs.readFile(recoveryPath));
        result.push({
          docId: fileName.slice(0, -'.jsonl'.length),
          recoveryPath,
          path: parsed.header.path ?? undefined,
          name: parsed.header.name,
          ops: parsed.operationLines.length,
        });
      } catch {
        // A corrupt journal must not hide the other recoverable documents.
      }
    }
    return result;
  }

  /**
   * Reopens the source recorded in a recovery journal and replays its operations.
   * `file` is either the journal path from `listRecoverable()` or a document id.
   */
  async recover(file: string): Promise<RecoverResult> {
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

    if (header.source === 'file') {
      if (header.path === null) {
        throw new DocumentError('recovery.invalid', 'Recovery header has no source path');
      }
      const bytes = await this.fs.readFile(header.path);
      const hash = sha256(bytes);
      if (header.hash !== null && header.hash !== hash) {
        throw new DocumentError(
          'recovery.invalid',
          `Source changed since the recovery journal was written: ${header.path}`,
        );
      }
      const read = this.codec.read(bytes);
      pkg = read.package;
      warnings = read.warnings;
      diskHash = hash;
      sourcePath = header.path;
    } else if (header.source === 'new') {
      pkg = createEmptyPackage(createIdGenerator(), header.name);
    } else {
      throw new DocumentError(
        'recovery.noSource',
        'A journal opened from bytes has no source file to reopen',
      );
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
      hash: source === 'file' ? hash : null,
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
      // The header must exist before the first operation; failure to write it
      // means we cannot promise recovery, so the document is not opened.
      await this.writeInitialRecovery(state);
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

  private enqueue<T>(state: DocState, task: () => Promise<T>): Promise<T> {
    const run = state.queue.then(task, task);
    state.queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private async writeInitialRecovery(state: DocState): Promise<void> {
    state.recoveryLines = [];
    await this.writeRecovery(state);
  }

  private appendRecovery(state: DocState, entry: RecoveryEntry): void {
    state.recoveryLines.push(JSON.stringify(entry, recoveryReplacer));
  }

  private async writeRecovery(state: DocState): Promise<void> {
    await this.fs.mkdir(this.recoveryDir());
    const content = [JSON.stringify(state.recoveryHeader), ...state.recoveryLines].join('\n');
    await this.fs.writeFile(this.recoveryPath(state.id), utf8(`${content}\n`));
  }

  private async deleteRecovery(state: DocState): Promise<void> {
    await safeUnlink(this.fs, this.recoveryPath(state.id));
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

    if (process.platform !== 'win32') {
      try {
        await this.fs.fsync(directory);
      } catch {
        // Directory fsync is not available on every platform; rename already
        // made the new file visible. Windows forbids opening a directory.
      }
    }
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
