import type {
  Author,
  Issue,
  JournalEntry,
  MediaListItem,
  NodeGetResult,
  OpCall,
  SearchMatch,
  TreeNode,
} from '@siqraft/core';
import type { MethodParams, MethodResult, PackageJson } from '@siqraft/protocol';

import { bytesToBase64 } from '../backend/base64.js';
import { BackendError, type UiBackend } from '../backend/types.js';
import { refNodeId } from '../history/model.js';
import { findNode, firstNodeId, type SelectedNode } from './nodes.js';

/** Everything in `doc.save` except the document id. */
export type SaveOptions = Omit<MethodParams<'doc.save'>, 'docId'>;

/** Newest unverified agent change to one node (A07/X19). */
export interface AgentMark {
  /** Journal revision of the newest unverified agent entry touching the node. */
  readonly seq: number;
  /** When the UI first saw that revision. */
  readonly at: Date;
  readonly by: Author;
}

/** One crash recovery journal as the banner shows it (X20b). */
export type RecoveryInfo = MethodResult<'doc.recoveries'>['recoveries'][number];

/** Outcome of clicking "Restore" on a journal. */
export type RecoveryOutcome = 'restored' | 'sourceChanged' | 'failed';

/** X21 autosave state of the open document, shown in the header. */
export interface AutosaveStatus {
  readonly status: 'saving' | 'saved' | 'paused' | 'error';
  /** Time of the last successful write; `null` before the first one. */
  readonly at: Date | null;
  /** The written package still has validator errors. */
  readonly hasErrors: boolean;
  readonly message: string | null;
}

export interface DocState {
  readonly docId: string | null;
  readonly snapshot: PackageJson | null;
  /** Absolute `.siq` path once the document has one (Desktop/Local modes). */
  readonly path: string | null;
  /** The `tree` query result for the current snapshot (C12). */
  readonly tree: TreeNode | null;
  readonly seq: number;
  readonly selectedId: string | null;
  readonly issues: readonly Issue[];
  readonly history: readonly JournalEntry[];
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  /** Node ids changed by agent turns since their last "Verified" action (A07). */
  readonly agentChangedIds: ReadonlySet<string>;
  /** Per-node newest unverified agent change; empty without marks. */
  readonly agentMarks: ReadonlyMap<string, AgentMark>;
  /** When the issues above were produced; `null` before the first check. */
  readonly validatedAt: Date | null;
  readonly dirty: boolean;
  readonly busy: boolean;
  readonly error: string | null;
  /** Unapplied crash journals; open documents are already excluded (X20b). */
  readonly recoveries: readonly RecoveryInfo[];
  /** Autosave state of the open document (X21); `null` before the first event. */
  readonly autosave: AutosaveStatus | null;
}

export type SaveOutcome =
  | { readonly kind: 'saved'; readonly result: MethodResult<'doc.save'> }
  | { readonly kind: 'validation'; readonly issues: readonly Issue[] }
  | { readonly kind: 'changedOnDisk' }
  | { readonly kind: 'failed'; readonly message: string };

export interface DocStore {
  getState(): DocState;
  subscribe(listener: () => void): () => void;
  attach(backend: UiBackend): void;
  openBytes(bytes: Uint8Array, name: string): Promise<boolean>;
  openPath(path: string): Promise<boolean>;
  openListed(): Promise<boolean>;
  newPackage(): Promise<boolean>;
  apply(call: OpCall, group?: string): Promise<boolean>;
  applyOp(call: OpCall, group?: string): Promise<MethodResult<'doc.apply'>>;
  search(text: string): Promise<readonly SearchMatch[]>;
  select(id: string): void;
  undo(): Promise<boolean>;
  redo(): Promise<boolean>;
  revertGroup(group: string): Promise<boolean>;
  /** Marks the agent changes of one node as reviewed (A07/X19). */
  verifyAgentChanges(nodeId: string): void;
  /** Marks every agent change up to the current revision as reviewed (A07). */
  verifyAllAgentChanges(): void;
  nodeGet(id: string): Promise<NodeGetResult | null>;
  mediaList(): Promise<readonly MediaListItem[]>;
  validate(): Promise<void>;
  /** Reloads the crash recovery journals shown in the banner (X20b). */
  refreshRecoveries(): Promise<void>;
  /** Reopens one recovery journal; `overwrite` replays over a changed file. */
  recoverRecovery(docId: string, overwrite?: boolean): Promise<RecoveryOutcome>;
  /** Deletes one journal without applying it. */
  discardRecovery(docId: string): Promise<boolean>;
  save(): Promise<MethodResult<'doc.save'> | null>;
  saveTo(path: string, force?: boolean): Promise<MethodResult<'doc.save'> | null>;
  /** Save with the D07 validation block and confirmation outcome. */
  saveChecked(options?: SaveOptions): Promise<SaveOutcome>;
  clearError(): void;
}

