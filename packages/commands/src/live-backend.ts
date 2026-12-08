import {
  MEDIA_CATEGORIES,
  OpError,
  validate,
  type Issue,
  type MediaCategory,
  type MediaEntry,
  type OpCall,
  type Package,
  type PackageInput,
  type QueryCall,
} from '@siqraft/core';

import {
  newIssues,
  translateOpError,
  type ApplyReport,
  type CommandBackend,
  type HistoryEntryView,
  type HistoryQuery,
  type HistoryReport,
  type MediaAddInput,
  type MediaGetInput,
  type SaveInput,
  type SaveReport,
} from './backend.js';
import { CommandError } from './errors.js';
import { requestBridge } from './bridge-client.js';
import { dedupeRefs, describeChanged, describeCreated, type CreatedRefView } from './refs.js';
import { applyOpCalls } from './ops-transport.js';
import {
  BridgeCallError,
  type BridgeApplyReport,
  type BridgeHistoryChange,
  type BridgeHistoryEntry,
  type BridgeIssue,
  type BridgeSaveReport,
  type BridgeSnapshot,
  wireOpCalls,
} from './bridge-protocol.js';

export interface LiveCommandBackendOptions {
  /** `SIQRAFT_LIVE`: bridge socket or named pipe. */
  readonly endpoint: string;
  /** `SIQRAFT_TOKEN`: token issued by the server for this agent session. */
  readonly token: string;
  /** Apply mutations to the local snapshot and never send them (docs/cli.md). */
  readonly dryRun?: boolean;
  /** Refuse a mutation that introduces validation errors, without sending it. */
  readonly strict?: boolean;
}

interface SimulatedMutation {
  readonly pkg: Package;
  readonly report: ApplyReport;
  readonly errors: number;
}

const SAVE_HINT = 'Ask the user to confirm the save in the app, then retry.';

function liveError(error: BridgeCallError): CommandError {
  const hints: Readonly<Record<string, string>> = {
    'save.denied': SAVE_HINT,
    'doc.hasErrors': 'Run `siqraft validate`; pass --allow-errors only with the user’s consent.',
    'doc.noPath': 'Pass a target with `save --as <path>` and let the user confirm it.',
    'doc.changedOnDisk': 'The file changed after it was opened; ask the user to reopen it.',
    'auth.denied': 'The session token expired; restart the agent session.',
  };
  return new CommandError(error.code, error.message, {
    hint: hints[error.code] ?? 'The live document rejected the command.',
    see: 'siqraft help',
  });
}

async function request<T>(
  options: LiveCommandBackendOptions,
  method: Parameters<typeof requestBridge>[1],
  params: unknown,
): Promise<T> {
  try {
    return (await requestBridge(options, method, params)) as T;
  } catch (error) {
    if (error instanceof BridgeCallError) {
      throw liveError(error);
    }
    throw error;
  }
}

/** Rebuilds the model from a snapshot; media bytes are never sent with it. */
function materialize(snapshot: BridgeSnapshot): Package {
  const media = {} as Record<MediaCategory, readonly MediaEntry[]>;
  for (const category of MEDIA_CATEGORIES) {
    media[category] = (snapshot.media[category] ?? []).map((entry) => ({
      name: entry.name,
      size: entry.size,
      data: () => new Uint8Array(0),
    }));
  }
  const input: PackageInput = snapshot.package;
  return { ...input, media, unknownEntries: [] };
}

function toIssue(issue: BridgeIssue): Issue {
  return {
    code: issue.code,
    severity: issue.severity,
    path: issue.path,
    params: { ...issue.params },
    ...(issue.nodeId === undefined ? {} : { nodeId: issue.nodeId }),
  };
}

function reportOf(report: BridgeApplyReport): ApplyReport {
  return {
    changed: dedupeRefs(report.changed),
    ...(report.created === undefined ? {} : { created: report.created }),
    issues: report.issues.map(toIssue),
  };
}

