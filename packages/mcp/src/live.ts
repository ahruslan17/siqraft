import { readFileSync } from 'node:fs';

import { OpError } from '@siqraft/core';
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import {
  BridgeCallError,
  requestBridge,
  type BridgeApplyReport,
  type BridgeClientOptions,
  type BridgeIssue,
} from '@siqraft/commands';

import type { ApplyReport, McpBackend, SnapshotInfo } from './backend.js';
import { toIssueView, type IssueView } from './issues.js';
import type { QueryCall, OpCall } from '@siqraft/core';
import { createMcpServer } from './server.js';
import { MEDIA_ADD_OP } from './tool-definitions.js';

export interface LiveBackendOptions {
  /** Unix socket path or Windows named pipe created by the server bridge. */
  readonly endpoint: string;
  /** One-time token bound to the agent session that owns this MCP process. */
  readonly token: string;
}

function issueViews(issues: readonly BridgeIssue[]): IssueView[] {
  return issues.map((issue) =>
    toIssueView({
      code: issue.code,
      severity: issue.severity,
      path: issue.path,
      params: issue.params,
    }),
  );
}

function reportOf(report: BridgeApplyReport): ApplyReport {
  return {
    changed: [...report.changed],
    ...(report.created === undefined ? {} : { created: report.created }),
    issues: issueViews(report.issues),
  };
}

/** `media.add` carries byte data on the wire (hole 12); the client reads the path. */
function mediaAddParams(params: unknown): {
  readonly category: string;
  readonly name: string;
  readonly bytes: string;
} {
  if (typeof params !== 'object' || params === null) {
    throw new OpError('request.invalidParams', `${MEDIA_ADD_OP} requires parameters`);
  }

  const record = params as Record<string, unknown>;
  const category = record['category'];
  const name = record['name'];
  if (typeof category !== 'string' || typeof name !== 'string') {
    throw new OpError(
      'request.invalidParams',
      `${MEDIA_ADD_OP} requires \`category\` and \`name\``,
    );
  }

  const direct = record['data'];
  let bytes: Uint8Array;
  if (direct instanceof Uint8Array) {
    bytes = direct;
  } else {
    const path = record['path'];
    if (typeof path !== 'string' || path === '') {
      throw new OpError(`${MEDIA_ADD_OP}.path`, `${MEDIA_ADD_OP} requires a non-empty \`path\``);
    }
    bytes = readFileSync(path);
  }

  return { category, name, bytes: Buffer.from(bytes).toString('base64') };
}

/**
 * MCP backend that forwards every call to the running server over its local
 * bridge. It owns no document; `save` exists only behind the user’s
 * confirmation dialog (INV-A6).
 */
export class LiveBackend implements McpBackend {
  private readonly options: BridgeClientOptions;

  constructor(options: LiveBackendOptions) {
    this.options = options;
  }

  async apply(call: OpCall): Promise<ApplyReport> {
    const report =
      call.op === MEDIA_ADD_OP
        ? await this.call<BridgeApplyReport>('mediaAdd', mediaAddParams(call.params))
        : await this.call<BridgeApplyReport>('apply', call);
    return reportOf(report);
  }

  async query(call: QueryCall): Promise<unknown> {
    return this.call('query', call);
  }

  async validate(): Promise<IssueView[]> {
    const issues = await this.call<BridgeIssue[]>('validate', {});
    return issueViews(issues);
  }

  /**
   * The agent never learns the `.siq` path (INV-A2); the live document is
   * identified only by its display name.
   */
  snapshotInfo(): SnapshotInfo {
    return { path: 'live', name: 'live package', seq: 0, savedSeq: 0, dirty: false };
  }

  private async call<T>(method: Parameters<typeof requestBridge>[1], params: unknown): Promise<T> {
    try {
      return (await requestBridge(this.options, method, params)) as T;
    } catch (error) {
      if (error instanceof BridgeCallError) {
        throw new OpError(error.code, error.message, error.path);
      }
      throw error;
    }
  }
}

export type ServeLiveOptions = LiveBackendOptions;

/** Runs the MCP server over stdio, backed by the server bridge. */
export async function serveLiveMcp(options: ServeLiveOptions): Promise<void> {
  const backend = new LiveBackend(options);
  const server = createMcpServer(backend);
  await server.connect(new StdioServerTransport());
}