const INITIAL: DocState = {
  docId: null,
  snapshot: null,
  path: null,
  tree: null,
  seq: 0,
  selectedId: null,
  issues: [],
  history: [],
  canUndo: false,
  canRedo: false,
  agentChangedIds: new Set<string>(),
  agentMarks: new Map<string, AgentMark>(),
  validatedAt: null,
  dirty: false,
  busy: false,
  error: null,
  recoveries: [],
  autosave: null,
};

/**
 * The mirrored document: a snapshot updated from `doc.changed`, plus UI-only
 * state (selection, issues, dirty flag). Components never mutate the model.
 */
export class BackendDocStore implements DocStore {
  private state: DocState = INITIAL;
  private readonly listeners = new Set<() => void>();
  private backend: UiBackend | null = null;
  private unsubscribeEvents: (() => void)[] = [];
  private refreshing = false;
  private refreshQueued = false;
  /** Number of successful undos not followed by a redo or a new operation. */
  private redoDepth = 0;
  /**
   * Verified revisions, per node plus the whole-document floor set by
   * `verifyAllAgentChanges`; reset when a document opens.
   */
  private verifiedSeq = 0;
  private readonly verifiedSeqByNode = new Map<string, number>();
  /** Newest unverified agent mark per node, kept so its time stays stable. */
  private readonly agentMarksByNode = new Map<string, AgentMark>();
  /** Journal group → the revert group that cancelled it (A07). */
  private readonly revertedGroups = new Map<string, string>();

  getState = (): DocState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  attach(backend: UiBackend): void {
    for (const unsubscribe of this.unsubscribeEvents) {
      unsubscribe();
    }
    this.backend = backend;
    this.unsubscribeEvents = [
      backend.on('doc.changed', (event) => {
        if (event.docId !== this.state.docId) {
          return;
        }
        void this.refresh();
      }),
      backend.on('doc.saved', (event) => {
        if (event.docId === this.state.docId) {
          this.set({
            dirty: false,
            path: event.path,
            autosave: {
              status: 'saved',
              at: new Date(event.at),
              hasErrors: this.state.issues.some((issue) => issue.severity === 'error'),
              message: null,
            },
          });
        }
      }),
      backend.on('doc.autosave', (event) => {
        if (event.docId !== this.state.docId) {
          return;
        }
        this.set({
          autosave: {
            status: event.status,
            at: event.at === undefined ? null : new Date(event.at),
            hasErrors: event.errors === true,
            message: event.message ?? null,
          },
        });
      }),
    ];
  }

  async openBytes(bytes: Uint8Array, name: string): Promise<boolean> {
    return this.load(() =>
      this.requireBackend()['doc.open']({ bytes: bytesToBase64(bytes), name }),
    );
  }

  async openPath(path: string): Promise<boolean> {
    return this.load(() => this.requireBackend()['doc.open']({ path }), path);
  }

