import type { Issue, NodeGetResult, OpCall } from '@siqraft/core';
import type { MethodParams, MethodResult, PackageJson } from '@siqraft/protocol';

import { bytesToBase64 } from '../backend/base64.js';
import type { UiBackend } from '../backend/types.js';
import { findNode, firstNodeId, type SelectedNode } from './nodes.js';

/** Everything in `doc.save` except the document id. */
type SaveOptions = Omit<MethodParams<'doc.save'>, 'docId'>;

export interface DocState {
  readonly docId: string | null;
  readonly snapshot: PackageJson | null;
  /** Absolute `.siq` path once the document has one (Desktop/Local modes). */
  readonly path: string | null;
  readonly seq: number;
  readonly selectedId: string | null;
  readonly issues: readonly Issue[];
  readonly dirty: boolean;
  readonly busy: boolean;
  readonly error: string | null;
}

export interface DocStore {
  getState(): DocState;
  subscribe(listener: () => void): () => void;
  attach(backend: UiBackend): void;
  openBytes(bytes: Uint8Array, name: string): Promise<boolean>;
  openPath(path: string): Promise<boolean>;
  openListed(): Promise<boolean>;
  newPackage(): Promise<boolean>;
  select(id: string): void;
  apply(call: OpCall, group?: string): Promise<boolean>;
  undo(): Promise<void>;
  redo(): Promise<void>;
  nodeGet(id: string): Promise<NodeGetResult | null>;
  validate(): Promise<void>;
  save(): Promise<MethodResult<'doc.save'> | null>;
  saveTo(path: string, force?: boolean): Promise<MethodResult<'doc.save'> | null>;
  clearError(): void;
}

const INITIAL: DocState = {
  docId: null,
  snapshot: null,
  path: null,
  seq: 0,
  selectedId: null,
  issues: [],
  dirty: false,
  busy: false,
  error: null,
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
          this.set({ dirty: false, path: event.path });
        }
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
      this.replaceDocument(entry.docId, snapshot, [], entry.dirty, entry.path ?? null);
      return true;
    } catch (error) {
      this.set({ error: messageOf(error) });
      return false;
    } finally {
      this.set({ busy: false });
    }
  }

  async newPackage(): Promise<boolean> {
    const opened = await this.load(() => this.requireBackend()['doc.new']({}));
    if (opened) {
      this.set({ dirty: true });
    }
    return opened;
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
      return true;
    } catch (error) {
      this.set({ error: messageOf(error) });
      return false;
    }
  }

  async undo(): Promise<void> {
    const backend = this.requireBackend();
    const docId = this.requireDocId();
    try {
      await backend['doc.undo']({ docId });
    } catch (error) {
      this.set({ error: messageOf(error) });
    }
  }

  async redo(): Promise<void> {
    const backend = this.requireBackend();
    const docId = this.requireDocId();
    try {
      await backend['doc.redo']({ docId });
    } catch (error) {
      this.set({ error: messageOf(error) });
    }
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

  async validate(): Promise<void> {
    const backend = this.requireBackend();
    const docId = this.requireDocId();
    this.set({ busy: true, error: null });
    try {
      const issues = await backend['doc.validate']({ docId });
      this.set({ issues, busy: false });
    } catch (error) {
      this.set({ busy: false, error: messageOf(error) });
    }
  }

  async save(): Promise<MethodResult<'doc.save'> | null> {
    return this.saveWith({});
  }

  async saveTo(path: string, force?: boolean): Promise<MethodResult<'doc.save'> | null> {
    return this.saveWith({
      path,
      ...(force === undefined ? {} : { force }),
    });
  }

  private async saveWith(options: SaveOptions): Promise<MethodResult<'doc.save'> | null> {
    const backend = this.requireBackend();
    const docId = this.requireDocId();
    this.set({ busy: true, error: null });
    try {
      const result = await backend['doc.save']({ docId, ...options });
      this.set({ busy: false, dirty: false, issues: result.issues, path: result.path });
      return result;
    } catch (error) {
      this.set({ busy: false, error: messageOf(error) });
      return null;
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
      this.replaceDocument(opened.docId, opened.snapshot, opened.warnings ?? [], false, path);
      this.set({ busy: false });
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
          this.set({
            snapshot: snapshot.package,
            seq: snapshot.seq,
            selectedId: this.reselect(snapshot.package, this.state.selectedId),
            dirty: true,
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
    issues: readonly Issue[],
    dirty: boolean,
    path: string | null,
  ): void {
    this.set({
      docId,
      snapshot: snapshot.package,
      path,
      seq: snapshot.seq,
      selectedId: this.reselect(snapshot.package, null),
      issues,
      dirty,
      error: null,
    });
  }

  private reselect(pkg: PackageJson, current: string | null): string | null {
    if (current !== null && findNode(pkg, current) !== null) {
      return current;
    }
    return firstNodeId(pkg);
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