/**
 * Backend over the document open in the app. Every call travels through the
 * agent bridge; the command layer cannot tell it apart from a file backend
 * (INV-K5). The agent never learns the `.siq` path (INV-A2).
 */
export class LiveCommandBackend implements CommandBackend {
  private model: Package = { ...emptyModel() };
  private readonly options: LiveCommandBackendOptions;

  private constructor(options: LiveCommandBackendOptions) {
    this.options = options;
  }

  /** Connects and reads the current model; the CLI awaits this before a command runs. */
  static async open(options: LiveCommandBackendOptions): Promise<LiveCommandBackend> {
    const backend = new LiveCommandBackend(options);
    await backend.refresh();
    return backend;
  }

  get pkg(): Package {
    return this.model;
  }

  get dryRun(): boolean {
    return this.options.dryRun === true;
  }

  get idsAcrossCalls(): boolean {
    return true;
  }

  async apply(call: OpCall | readonly OpCall[]): Promise<ApplyReport> {
    const calls = Array.isArray(call) ? call : [call as OpCall];

    if (this.dryRun || this.options.strict === true) {
      const simulated = this.simulate(calls);
      this.refuseErrors(simulated);
      if (this.dryRun) {
        this.model = simulated.pkg;
        return { ...simulated.report, dryRun: true };
      }
    }

    const report =
      calls.length === 1
        ? await request<BridgeApplyReport>(this.options, 'apply', wireOpCalls(calls)[0])
        : await request<BridgeApplyReport>(this.options, 'applyMany', {
            calls: wireOpCalls(calls),
          });
    await this.refresh();
    return reportOf(report);
  }

  async query(call: QueryCall): Promise<unknown> {
    return request<unknown>(this.options, 'query', call);
  }

  validate(pkg: Package = this.model): Issue[] {
    return validate(pkg);
  }

  async history(options: HistoryQuery = {}): Promise<readonly HistoryEntryView[]> {
    const entries = await request<readonly BridgeHistoryEntry[]>(this.options, 'history', {
      ...(options.limit === undefined ? {} : { limit: options.limit }),
      ...(options.author === undefined ? {} : { author: options.author }),
    });
    return entries;
  }

  async undo(): Promise<HistoryReport | undefined> {
    this.refuseJournalDryRun();
    return this.step('undo', {});
  }

  async redo(): Promise<HistoryReport | undefined> {
    this.refuseJournalDryRun();
    return this.step('redo', {});
  }

  async revert(group: string): Promise<HistoryReport | undefined> {
    this.refuseJournalDryRun();
    return this.step('revert', { group });
  }

  async save(options: SaveInput = {}): Promise<SaveReport> {
    if (this.dryRun) {
      return {
        path: options.path ?? 'live',
        saved: false,
        issues: this.validate(),
      };
    }

    let report: BridgeSaveReport;
    try {
      report = await request<BridgeSaveReport>(this.options, 'save', {
        ...(options.path === undefined ? {} : { path: options.path }),
        ...(options.allowErrors === true ? { allowErrors: true } : {}),
      });
    } catch (error) {
      if (error instanceof CommandError && error.code === 'doc.hasErrors') {
        const issues = this.validate();
        return { path: options.path ?? '', saved: false, issues };
      }
      throw error;
    }
    await this.refresh();
    return { path: report.path, saved: report.saved, issues: report.issues.map(toIssue) };
  }

  async mediaAdd(input: MediaAddInput): Promise<ApplyReport> {
    const report = await request<BridgeApplyReport>(this.options, 'mediaAdd', {
      category: input.category,
      name: input.name,
      bytes: Buffer.from(input.bytes).toString('base64'),
    });
    await this.refresh();
    return reportOf(report);
  }

  async mediaGet(input: MediaGetInput): Promise<Uint8Array> {
    const { bytes } = await request<{ readonly bytes: string }>(this.options, 'mediaGet', {
      category: input.category,
      name: input.name,
    });
    return new Uint8Array(Buffer.from(bytes, 'base64'));
  }