  /**
   * Remote startup: when the server has exactly one open document (for example
   * `siqraft serve file.siq`), mirror it without a new `doc.open` call.
   */
  async openListed(): Promise<boolean> {
    const backend = this.requireBackend();
    if (this.state.docId !== null) {
      return false;
    }

    this.set({ busy: true, error: null });
    try {
      const listed = await backend['doc.list']({});
      const entry = listed.docs[0];
      if (listed.docs.length !== 1 || entry === undefined || this.state.docId !== null) {
        return false;
      }

      const snapshot = await backend['doc.snapshot']({ docId: entry.docId });
      if (this.state.docId !== null) {
        return false;
      }
      const [tree, history] = await Promise.all([
        this.loadTree(backend, entry.docId),
        backend['doc.history']({ docId: entry.docId }),
      ]);
      this.replaceDocument(
        entry.docId,
        snapshot,
        tree,
        [],
        entry.dirty,
        entry.path ?? null,
        history,
      );
      await this.refreshRecoveries();
      return true;
    } catch (error) {
      this.set({ error: messageOf(error) });
      return false;
    } finally {
      this.set({ busy: false });
    }
  }

  async newPackage(language?: string): Promise<boolean> {
    const opened = await this.load(() =>
      this.requireBackend()['doc.new'](language === undefined ? {} : { language }),
    );
    if (opened) {
      this.set({ dirty: true });
    }
    return opened;
  }

  /**
   * Applies one operation and rethrows failures, so a caller can show a local
   * message (the tree toast). The model is not patched locally: the
   * `doc.changed` event refreshes the snapshot and tree.
   */
  async applyOp(call: OpCall, group?: string): Promise<MethodResult<'doc.apply'>> {
    const backend = this.requireBackend();
    const docId = this.requireDocId();
    const result = await backend['doc.apply']({
      docId,
      call,
      ...(group === undefined ? {} : { group }),
    });
    this.resetRedo();
    return result;
  }

  async search(text: string): Promise<readonly SearchMatch[]> {
    const backend = this.requireBackend();
    const docId = this.requireDocId();
    const result = await backend['doc.query']({
      docId,
      call: { query: 'search', params: { text, limit: 1000 } },
    });
    return result as readonly SearchMatch[];
  }

  select(id: string): void {
    this.set({ selectedId: id });
  }

  async apply(call: OpCall, group?: string): Promise<boolean> {
    const backend = this.requireBackend();
    const docId = this.requireDocId();
    try {
      await backend['doc.apply']({
        docId,
        call,
        ...(group === undefined ? {} : { group }),
      });
      this.resetRedo();
      return true;
    } catch (error) {
      this.set({ error: messageOf(error) });
      return false;
    }
  }

  async undo(): Promise<boolean> {
    const backend = this.requireBackend();
    const docId = this.requireDocId();
    try {
      const result = await backend['doc.undo']({ docId });
      if (result === null) {
        this.redoDepth = 0;
        this.set({ canRedo: false });
        return false;
      }
      this.redoDepth += 1;
      this.set({ canRedo: true });
      await this.refresh();
      return true;
    } catch (error) {
      this.set({ error: messageOf(error) });
      return false;
    }
  }

  async redo(): Promise<boolean> {
    const backend = this.requireBackend();
    const docId = this.requireDocId();
    try {
      const result = await backend['doc.redo']({ docId });
      if (result === null) {
        this.redoDepth = 0;
        this.set({ canRedo: false });
        return false;
      }
      this.redoDepth = Math.max(0, this.redoDepth - 1);
      this.set({ canRedo: this.redoDepth > 0 });
      await this.refresh();
      return true;
    } catch (error) {
      this.set({ error: messageOf(error) });
      return false;
    }
  }

  async revertGroup(group: string): Promise<boolean> {
    const backend = this.requireBackend();
    const docId = this.requireDocId();
    const beforeSeq = this.state.seq;
    try {
      await backend['doc.revertGroup']({ docId, group });
      const history = await backend['doc.history']({ docId });
      const revertGroup = history.find((entry) => entry.seq > beforeSeq)?.group;
      if (revertGroup !== undefined) {
        this.revertedGroups.set(group, revertGroup);
      }
      this.resetRedo();
      await this.refresh();
      if (revertGroup !== undefined) {
        this.refreshAgentMarks();
      }
      return true;
    } catch (error) {
      this.set({ error: messageOf(error) });
      return false;
    }
  }

