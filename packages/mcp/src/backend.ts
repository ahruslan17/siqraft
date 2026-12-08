import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

import {
  createEmptyPackage,
  createIdGenerator,
  Doc,
  walk,
  writePackage,
  coreRegistry,
  coreQueries,
  validate,
  readPackage,
  type ContainerWarning,
  type Issue,
  type NodeId,
  type OpCall,
  type QueryCall,
  type XmlWarning,
} from '@siqraft/core';

import { newErrors, toIssueView, type IssueView } from './issues.js';
import { describeChanged, describeCreated, type CreatedRefView, type NodeRefView } from './refs.js';
import { withMediaFile } from './tool-definitions.js';

/** Result of one mutation, shaped for `structuredContent` (`D-10`). */
export interface ApplyReport {
  readonly changed: NodeRefView[];
  readonly created?: CreatedRefView;
  /** Errors introduced by this call; earlier problems are not repeated. */
  readonly issues: IssueView[];
}

export interface SaveReport {
  readonly path: string;
  readonly saved: boolean;
  readonly issues: IssueView[];
}

export interface SnapshotInfo {
  readonly path: string;
  readonly name: string;
  readonly seq: number;
  readonly savedSeq: number;
  readonly dirty: boolean;
}

/** File backends answer synchronously; the live backend awaits the bridge. */
export type MaybePromise<T> = T | Promise<T>;

/**
 * Everything the MCP tools need from a document, independent of where it
 * lives. `save` is absent when the transport cannot write (`INV-A6`, A02).
 */
export interface McpBackend {
  apply(call: OpCall): MaybePromise<ApplyReport>;
  query(call: QueryCall): MaybePromise<unknown>;
  validate(): MaybePromise<IssueView[]>;
  save?(options: { readonly force?: boolean }): MaybePromise<SaveReport>;
  snapshotInfo(): SnapshotInfo;
}

export interface FileBackendOptions {
  readonly file: string;
  /** Allow a missing file: the document starts as an empty package in memory. */
  readonly create?: boolean;
}

function highestNodeNumber(pkg: ReturnType<typeof createEmptyPackage>): number {
  let highest = 0;
  walk(pkg, (node) => {
    const match = /^n(\d+)$/u.exec(node.node.id);
    if (match?.[1] !== undefined) {
      highest = Math.max(highest, Number(match[1]));
    }
  });
  return highest;
}

/**
 * `readPackage` generates its own ids from `n1`. The document context must
 * continue after them, so the generator is advanced past every loaded id.
 */
function idGeneratorAfter(pkg: ReturnType<typeof createEmptyPackage>): () => NodeId {
  const generator = createIdGenerator();
  for (let index = 0; index < highestNodeNumber(pkg); index += 1) {
    generator();
  }
  return generator;
}

function writeFileAtomic(file: string, bytes: Uint8Array): void {
  const temporary = join(dirname(file), `.${basename(file)}.${String(process.pid)}.tmp`);
  try {
    writeFileSync(temporary, bytes);
    renameSync(temporary, file);
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }
}

/**
 * MCP backend over one `.siq` file. The document lives in memory while the
 * server runs; `save` writes it atomically after validation (`INV-G3`).
 */
export class FileBackend implements McpBackend {
  private readonly doc: Doc;
  private readonly file: string;
  private containerWarnings: readonly ContainerWarning[];
  private xmlWarnings: readonly XmlWarning[];
  private packageBytes: number | undefined;
  private savedSeq: number;

  private constructor(
    doc: Doc,
    file: string,
    warnings: readonly (ContainerWarning | XmlWarning)[],
    bytes: number | undefined,
    savedSeq: number,
  ) {
    this.doc = doc;
    this.file = file;
    const containerWarnings: ContainerWarning[] = [];
    const xmlWarnings: XmlWarning[] = [];
    for (const warning of warnings) {
      if ('entry' in warning) {
        containerWarnings.push(warning);
      } else {
        xmlWarnings.push(warning);
      }
    }
    this.containerWarnings = containerWarnings;
    this.xmlWarnings = xmlWarnings;
    this.packageBytes = bytes;
    this.savedSeq = savedSeq;
  }

  /** Reads the file, or starts an empty in-memory package when `create` is set. */
  static open(options: FileBackendOptions): FileBackend {
    if (!existsSync(options.file)) {
      if (options.create !== true) {
        // Let readFileSync report ENOENT so the CLI maps it to `io.ENOENT`.
        return FileBackend.fromBytes(options.file, readFileSync(options.file));
      }

      const newId = createIdGenerator();
      const name = basename(options.file).replace(/\.siq$/iu, '') || 'package';
      const pkg = createEmptyPackage(newId, name);
      const doc = new Doc(pkg, coreRegistry, { newId });
      return new FileBackend(doc, options.file, [], undefined, 0);
    }

    return FileBackend.fromBytes(options.file, readFileSync(options.file));
  }

  private static fromBytes(file: string, bytes: Uint8Array): FileBackend {
    const { package: pkg, warnings } = readPackage(bytes);
    const newId = idGeneratorAfter(pkg);
    const doc = new Doc(pkg, coreRegistry, { newId });
    return new FileBackend(doc, file, warnings, bytes.byteLength, doc.seq);
  }

  get pkg() {
    return this.doc.pkg;
  }

  apply(call: OpCall): ApplyReport {
    const before = this.issues();
    const pkgBefore = this.doc.pkg;
    const prepared = withMediaFile(call, (path) => readFileSync(path));
    const result = this.doc.apply(prepared, { author: 'agent:mcp' });
    const pkgAfter = this.doc.pkg;
    const introduced = newErrors(before, this.issues()).map(toIssueView);
    const report: ApplyReport = {
      changed: describeChanged(pkgBefore, pkgAfter, result.changed),
      issues: introduced,
    };
    const created = describeCreated(result.created, pkgBefore, pkgAfter);
    return created === undefined ? report : { ...report, created };
  }

  query(call: QueryCall): unknown {
    return coreQueries.run(this.doc.pkg, call);
  }

  validate(): IssueView[] {
    return this.issues().map(toIssueView);
  }

  save(options: { readonly force?: boolean } = {}): SaveReport {
    // Serialize first so the online size rule is checked against the bytes we
    // are about to write, not against the size read at startup.
    const bytes = writePackage(this.doc.pkg);
    const issues = this.issues(bytes.byteLength);
    const errors = issues.filter((issue) => issue.severity === 'error');
    const views = errors.map(toIssueView);

    if (errors.length > 0 && options.force !== true) {
      return { path: this.file, saved: false, issues: views };
    }

    writeFileAtomic(this.file, bytes);
    this.packageBytes = bytes.byteLength;
    this.savedSeq = this.doc.seq;
    // The rewritten archive is produced by core, so old read warnings no longer apply.
    this.containerWarnings = [];
    this.xmlWarnings = [];

    return { path: this.file, saved: true, issues: views };
  }

  snapshotInfo(): SnapshotInfo {
    return {
      path: this.file,
      name: this.doc.pkg.name,
      seq: this.doc.seq,
      savedSeq: this.savedSeq,
      dirty: this.doc.seq !== this.savedSeq,
    };
  }

  private issues(packageBytes: number | undefined = this.packageBytes): Issue[] {
    return validate(this.doc.pkg, {
      ...(packageBytes === undefined ? {} : { packageBytes }),
      containerWarnings: this.containerWarnings,
      xmlWarnings: this.xmlWarnings,
    });
  }
}
