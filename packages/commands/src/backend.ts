import { existsSync, readFileSync } from 'node:fs';
import { basename } from 'node:path';

import {
  coreQueries,
  createEmptyPackage,
  createIdGenerator,
  OpError,
  QueryError,
  readPackage,
  validate,
  writePackage,
  type Author,
  type ContainerWarning,
  type Issue,
  type MediaCategory,
  type OpCall,
  type Package,
  type QueryCall,
  type XmlWarning,
} from '@siqraft/core';

import { CommandError } from './errors.js';
import { applyOpCalls } from './ops-transport.js';
import { writePackageFile } from './package-file.js';
import {
  dedupeRefs,
  describeChanged,
  describeCreated,
  type CreatedRefView,
  type NodeRefView,
} from './refs.js';
import { nodeNotFound } from './target.js';

export type MaybePromise<T> = T | Promise<T>;

/** Result of one mutation in the contract shape from docs/cli.md. */
export interface ApplyReport {
  readonly changed: readonly NodeRefView[];
  readonly created?: CreatedRefView;
  /** Problems introduced by this call; earlier problems are not repeated. */
  readonly issues: readonly Issue[];
  /** True when the call only touched the local snapshot (`--dry-run`). */
  readonly dryRun?: boolean;
}

/** Bytes and final name of one media file to install. */
export interface MediaAddInput {
  readonly category: MediaCategory;
  readonly name: string;
  readonly bytes: Uint8Array;
}

export interface MediaGetInput {
  readonly category: MediaCategory;
  readonly name: string;
}

/** One journal entry as `history` reports it (docs/cli.md, `Document`). */
export interface HistoryEntryView {
  readonly seq: number;
  readonly author: Author;
  readonly group: string;
  readonly label?: string;
  readonly changed: readonly NodeRefView[];
}

export interface HistoryQuery {
  readonly limit?: number;
  readonly author?: string;
}

export interface SaveInput {
  /** Target path; defaults to the file of a file backend or the document path of a live one. */
  readonly path?: string;
  /** Write even when validation finds errors. */
  readonly allowErrors?: boolean;
}

export interface SaveReport {
  readonly path: string;
  readonly saved: boolean;
  readonly issues: readonly Issue[];
}

/** Result of one `undo`/`redo`/`revert` call: what the journal stepped over. */
export interface HistoryReport {
  readonly seq: number;
  readonly changed: readonly NodeRefView[];
  readonly issues: readonly Issue[];
}

/**
 * Everything a command needs from a document, independent of where it lives.
 * `history`/`undo`/`redo`/`revert` exist only for live documents; the file
 * backend answers `history.fileMode` because no journal survives a call.
 */
export interface CommandBackend {
  /** Current in-memory model; commands resolve refs against it. */
  readonly pkg: Package;
  /**
   * True when a node id from one command can be reused in a later command.
   * A CLI file backend reads the file afresh for every call, so ids are
   * session-only there; a live document and an MCP file session keep them.
   */
  readonly idsAcrossCalls: boolean;
  /** True when mutations are applied to a local copy and never sent. */
  readonly dryRun?: boolean;
  apply(call: OpCall | readonly OpCall[]): MaybePromise<ApplyReport>;
  query(call: QueryCall): MaybePromise<unknown>;
  /** Validate the current model, or one explicit transaction state (`apply`). */
  validate(pkg?: Package): MaybePromise<Issue[]>;
  history(options?: HistoryQuery): MaybePromise<readonly HistoryEntryView[]>;
  undo(): MaybePromise<HistoryReport | undefined>;
  redo(): MaybePromise<HistoryReport | undefined>;
  revert(group: string): MaybePromise<HistoryReport | undefined>;
  /** Write the document; a live backend asks the user first (INV-A6). */
  save(options?: SaveInput): MaybePromise<SaveReport>;
  /** Install bytes; returns the actual (sanitized) name as `created`. */
  mediaAdd(input: MediaAddInput): MaybePromise<ApplyReport>;
  /** Read the bytes of one media file. */
  mediaGet(input: MediaGetInput): MaybePromise<Uint8Array>;
  /**
   * Replace the model and persist it once. `apply` runs every step against an
   * intermediate model and reaches the file only here, so a failing step
   * leaves the file untouched. `calls` is the accumulated op script that a
   * live backend commits atomically through `applyMany`.
   */
  commit(pkg: Package, calls?: readonly OpCall[]): MaybePromise<void>;
}