  verifyAgentChanges(nodeId: string): void {
    this.verifiedSeqByNode.set(nodeId, this.state.seq);
    this.refreshAgentMarks();
  }

  verifyAllAgentChanges(): void {
    this.verifiedSeq = this.state.seq;
    this.verifiedSeqByNode.clear();
    this.agentMarksByNode.clear();
    this.set({ agentChangedIds: new Set<string>(), agentMarks: new Map<string, AgentMark>() });
  }

  /**
   * Reads one node through the `node.get` query (C12). The mirrored snapshot
   * already carries the whole model; the query keeps the editor on the same
   * read path as the CLI and MCP tools.
   */
  async nodeGet(id: string): Promise<NodeGetResult | null> {
    const backend = this.requireBackend();
    const docId = this.requireDocId();
    const result = await backend['doc.query']({
      docId,
      call: { query: 'node.get', params: { node: { id } } },
    });
    return result as NodeGetResult;
  }

  /** Media files with sizes and usage, through the `media.list` query (C12). */
  async mediaList(): Promise<readonly MediaListItem[]> {
    const backend = this.requireBackend();
    const docId = this.requireDocId();
    const result = await backend['doc.query']({
      docId,
      call: { query: 'media.list', params: {} },
    });
    return result as readonly MediaListItem[];
  }

  async validate(): Promise<void> {
    const backend = this.requireBackend();
    const docId = this.requireDocId();
    this.set({ busy: true, error: null });
    try {
      const issues = await backend['doc.validate']({ docId });
      this.set({ issues, validatedAt: new Date(), busy: false });
    } catch (error) {
      this.set({ busy: false, error: messageOf(error) });
    }
  }

  async refreshRecoveries(): Promise<void> {
    const backend = this.backend;
    if (backend === null) {
      return;
    }
    try {
      const result = await backend['doc.recoveries']({});
      this.set({ recoveries: result.recoveries });
    } catch {
      // A failed discovery must not replace the document error area: the
      // banner simply stays empty (or keeps the previous list).
    }
  }

  async recoverRecovery(docId: string, overwrite = false): Promise<RecoveryOutcome> {
    const backend = this.requireBackend();
    this.set({ busy: true, error: null });
    try {
      const recovered = await backend['doc.recover']({
        docId,
        ...(overwrite ? { overwrite: true } : {}),
      });
      const [tree, history] = await Promise.all([
        this.loadTree(backend, recovered.docId),
        backend['doc.history']({ docId: recovered.docId }),
      ]);
      this.replaceDocument(
        recovered.docId,
        recovered.snapshot,
        tree,
        recovered.warnings,
        true,
        recovered.path ?? null,
        history,
      );
      this.set({ busy: false });
      await this.refreshRecoveries();
      return 'restored';
    } catch (error) {
      this.set({ busy: false });
      if (error instanceof BackendError && error.code === 'recovery.sourceChanged') {
        return 'sourceChanged';
      }
      this.set({ error: messageOf(error) });
      return 'failed';
    }
  }

  async discardRecovery(docId: string): Promise<boolean> {
    const backend = this.requireBackend();
    try {
      await backend['doc.discardRecovery']({ docId });
      await this.refreshRecoveries();
      return true;
    } catch (error) {
      this.set({ error: messageOf(error) });
      return false;
    }
  }

  async save(): Promise<MethodResult<'doc.save'> | null> {
    return this.saveResult({});
  }

  async saveTo(path: string, force?: boolean): Promise<MethodResult<'doc.save'> | null> {
    return this.saveResult({
      path,
      ...(force === undefined ? {} : { force }),
    });
  }

  /**
   * Checks the package before writing (INV-G3). Without `force` the UI must
   * confirm any errors first; a server-side `doc.hasErrors` is treated the
   * same way, so an outdated panel cannot hide the block.
   */
  async saveChecked(options: SaveOptions = {}): Promise<SaveOutcome> {
    return this.saveOutcome(options, true);
  }

