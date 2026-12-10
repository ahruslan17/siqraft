import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { basename, dirname, join, resolve } from 'node:path';

import {
  Doc,
  coreRegistry,
  createEmptyPackage,
  createIdGenerator,
  hasCredit,
  isEditedCredit,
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
  /** X21: `true` when the server wrote the file without a user command. */
  readonly auto: boolean;
  /** Time of the write; the UI shows it as «Сохранено · чч:мм». */
  readonly at: Date;
}

/** X21 autosave status, mirrored to the UI header. */
export interface AutosaveEvent {
  readonly docId: string;
  readonly status: 'saving' | 'saved' | 'paused' | 'error';
  readonly at?: Date;
  /** The written package still has validator errors. */
  readonly errors?: boolean;
  readonly message?: string;
}

/**
 * X21 autosave wiring. `enabled` is read on every operation, so a settings
 * change applies without restarting the service. Timings are a test seam;
 * production keeps the exported defaults.
 */
export interface AutosaveConfig {
  readonly enabled: () => boolean;
  readonly debounceMs?: number;
  readonly maxDelayMs?: number;
  readonly retryBaseMs?: number;
  readonly retryMaxMs?: number;
}

/**
 * R-CREDIT-4: per-package credit opt-out, stored next to the settings. The
 * document service only depends on this tiny port; `CreditOptOutStore` in
 * `../settings/` implements it over a JSON file.
 */
export interface CreditOptOutPort {
  has(key: string): boolean | Promise<boolean>;
  set(key: string, optedOut: boolean): void | Promise<void>;
}

/**
 * R-CREDIT-4: the global credit switch plus the per-package opt-out. Without
 * this option the service keeps the R-CREDIT-2 behaviour: new documents get
 * the block, opened packages are never changed automatically.
 */
export interface CreditConfig {
  readonly enabled: () => boolean;
  readonly optOut?: CreditOptOutPort | undefined;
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
  /** R-CREDIT-4: whether a new document was created with the credit block. */
  readonly credit?: boolean;
  /** R-CREDIT-4: UI language used for the new document's credit block. */
  readonly language?: string;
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
  /** X21 debounce/max-wait timer for the next autosave write. */
  autosaveTimer: ReturnType<typeof setTimeout> | undefined;
  /** Time of the first operation in the current autosave window. */
  autosaveFirstAt: number | undefined;
  autosaveFailures: number;
  autosaveStatus: 'idle' | 'saving' | 'saved' | 'paused' | 'error';
  autosaveSavedAt: Date | undefined;
  autosaveError: string | undefined;
  /** Set by `close`, so a late retry never touches a closed document. */
  closed: boolean;
  /** R-CREDIT-4 opt-out for a package with no persistent key (bytes, no path). */
  creditOptOut: boolean;
  queue: Promise<void>;
}

interface ParsedRecovery {
  readonly header: RecoveryHeader;
  readonly operationLines: string[];
}

interface EventPayloads {
  changed: ChangedEvent;
  saved: SavedEvent;
  autosave: AutosaveEvent;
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

/**
 * X21: a save is scheduled this long after the last operation, so a burst of
 * agent operations becomes one write.
 */
export const AUTOSAVE_DEBOUNCE_MS = 800;

/**
 * X21: under a continuous stream of operations the pending save is written at
 * least this often, so progress never waits behind the debounce forever.
 */
export const AUTOSAVE_MAX_DELAY_MS = 3000;

const AUTOSAVE_RETRY_BASE_MS = 1000;
const AUTOSAVE_RETRY_MAX_MS = 30_000;

interface ServiceOptions {
  readonly fs: FsAdapter;
  readonly dataDir: string;
  readonly codec: PackageCodec;
  readonly clock?: () => Date;
  /** Test seam; production keeps `RECOVERY_FLUSH_INTERVAL_MS`. */
  readonly recoveryFlushIntervalMs?: number;
  /**
   * X21 autosave. Without it the service only writes on an explicit `save`,
   * which keeps the recovery-journal tests independent of the autosave timer.
   * The server always wires it from the settings file (on by default).
   */
  readonly autosave?: AutosaveConfig;
  /**
   * R-CREDIT-4 automatic credit. The server always wires it from the settings
   * file; tests that omit it keep the R-CREDIT-2 behaviour.
   */
  readonly credit?: CreditConfig;
}

export class DocumentService {
  private readonly fs: FsAdapter;
  private readonly dataDir: string;
  private readonly codec: PackageCodec;
  private readonly clock: () => Date;
  private readonly recoveryFlushIntervalMs: number;
  private readonly autosaveDebounceMs: number;
  private readonly autosaveMaxDelayMs: number;
  private readonly autosaveRetryBaseMs: number;
  private readonly autosaveRetryMaxMs: number;
  private readonly autosaveEnabled: () => boolean;
  private readonly credit: CreditConfig | undefined;
  private readonly documents = new Map<string, DocState>();
  private readonly changedListeners = new Set<(event: ChangedEvent) => void>();
  private readonly savedListeners = new Set<(event: SavedEvent) => void>();
  private readonly autosaveListeners = new Set<(event: AutosaveEvent) => void>();