export interface FileBackendOptions {
  readonly file: string;
  /** Directory that relative media paths are resolved against. */
  readonly baseDir?: string;
  /** Allow a missing file: the document starts as an empty package in memory. */
  readonly create?: boolean;
  /** Do not write when validation finds errors. */
  readonly strict?: boolean;
  /** Apply in memory and report, but never write the file. */
  readonly dryRun?: boolean;
  /**
   * Whether node ids stay valid across calls. Defaults to true; the CLI
   * passes false because it reopens the file for every invocation.
   */
  readonly idsAcrossCalls?: boolean;
}

function issueKey(issue: Issue): string {
  return `${issue.code}\u0000${issue.path}\u0000${JSON.stringify(issue.params)}`;
}

/** Issues present after a call but not before it; earlier problems are not repeated. */
export function newIssues(before: readonly Issue[], after: readonly Issue[]): Issue[] {
  const known = new Set(before.map(issueKey));
  return after.filter((issue) => !known.has(issueKey(issue)));
}

/** Maps a core op failure to the command contract error with hint and see (INV-K3). */
export function translateOpError(pkg: Package, error: OpError): CommandError {
  if (error.code === 'node.notFound' && error.path !== undefined) {
    // Expand the op's bare reference into the INV-K3 error with nearby paths.
    return nodeNotFound(pkg, error.path);
  }
  return new CommandError(error.code, error.message, {
    hint: 'Run `siqraft ops` to inspect the operation parameters.',
    see: 'siqraft help',
  });
}

function refOfCall(call: QueryCall): string | undefined {
  if (typeof call.params !== 'object' || call.params === null) {
    return undefined;
  }
  const params = call.params as Record<string, unknown>;
  for (const key of ['node', 'under']) {
    const value = params[key];
    if (typeof value === 'object' && value !== null) {
      const record = value as Record<string, unknown>;
      if (typeof record['id'] === 'string') {
        return `#${record['id']}`;
      }
      if (typeof record['path'] === 'string') {
        return record['path'];
      }
    }
  }
  return undefined;
}

function splitWarnings(warnings: readonly (ContainerWarning | XmlWarning)[]): {
  containerWarnings: ContainerWarning[];
  xmlWarnings: XmlWarning[];
} {
  const containerWarnings: ContainerWarning[] = [];
  const xmlWarnings: XmlWarning[] = [];
  for (const warning of warnings) {
    if ('entry' in warning) {
      containerWarnings.push(warning);
    } else {
      xmlWarnings.push(warning);
    }
  }
  return { containerWarnings, xmlWarnings };
}

/**
 * Backend over one `.siq` file. Reads run against the in-memory model; a
 * mutation writes the file atomically unless `--dry-run` is set or `--strict`
 * is set and validation found errors.
 */
export class FileBackend implements CommandBackend {
  private model: Package;
  private warnings: readonly (ContainerWarning | XmlWarning)[];
  private packageBytes: number | undefined;
  private readonly file: string;
  private readonly baseDir: string;
  private readonly strict: boolean;
  private readonly dryRunMode: boolean;
  private readonly stableIds: boolean;

  private constructor(
    pkg: Package,
    file: string,
    warnings: readonly (ContainerWarning | XmlWarning)[],
    packageBytes: number | undefined,
    options: FileBackendOptions,
  ) {
    this.model = pkg;
    this.file = file;
    this.warnings = warnings;
    this.packageBytes = packageBytes;
    this.baseDir = options.baseDir ?? process.cwd();
    this.strict = options.strict === true;
    this.dryRunMode = options.dryRun === true;
    this.stableIds = options.idsAcrossCalls !== false;
  }

  static open(options: FileBackendOptions): FileBackend {
    if (!existsSync(options.file)) {
      if (options.create !== true) {
        // Let readFileSync report ENOENT so the CLI maps it to `io.ENOENT`.
        readFileSync(options.file);
      }
      const name = basename(options.file).replace(/\.siq$/iu, '') || 'package';
      const pkg = createEmptyPackage(createIdGenerator(), name, { credit: true });
      return new FileBackend(pkg, options.file, [], undefined, options);
    }

    const bytes = readFileSync(options.file);
    const { package: pkg, warnings } = readPackage(bytes);
    return new FileBackend(pkg, options.file, warnings, bytes.byteLength, options);
  }

  get pkg(): Package {
    return this.model;
  }

  get dryRun(): boolean {
    return this.dryRunMode;
  }

  get idsAcrossCalls(): boolean {
    return this.stableIds;
  }