  private async saveResult(options: SaveOptions): Promise<MethodResult<'doc.save'> | null> {
    const outcome = await this.saveOutcome(options, false);
    return outcome.kind === 'saved' ? outcome.result : null;
  }

  private async saveOutcome(options: SaveOptions, check: boolean): Promise<SaveOutcome> {
    const backend = this.requireBackend();
    const docId = this.requireDocId();
    this.set({ busy: true, error: null });
    try {
      if (check && options.force !== true) {
        const issues = await this.readIssues(backend, docId);
        this.set({ issues, validatedAt: new Date() });
        if (issues.some((issue) => issue.severity === 'error')) {
          this.set({ busy: false });
          return { kind: 'validation', issues };
        }
      }

      const result = await backend['doc.save']({ docId, ...options });
      const autosave: AutosaveStatus = {
        status: 'saved',
        at: this.state.autosave?.at ?? new Date(),
        hasErrors: result.issues.some((issue) => issue.severity === 'error'),
        message: null,
      };
      this.set({
        busy: false,
        dirty: false,
        issues: result.issues,
        validatedAt: new Date(),
        path: result.path,
        autosave,
      });
      return { kind: 'saved', result };
    } catch (error) {
      const code = error instanceof BackendError ? error.code : '';
      if (code === 'doc.hasErrors') {
        const issues = await this.readIssues(backend, docId);
        this.set({ busy: false, issues, validatedAt: new Date() });
        return { kind: 'validation', issues };
      }
      if (code === 'doc.changedOnDisk') {
        this.set({ busy: false });
        return { kind: 'changedOnDisk' };
      }
      const message = messageOf(error);
      this.set({ busy: false, error: message });
      return { kind: 'failed', message };
    }
  }

  clearError(): void {
    if (this.state.error !== null) {
      this.set({ error: null });
    }
  }

  private async load(
    open: () => Promise<{
      docId: string;
      snapshot: { seq: number; package: PackageJson };
      warnings?: Issue[];
    }>,
    path: string | null = null,
  ): Promise<boolean> {
    this.set({ busy: true, error: null });
    try {
      const opened = await open();
      const tree = await this.loadTree(this.requireBackend(), opened.docId);
      this.replaceDocument(opened.docId, opened.snapshot, tree, opened.warnings ?? [], false, path);
      this.set({ busy: false });
      // X20b: opening a file may reveal its own crash journal (or journals of
      // other documents); the banner appears right after the document loads.
      await this.refreshRecoveries();
      return true;
    } catch (error) {
      this.set({ busy: false, error: messageOf(error) });
      return false;
    }
  }

  private async refresh(): Promise<void> {
    if (this.refreshing) {
      this.refreshQueued = true;
      return;
    }
    this.refreshing = true;
    try {
      do {
        this.refreshQueued = false;
        const backend = this.requireBackend();
        const docId = this.state.docId;
        if (docId === null) {
          return;
        }
        const snapshot = await backend['doc.snapshot']({ docId });
        if (snapshot.package.id === this.state.snapshot?.id) {
          const [tree, history] = await Promise.all([
            this.loadTree(backend, docId),
            backend['doc.history']({ docId }),
          ]);
          const marks = this.agentMarkPatch(history, snapshot.package);
          this.set({
            snapshot: snapshot.package,
            tree,
            seq: snapshot.seq,
            history,
            canUndo: history.length > 0,
            selectedId: this.reselect(snapshot.package, this.state.selectedId),
            dirty: true,
            ...marks,
          });
        }
      } while (this.refreshQueued);
    } catch (error) {
      this.set({ error: messageOf(error) });
    } finally {
      this.refreshing = false;
    }
  }

  private replaceDocument(
    docId: string,
    snapshot: { seq: number; package: PackageJson },
    tree: TreeNode | null,
    issues: readonly Issue[],
    dirty: boolean,
    path: string | null,
    history: readonly JournalEntry[] = [],
  ): void {
    this.verifiedSeq = 0;
    this.verifiedSeqByNode.clear();
    this.agentMarksByNode.clear();
    this.revertedGroups.clear();
    this.set({
      docId,
      snapshot: snapshot.package,
      path,
      tree,
      seq: snapshot.seq,
      selectedId: this.reselect(snapshot.package, null),
      issues,
      history,
      canUndo: history.length > 0,
      canRedo: false,
      agentChangedIds: new Set<string>(),
      agentMarks: new Map<string, AgentMark>(),
      dirty,
      error: null,
      // A different document starts with no autosave history.
      autosave: null,
    });
    this.redoDepth = 0;
  }

