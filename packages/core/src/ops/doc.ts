import type { NodeRef } from '../model/refs.js';
import type { Package } from '../model/types.js';
import { OpError } from './errors.js';
import type { Author, JournalEntry, OpCall, OpContext, OpResult, Registry } from './types.js';

interface RedoEntry {
  readonly call: OpCall;
  readonly author: Author;
  readonly group: string;
  readonly label?: string;
}

interface RedoGroup {
  readonly entries: RedoEntry[];
}

export interface ChangeEvent {
  readonly seq: number;
  readonly changed: NodeRef[];
}

type Listener = (event: ChangeEvent) => void;

/**
 * A document is a package plus its journal. All mutations go through the
 * registry, so the journal can always undo and redo whole groups.
 */
export class Doc {
  private current: Package;
  private readonly registry: Registry;
  private readonly ctx: OpContext;
  private journal: JournalEntry[] = [];
  private redoStack: RedoGroup[] = [];
  private seqCounter = 0;
  private groupCounter = 0;
  private readonly groupLabels = new Map<string, string>();
  private readonly openGroups = new Map<string, { author: Author; label: string }>();
  private readonly listeners = new Set<Listener>();

  constructor(pkg: Package, registry: Registry, ctx: OpContext) {
    this.current = pkg;
    this.registry = registry;
    this.ctx = ctx;
  }

  get pkg(): Package {
    return this.current;
  }

  get seq(): number {
    return this.seqCounter;
  }

  apply(call: OpCall, meta: { author: Author; group?: string; label?: string }): OpResult {
    const result = this.registry.apply(this.current, call, this.ctx);
    const group = meta.group ?? this.nextGroupId();
    const label = meta.label ?? this.groupLabels.get(group);
    const seq = this.seqCounter + 1;

    this.current = result.pkg;
    this.seqCounter = seq;
    this.journal.push({
      seq,
      call,
      inverse: result.inverse,
      author: meta.author,
      group,
      ...(label === undefined ? {} : { label }),
      changed: result.changed,
    });
    this.redoStack = [];
    this.emit({ seq, changed: result.changed });
    return result;
  }

  beginGroup(author: Author, label: string): string {
    const id = this.nextGroupId();
    this.groupLabels.set(id, label);
    this.openGroups.set(id, { author, label });
    return id;
  }

  endGroup(id: string): void {
    this.openGroups.delete(id);
  }

  /** Undoes the trailing group. Returns the entries that were undone. */
  undo(): JournalEntry[] | undefined {
    const last = this.journal[this.journal.length - 1];
    if (last === undefined) {
      return undefined;
    }

    const group = last.group;
    const groupEntries: JournalEntry[] = [];
    for (let index = this.journal.length - 1; index >= 0; index -= 1) {
      const entry = this.journal[index];
      if (entry === undefined || entry.group !== group) {
        break;
      }
      groupEntries.unshift(entry);
    }

    let work = this.current;
    const redoEntries: RedoEntry[] = [];
    const changed: NodeRef[] = [];

    for (let index = groupEntries.length - 1; index >= 0; index -= 1) {
      const entry = groupEntries[index];
      if (entry === undefined) {
        continue;
      }
      const result = this.applyForHistory(work, entry.inverse, 'undo');
      work = result.pkg;
      changed.push(...result.changed);
      redoEntries.unshift({
        call: result.inverse,
        author: entry.author,
        group: entry.group,
        ...(entry.label === undefined ? {} : { label: entry.label }),
      });
    }

    this.journal = this.journal.slice(0, this.journal.length - groupEntries.length);
    this.current = work;
    this.redoStack.push({ entries: redoEntries });
    this.emit({ seq: this.nextSequence(), changed });
    return groupEntries;
  }

  /** Redoes the most recently undone group. */
  redo(meta?: { author?: Author }): JournalEntry[] | undefined {
    const group = this.redoStack.pop();
    if (group === undefined) {
      return undefined;
    }

    let work = this.current;
    const entries: JournalEntry[] = [];
    const changed: NodeRef[] = [];
    const firstSeq = this.seqCounter + 1;

    try {
      for (const redoEntry of group.entries) {
        const result = this.registry.apply(work, redoEntry.call, this.ctx);
        work = result.pkg;
        const label = redoEntry.label ?? this.groupLabels.get(redoEntry.group);
        entries.push({
          seq: firstSeq + entries.length,
          call: redoEntry.call,
          inverse: result.inverse,
          author: meta?.author ?? redoEntry.author,
          group: redoEntry.group,
          ...(label === undefined ? {} : { label }),
          changed: result.changed,
        });
        changed.push(...result.changed);
      }
    } catch (error) {
      this.redoStack.push(group);
      throw this.conflict('redo', error);
    }

    this.current = work;
    this.journal.push(...entries);
    this.seqCounter = firstSeq + entries.length - 1;
    this.emit({ seq: this.seqCounter, changed });
    return entries;
  }

  /**
   * Reverts an arbitrary journal group. The revert is recorded as a new group;
   * history is not rewritten. If any inverse fails the model stays unchanged.
   */
  revertGroup(id: string, meta?: { author?: Author }): void {
    const groupEntries = this.journal.filter((entry) => entry.group === id);
    if (groupEntries.length === 0) {
      throw new OpError('undo.conflict', `No active journal group: ${id}`);
    }

    const newGroup = this.nextGroupId();
    const author = meta?.author ?? 'user';
    let work = this.current;
    const entries: JournalEntry[] = [];
    const changed: NodeRef[] = [];
    const firstSeq = this.seqCounter + 1;

    try {
      for (let index = groupEntries.length - 1; index >= 0; index -= 1) {
        const entry = groupEntries[index];
        if (entry === undefined) {
          continue;
        }
        const result = this.applyForHistory(work, entry.inverse, `revert group ${id}`);
        work = result.pkg;
        entries.unshift({
          seq: firstSeq + index,
          call: entry.inverse,
          inverse: result.inverse,
          author,
          group: newGroup,
          changed: result.changed,
        });
        changed.push(...result.changed);
      }
    } catch (error) {
      throw this.conflict(`revert group ${id}`, error);
    }

    this.current = work;
    this.journal.push(...entries);
    this.seqCounter = firstSeq + entries.length - 1;
    this.redoStack = [];
    this.emit({ seq: this.seqCounter, changed });
  }

  entries(): readonly JournalEntry[] {
    return [...this.journal];
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private nextGroupId(): string {
    this.groupCounter += 1;
    return `g${this.groupCounter}`;
  }

  private nextSequence(): number {
    this.seqCounter += 1;
    return this.seqCounter;
  }

  private applyForHistory(pkg: Package, call: OpCall, action: string): OpResult {
    try {
      return this.registry.apply(pkg, call, this.ctx);
    } catch (error) {
      if (error instanceof OpError) {
        throw new OpError(
          'undo.conflict',
          `Cannot ${action}: ${error.code}: ${error.message}`,
          error.path,
        );
      }
      throw error;
    }
  }

  private conflict(action: string, error: unknown): OpError {
    if (error instanceof OpError) {
      return new OpError(
        'undo.conflict',
        `Cannot ${action}: ${error.code}: ${error.message}`,
        error.path,
      );
    }
    return new OpError('undo.conflict', `Cannot ${action}: ${String(error)}`);
  }

  private emit(event: ChangeEvent): void {
    for (const listener of this.listeners) {
      listener(event);
    }
  }
}