  apply(call: OpCall | readonly OpCall[]): ApplyReport {
    const calls = Array.isArray(call) ? call : [call as OpCall];
    const before = this.issues();
    const pkgBefore = this.model;

    let applied;
    try {
      applied = applyOpCalls(pkgBefore, calls, { baseDir: this.baseDir });
    } catch (error) {
      if (error instanceof OpError) {
        throw translateOpError(pkgBefore, error);
      }
      throw error;
    }

    this.model = applied.pkg;
    const after = this.issues();
    const changed = dedupeRefs(
      applied.results.flatMap((result) => describeChanged(pkgBefore, this.pkg, result.changed)),
    );
    const created = applied.results.reduce<CreatedRefView | undefined>(
      (last, result) => describeCreated(result.created, pkgBefore, this.pkg) ?? last,
      undefined,
    );

    const errors = after.filter((issue) => issue.severity === 'error');
    const shouldWrite = !this.dryRunMode && !(this.strict && errors.length > 0);
    if (shouldWrite && calls.length > 0) {
      writePackageFile(this.file, this.pkg);
      this.packageBytes = writePackage(this.pkg).byteLength;
      // The archive was rewritten by core; stale read warnings no longer apply.
      this.warnings = [];
    }

    const report: ApplyReport = {
      changed,
      issues: newIssues(before, after),
    };
    return created === undefined ? report : { ...report, created };
  }

  query(call: QueryCall): unknown {
    try {
      return coreQueries.run(this.pkg, call);
    } catch (error) {
      if (error instanceof QueryError && error.code === 'node.notFound') {
        const ref = refOfCall(call);
        if (ref !== undefined) {
          throw nodeNotFound(this.pkg, ref);
        }
      }
      throw error;
    }
  }

  validate(pkg: Package = this.model): Issue[] {
    const { containerWarnings, xmlWarnings } = splitWarnings(this.warnings);
    return validate(pkg, {
      // The recorded byte count describes the file, so only use it for that model.
      ...(pkg === this.model && this.packageBytes !== undefined
        ? { packageBytes: this.packageBytes }
        : {}),
      containerWarnings,
      xmlWarnings,
    });
  }

  history(): never {
    throw new CommandError('history.fileMode', 'A `.siq` file has no journal between CLI calls.', {
      hint: 'Undo, redo and revert work on a document open in the app; open it and use SIQRAFT_LIVE.',
      see: 'siqraft help history',
    });
  }

  undo(): never {
    return this.history();
  }

  redo(): never {
    return this.history();
  }

  revert(): never {
    return this.history();
  }

  save(options: SaveInput = {}): SaveReport {
    const target = options.path ?? this.file;
    const issues = this.validate(this.pkg);
    const errors = issues.filter((issue) => issue.severity === 'error');
    if (errors.length > 0 && options.allowErrors !== true) {
      return { path: target, saved: false, issues };
    }
    if (!this.dryRunMode) {
      writePackageFile(target, this.pkg);
      this.packageBytes = writePackage(this.pkg).byteLength;
      this.warnings = [];
    }
    return { path: target, saved: !this.dryRunMode, issues };
  }

  commit(pkg: Package, calls?: readonly OpCall[]): void {
    void calls;
    const blocked = this.strict && this.validate(pkg).some((issue) => issue.severity === 'error');
    this.model = pkg;
    if (this.dryRunMode || blocked) {
      return;
    }
    writePackageFile(this.file, pkg);
    this.packageBytes = writePackage(pkg).byteLength;
    // The archive was rewritten by core; stale read warnings no longer apply.
    this.warnings = [];
  }

  mediaAdd(input: MediaAddInput): ApplyReport {
    return this.apply({
      op: 'media.add',
      params: { category: input.category, name: input.name, data: input.bytes },
    });
  }

  mediaGet(input: MediaGetInput): Uint8Array {
    const entry = this.model.media[input.category].find(
      (candidate) => candidate.name === input.name,
    );
    if (entry === undefined) {
      throw new CommandError(
        'media.notFound',
        `Media file not found: ${input.category}/${input.name}.`,
        {
          hint: 'Run `siqraft media list` to see the media files in the package.',
          see: 'siqraft help media get',
        },
      );
    }
    return entry.data().slice();
  }

  private issues(): Issue[] {
    const { containerWarnings, xmlWarnings } = splitWarnings(this.warnings);
    return validate(this.pkg, {
      ...(this.packageBytes === undefined ? {} : { packageBytes: this.packageBytes }),
      containerWarnings,
      xmlWarnings,
    });
  }
}