  constructor(opts: ServiceOptions) {
    this.fs = opts.fs;
    this.dataDir = opts.dataDir;
    this.codec = opts.codec;
    this.clock = opts.clock ?? (() => new Date());
    this.recoveryFlushIntervalMs = opts.recoveryFlushIntervalMs ?? RECOVERY_FLUSH_INTERVAL_MS;
    this.autosaveDebounceMs = opts.autosave?.debounceMs ?? AUTOSAVE_DEBOUNCE_MS;
    this.autosaveMaxDelayMs = opts.autosave?.maxDelayMs ?? AUTOSAVE_MAX_DELAY_MS;
    this.autosaveRetryBaseMs = opts.autosave?.retryBaseMs ?? AUTOSAVE_RETRY_BASE_MS;
    this.autosaveRetryMaxMs = opts.autosave?.retryMaxMs ?? AUTOSAVE_RETRY_MAX_MS;
    this.autosaveEnabled = opts.autosave?.enabled ?? (() => false);
    this.credit = opts.credit;
  }

  /**
   * R-CREDIT-4: `language` is the UI language, so a package created in the
   * Russian UI gets the Russian credit block and `package.language = 'ru'`.
   */
  newDoc(name = '', language = ''): DocHandle {
    const newId = createIdGenerator();
    const credit = this.credit === undefined ? true : this.credit.enabled();
    const pkg = createEmptyPackage(newId, name, { credit, language });
    const id = randomUUID();
    const doc = new Doc(pkg, coreRegistry, { newId });
    const state = this.createState({
      id,
      doc,
      name,
      source: 'new',
      header: { path: null, hash: null, name, source: 'new', credit, language },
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
    return this.enqueue(state, async () => {
      // R-CREDIT-4: the block, when the global setting asks for it, lands as
      // its own journal entry before the first edit of an opened package.
      // The opt-out check below looks at the document *before* that automatic
      // addition: a first edit that overwrites a block the user never saw is
      // not a refusal.
      const commentsBefore = state.doc.pkg.info.comments;
      await this.prepareCredit(state, call, meta);
      const before = state.doc.entries().length;
      const result = state.doc.apply(call, meta);
      this.recordEntries(state, before);
      // R-CREDIT-4: deleting the exact block by hand (in the comment field,
      // not through `package.setCredit`) is an opt-out too. Otherwise the next
      // edit would immediately bring the block back.
      if (
        this.credit !== undefined &&
        creditCallsIn(call).length === 0 &&
        hasCredit(commentsBefore) &&
        !hasCredit(state.doc.pkg.info.comments)
      ) {
        await this.setCreditOptOut(state, true);
      }
      state.dirty = true;
      this.requestRecoveryFlush(state);
      this.scheduleAutosave(state);
      this.emitChanged({
        docId: state.id,
        seq: state.doc.seq,
        changed: result.changed,
        author: meta.author,
      });
      return result;
    });
  }

  /**
   * R-CREDIT-4. Two jobs: letters an explicit `package.setCredit` remember the
   * owner's choice for this package, and the first edit of a package without
   * the block adds it when the global setting is on. Opening alone never
   * reaches here, so an untouched file keeps its bytes.
   */
  private async prepareCredit(
    state: DocState,
    call: OpCall,
    meta: { author: Author; group?: string },
  ): Promise<void> {
    const credit = this.credit;
    if (credit === undefined) {
      return;
    }

    const explicit = creditCallsIn(call);
    if (explicit.length > 0) {
      await this.rememberCreditChoice(state, explicit);
      return;
    }

    if (!credit.enabled()) {
      return;
    }
    const comments = state.doc.pkg.info.comments;
    if (hasCredit(comments) || isEditedCredit(comments) || state.creditOptOut) {
      return;
    }
    const key = this.creditKey(state);
    if (key !== undefined && credit.optOut !== undefined) {
      try {
        if (await credit.optOut.has(key)) {
          return;
        }
      } catch {
        // An unreadable opt-out file must not brand a package the owner may
        // have opted out of; the next successful write fixes the file.
        return;
      }
    }
    // A rejected operation does not change the document, so it must not add
    // the block either. The probe runs the op on an immutable package copy.
    if (!canApply(state.doc.pkg, call)) {
      return;
    }

    const before = state.doc.entries().length;
    const result = state.doc.apply(
      { op: 'package.setCredit', params: { enabled: true } },
      { author: meta.author, group: 'package:credit' },
    );
    this.recordEntries(state, before);
    state.dirty = true;
    this.requestRecoveryFlush(state);
    this.scheduleAutosave(state);
    this.emitChanged({
      docId: state.id,
      seq: state.doc.seq,
      changed: result.changed,
      author: meta.author,
    });
  }

  private async rememberCreditChoice(
    state: DocState,
    calls: readonly { readonly enabled: boolean }[],
  ): Promise<void> {
    await this.setCreditOptOut(state, !calls.every((entry) => entry.enabled));
  }

  /** Stores the opt-out for this package, in memory when it has no key. */
  private async setCreditOptOut(state: DocState, optedOut: boolean): Promise<void> {
    state.creditOptOut = optedOut;
    const key = this.creditKey(state);
    const optOut = this.credit?.optOut;
    if (key === undefined || optOut === undefined) {
      return;
    }
    try {
      await optOut.set(key, optedOut);
    } catch {
      // The op itself must still apply; the opt-out is remembered again the
      // next time the owner toggles it.
    }
  }

  /**
   * R-CREDIT-4: `package.id` is a runtime node id (`n1` for almost every
   * package), so the opt-out key is the persistent `<package id>` field
   * (`packageId`), falling back to the file path when it is empty.
   */
  private creditKey(state: DocState): string | undefined {
    const packageId = state.doc.pkg.packageId.trim();
    if (packageId !== '') {
      return `id:${packageId}`;
    }
    if (state.path !== undefined) {
      return `path:${resolve(state.path)}`;
    }
    return undefined;
  }

  /** Records journal/recovery entries added at or after `from`. */
  private recordEntries(state: DocState, from: number): void {
    for (const entry of state.doc.entries().slice(from)) {
      this.appendRecovery(state, {
        seq: entry.seq,
        call: entry.call,
        author: entry.author,
        group: entry.group,
      } satisfies RecoveryOperation);
    }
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
      this.scheduleAutosave(state);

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
      this.scheduleAutosave(state);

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
      this.scheduleAutosave(state);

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
    return this.enqueue(state, () =>
      this.writeSave(state, opts.path ?? state.path, {
        checkDisk: opts.force !== true,
        allowErrors: opts.force === true,
        auto: false,
      }),
    );
  }

  /**
   * Writes the package with the shared save path: optional disk-hash check
   * (INV-F10), validation, atomic replace (INV-F8), journal reset (X20) and
   * the `doc.saved` event. Autosave reuses it with `auto: true`, so the two
   * paths cannot drift apart.
   */
  private async writeSave(
    state: DocState,
    target: string | undefined,
    opts: { readonly checkDisk: boolean; readonly allowErrors: boolean; readonly auto: boolean },
  ): Promise<SaveResult> {
    if (target === undefined) {
      throw new DocumentError('doc.noPath', 'Document has no path; pass one to save');
    }

    const samePath = state.path === target;
    if (opts.checkDisk && samePath && state.diskHash !== undefined) {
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
    if (errors.length > 0 && !opts.allowErrors) {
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

    this.emitSaved({ docId: state.id, path: target, auto: opts.auto, at: this.clock() });
    return { path: target, issues };
  }

  /**
   * Forces pending autosave and journal writes to disk (orderly shutdown).
   * Returns whether any document still has unsaved changes, so the desktop
   * close flow can skip the prompt when autosave wrote everything.
   */
  async flush(docId?: string): Promise<{ readonly dirty: boolean }> {
    let dirty = false;
    if (docId === undefined) {
      for (const state of this.documents.values()) {
        await this.flushAutosaveState(state);
        dirty = dirty || state.dirty;
      }
    } else {
      const state = this.requireDocument(docId);
      await this.flushAutosaveState(state);
      dirty = state.dirty;
    }
    await this.flushRecovery(docId);
    return { dirty };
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
    this.clearAutosaveTimer(state);
    await this.enqueue(state, async () => {
      // X21: closing a document writes the pending autosave, so the last edit
      // is not lost when the window or the server goes away.
      await this.performAutosave(state);
      await this.settleRecoveryWriter(state);
      await this.deleteRecovery(state);
    });
    // A retry scheduled by a failed final write must not touch a closed doc.
    state.closed = true;
    this.clearAutosaveTimer(state);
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

    if (event === 'autosave') {
      const listener = fn as (event: AutosaveEvent) => void;
      this.autosaveListeners.add(listener);
      return () => {
        this.autosaveListeners.delete(listener);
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
      // R-CREDIT-2/R-CREDIT-4: rebuild the same base the document was created
      // with. Journals written before R-CREDIT-4 always had the block.
      pkg = createEmptyPackage(createIdGenerator(), header.name, {
        credit: header.credit ?? true,
        language: header.language ?? '',
      });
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
      autosaveTimer: undefined,
      autosaveFirstAt: undefined,
      autosaveFailures: 0,
      autosaveStatus: 'idle',
      autosaveSavedAt: undefined,
      autosaveError: undefined,
      closed: false,
      creditOptOut: false,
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

  /**
   * X21: schedules one write after `debounceMs` of quiet, but never later than
   * `maxDelayMs` after the first unsaved operation. Pathless documents are
   * skipped: the X20 journal already holds their operations.
   */
  private scheduleAutosave(state: DocState): void {
    if (state.closed || !this.autosaveEnabled() || state.path === undefined) {
      return;
    }
    if (state.changedOnDisk) {
      this.publishAutosave(state, 'paused');
      return;
    }

    const now = this.now();
    if (state.autosaveFirstAt === undefined) {
      state.autosaveFirstAt = now;
    }
    const deadline = Math.min(
      now + this.autosaveDebounceMs,
      state.autosaveFirstAt + this.autosaveMaxDelayMs,
    );

    if (state.autosaveTimer !== undefined) {
      clearTimeout(state.autosaveTimer);
    }
    const timer = setTimeout(
      () => {
        state.autosaveTimer = undefined;
        this.runAutosave(state);
      },
      Math.max(0, deadline - now),
    );
    state.autosaveTimer = timer;
    unrefTimer(timer);

    if (state.autosaveStatus !== 'saving' && state.autosaveFailures === 0) {
      this.publishAutosave(state, 'saving');
    }
  }

  private runAutosave(state: DocState): void {
    // `close` removes the document first; a timer that fires afterwards must
    // not resurrect it.
    if (state.closed || this.documents.get(state.id) !== state) {
      return;
    }
    void this.enqueue(state, () => this.performAutosave(state));
  }

  /**
   * The single autosave write. Runs inside the document queue, so it never
   * overlaps an operation or another save; reuses `writeSave` for the atomic
   * replace and the journal reset. A validator failure is not a failure here:
   * the package is written anyway so progress survives (X21).
   */
  private async performAutosave(state: DocState): Promise<void> {
    if (state.closed) {
      return;
    }
    // A newer schedule owns the next write; skipping avoids a duplicate write.
    if (state.autosaveTimer !== undefined) {
      return;
    }
    if (!this.autosaveEnabled() || !state.dirty || state.path === undefined) {
      state.autosaveFirstAt = undefined;
      return;
    }
    if (state.changedOnDisk) {
      state.autosaveFirstAt = undefined;
      this.publishAutosave(state, 'paused');
      return;
    }

    const target = state.path;
    try {
      const saved = await this.writeSave(state, target, {
        checkDisk: true,
        allowErrors: true,
        auto: true,
      });
      state.autosaveFailures = 0;
      state.autosaveFirstAt = undefined;
      this.publishAutosave(state, 'saved', {
        at: this.clock(),
        errors: saved.issues.some((issue) => issue.severity === 'error'),
      });
    } catch (error) {
      state.autosaveFirstAt = undefined;
      if (error instanceof DocumentError && error.code === 'doc.changedOnDisk') {
        // INV-F10: the file is not ours any more; keep the conflict for the
        // user and let the manual save flow decide.
        this.publishAutosave(state, 'paused');
        return;
      }
      state.autosaveFailures += 1;
      this.publishAutosave(state, 'error', { message: messageOf(error) });
      this.scheduleAutosaveRetry(state);
    }
  }

  /** Retries a failed autosave with exponential backoff, never spamming the UI. */
  private scheduleAutosaveRetry(state: DocState): void {
    const delay = Math.min(
      this.autosaveRetryBaseMs * 2 ** Math.min(state.autosaveFailures - 1, 10),
      this.autosaveRetryMaxMs,
    );
    if (state.autosaveTimer !== undefined) {
      clearTimeout(state.autosaveTimer);
    }
    const timer = setTimeout(() => {
      state.autosaveTimer = undefined;
      this.runAutosave(state);
    }, delay);
    state.autosaveTimer = timer;
    unrefTimer(timer);
  }

  /**
   * Writes a pending autosave right away, for `close` and orderly shutdown.
   * Runs inside the queue, so callers outside it must go through
   * `flushAutosaveState`.
   */
  private async flushAutosaveState(state: DocState): Promise<void> {
    this.clearAutosaveTimer(state);
    state.autosaveFirstAt = undefined;
    await this.enqueue(state, () => this.performAutosave(state));
  }

  private clearAutosaveTimer(state: DocState): void {
    if (state.autosaveTimer !== undefined) {
      clearTimeout(state.autosaveTimer);
      state.autosaveTimer = undefined;
    }
  }

  private publishAutosave(
    state: DocState,
    status: AutosaveEvent['status'],
    opts: { readonly at?: Date; readonly errors?: boolean; readonly message?: string } = {},
  ): void {
    // Paused documents and repeated identical failures would otherwise emit an
    // event on every operation.
    if (status === 'paused' && state.autosaveStatus === 'paused') {
      return;
    }
    if (
      status === 'error' &&
      state.autosaveStatus === 'error' &&
      state.autosaveError === opts.message
    ) {
      return;
    }

    state.autosaveStatus = status;
    if (opts.at !== undefined) {
      state.autosaveSavedAt = opts.at;
    }
    if (status === 'saved' || status === 'saving') {
      state.autosaveError = undefined;
    }
    if (opts.message !== undefined) {
      state.autosaveError = opts.message;
    }

    const event: AutosaveEvent = {
      docId: state.id,
      status,
      ...(opts.at === undefined ? {} : { at: opts.at }),
      ...(opts.errors === true ? { errors: true } : {}),
      ...(opts.message === undefined ? {} : { message: opts.message }),
    };
    for (const listener of this.autosaveListeners) {
      listener(event);
    }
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

function unrefTimer(timer: ReturnType<typeof setTimeout>): void {
  // Timers must not keep a shutting-down process alive.
  if (typeof timer === 'object' && timer !== null && 'unref' in timer) {
    (timer as { unref: () => void }).unref();
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** R-CREDIT-4: top-level `package.setCredit` calls, including inside a batch. */
function creditCallsIn(call: OpCall): { readonly enabled: boolean }[] {
  if (call.op === 'package.setCredit') {
    const params = call.params as { readonly enabled?: unknown };
    return [{ enabled: params.enabled === true }];
  }
  if (call.op === 'batch') {
    const params = call.params as { readonly ops?: readonly OpCall[] };
    return (params.ops ?? []).flatMap(creditCallsIn);
  }
  return [];
}

/** Runs an op on the immutable package copy to see whether it would succeed. */
function canApply(pkg: Package, call: OpCall): boolean {
  try {
    coreRegistry.apply(pkg, call, { newId: createIdGenerator() });
    return true;
  } catch {
    return false;
  }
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
  const credit = record.credit;
  const language = record.language;

  if (
    (path !== null && typeof path !== 'string') ||
    (hash !== null && typeof hash !== 'string') ||
    typeof name !== 'string' ||
    (source !== 'file' && source !== 'new' && source !== 'bytes') ||
    (credit !== undefined && typeof credit !== 'boolean') ||
    (language !== undefined && typeof language !== 'string')
  ) {
    throw new DocumentError('recovery.invalid', 'Recovery header is malformed');
  }

  return {
    path,
    hash,
    name,
    source,
    ...(credit === undefined ? {} : { credit }),
    ...(language === undefined ? {} : { language }),
  };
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