  async commit(pkg: Package, calls: readonly OpCall[] = []): Promise<void> {
    if (this.dryRun) {
      this.model = pkg;
      return;
    }
    if (calls.length === 0) {
      return;
    }
    if (this.options.strict === true) {
      this.refuseErrors(this.simulate(calls));
    }
    await request<BridgeApplyReport>(this.options, 'applyMany', { calls: wireOpCalls(calls) });
    await this.refresh();
  }

  /**
   * Applies calls to the local snapshot only. The result mirrors a backend
   * report, so `--dry-run` and `--strict` never reach the bridge.
   */
  private simulate(calls: readonly OpCall[]): SimulatedMutation {
    const before = this.model;
    const beforeIssues = validate(before);
    let applied;
    try {
      applied = applyOpCalls(before, calls, { baseDir: process.cwd() });
    } catch (error) {
      if (error instanceof OpError) {
        throw translateOpError(before, error);
      }
      throw error;
    }

    const after = applied.pkg;
    const issues = newIssues(beforeIssues, validate(after));
    const changed = dedupeRefs(
      applied.results.flatMap((result) => describeChanged(before, after, result.changed)),
    );
    const created = applied.results.reduce<CreatedRefView | undefined>(
      (last, result) => describeCreated(result.created, before, after) ?? last,
      undefined,
    );
    const report: ApplyReport = {
      changed,
      ...(created === undefined ? {} : { created }),
      issues,
    };
    return {
      pkg: after,
      report,
      errors: issues.filter((issue) => issue.severity === 'error').length,
    };
  }

  /** `--strict`: refuse the mutation before anything is sent. */
  private refuseErrors(simulated: SimulatedMutation): void {
    if (this.options.strict !== true || simulated.errors === 0) {
      return;
    }
    const first = simulated.report.issues.find((issue) => issue.severity === 'error');
    throw new CommandError(
      'validation.errors',
      `The command would introduce ${String(simulated.errors)} validation error(s); nothing was changed.`,
      {
        hint:
          first === undefined
            ? 'Fix the package before applying the command.'
            : `${first.path}: ${first.code}. Run \`siqraft validate\` for the full list.`,
        see: 'siqraft help validate',
      },
    );
  }

  private refuseJournalDryRun(): void {
    if (!this.dryRun) {
      return;
    }
    throw new CommandError(
      'dryRun.unsupported',
      '`--dry-run` cannot preview undo, redo or revert: the journal lives on the server.',
      {
        hint: 'Run `history` to inspect the journal, then repeat the command without --dry-run.',
        see: 'siqraft help history',
      },
    );
  }

  /** `undo`/`redo`/`revert` share one result shape and one refresh. */
  private async step(
    method: 'undo' | 'redo' | 'revert',
    params: unknown,
  ): Promise<HistoryReport | undefined> {
    const change = await request<BridgeHistoryChange | null>(this.options, method, params);
    if (change === null) {
      return undefined;
    }
    await this.refresh();
    return { seq: change.seq, changed: change.changed, issues: this.validate() };
  }

  private async refresh(): Promise<void> {
    this.model = materialize(await request<BridgeSnapshot>(this.options, 'snapshot', {}));
  }
}

/** Placeholder model used until the first snapshot arrives. */
function emptyModel(): Package {
  const media = {} as Record<MediaCategory, readonly MediaEntry[]>;
  for (const category of MEDIA_CATEGORIES) {
    media[category] = [];
  }
  return {
    id: 'n0',
    name: '',
    version: 5,
    packageId: '',
    restriction: '',
    date: '',
    publisher: '',
    contactUri: '',
    difficulty: 0,
    logo: '',
    language: '',
    tags: [],
    global: { authors: [], sources: [] },
    info: { authors: [], sources: [], comments: '', showmanComments: '' },
    rounds: [],
    quality: false,
    media,
    unknownEntries: [],
  };
}