  /** Validation issues for the panel; a failed query keeps the old list. */
  private async readIssues(backend: UiBackend, docId: string): Promise<readonly Issue[]> {
    try {
      return await backend['doc.validate']({ docId });
    } catch {
      return this.state.issues;
    }
  }

  /** Reads the C12 `tree` query; a failed query clears the panel data. */
  private async loadTree(backend: UiBackend, docId: string): Promise<TreeNode | null> {
    try {
      const result = await backend['doc.query']({
        docId,
        call: { query: 'tree', params: { depth: 3 } },
      });
      // `doc.query` is intentionally untyped on the protocol level (C12).
      return result as TreeNode;
    } catch {
      return null;
    }
  }

  private reselect(pkg: PackageJson, current: string | null): string | null {
    if (current !== null && findNode(pkg, current) !== null) {
      return current;
    }
    return firstNodeId(pkg);
  }

  private resetRedo(): void {
    this.redoDepth = 0;
    if (this.state.canRedo) {
      this.set({ canRedo: false });
    }
  }

  /** Recomputes marks from the current state, for example after a revert. */
  private refreshAgentMarks(): void {
    const snapshot = this.state.snapshot;
    if (snapshot === null) {
      return;
    }
    this.set(this.agentMarkPatch(this.state.history, snapshot));
  }

  /**
   * Agent changes newer than the verified revision of each node. A reverted turn
   * keeps its journal entries, so the revert group excludes the turn it
   * cancelled. Mark time and author belong to the node's newest live entry.
   */
  private agentMarkPatch(
    history: readonly JournalEntry[],
    snapshot: PackageJson,
  ): Pick<DocState, 'agentChangedIds' | 'agentMarks'> {
    const liveGroups = new Set(history.map((entry) => entry.group));
    const cancelled = new Set<string>();
    for (const [group, revertGroup] of this.revertedGroups) {
      if (liveGroups.has(revertGroup)) {
        cancelled.add(group);
      }
    }

    const marks = new Map<string, AgentMark>();
    for (const entry of history) {
      if (entry.author === 'user' || entry.author === 'cli') {
        continue;
      }
      if (cancelled.has(entry.group)) {
        continue;
      }
      for (const ref of entry.changed) {
        const id = refNodeId(snapshot, ref);
        if (id === undefined) {
          continue;
        }
        const verified = Math.max(this.verifiedSeq, this.verifiedSeqByNode.get(id) ?? 0);
        if (entry.seq <= verified) {
          continue;
        }
        const current = marks.get(id);
        if (current !== undefined && current.seq >= entry.seq) {
          continue;
        }
        const cached = this.agentMarksByNode.get(id);
        const at = cached !== undefined && cached.seq === entry.seq ? cached.at : new Date();
        marks.set(id, { seq: entry.seq, at, by: entry.author });
      }
    }

    this.agentMarksByNode.clear();
    for (const [id, mark] of marks) {
      this.agentMarksByNode.set(id, mark);
    }

    return { agentChangedIds: new Set(marks.keys()), agentMarks: marks };
  }

  private set(patch: Partial<DocState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) {
      listener();
    }
  }

  private requireBackend(): UiBackend {
    if (this.backend === null) {
      throw new Error('The backend is not attached to the store');
    }
    return this.backend;
  }

  private requireDocId(): string {
    if (this.state.docId === null) {
      throw new Error('No document is open');
    }
    return this.state.docId;
  }
}

export function selectedNode(state: DocState): SelectedNode | null {
  if (state.snapshot === null || state.selectedId === null) {
    return null;
  }
  return findNode(state.snapshot, state.selectedId);
}

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
