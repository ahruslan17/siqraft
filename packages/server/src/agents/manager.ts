import type { ChildProcess, SpawnOptions } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import type { WriteStream } from 'node:fs';
import { join } from 'node:path';
import { Readable, Writable } from 'node:stream';

import * as acp from '@agentclientprotocol/sdk';
import type { EventParams } from '@siqraft/protocol';
import spawn from 'cross-spawn';

import { AgentError } from './errors.js';
import type {
  AgentEventEmitter,
  AgentEventName,
  AgentProfile,
  AgentSessionInfo,
  AgentSessionStatus,
} from './types.js';

/** ACP client capabilities are deliberately empty: no `fs`, no `terminal`. */
const CLIENT_NAME = 'siqraft';
const CLIENT_VERSION = '0.0.0';

/** A request for permission that the UI does not answer in time is refused. */
export const DEFAULT_PERMISSION_TIMEOUT_MS = 60_000;

const LOG_FILE = 'agent.log';
const STOP_GRACE_MS = 2_000;

/** The part of the live MCP bridge the manager needs (A02). */
export interface AgentManagerBridge {
  readonly endpoint: string | undefined;
  issueToken(sessionId: string, docId: string): string;
  revokeSession(sessionId: string): void;
  beginTurn(sessionId: string, group: string, label?: string): void;
  endTurn(sessionId: string): void;
}

export type SpawnAgent = (
  command: string,
  args: readonly string[],
  options: SpawnOptions,
) => ChildProcess;

/** Result of one prompt; the group is the closed journal group of the turn. */
export interface PromptOutcome {
  readonly stopReason: acp.StopReason;
  readonly group: string;
}

export interface AgentManagerOptions {
  /** Application data directory; session folders live in `<dataDir>/sessions`. */
  readonly dataDir: string;
  readonly bridge: AgentManagerBridge;
  /** Absolute path to the CLI entry that exposes `siqraft mcp --live`. */
  readonly cliMain: string;
  /** Launcher for the live MCP server; defaults to the current Node executable. */
  readonly nodeCommand?: string;
  /**
   * Arguments before `cliMain` in the MCP server command; `['/c']` when the CLI
   * entry is a Windows `.cmd` shim started through `cmd.exe`.
   */
  readonly cliArgs?: readonly string[];
  /** Profiles resolvable by `agent.start`; A04 supplies the built-in and custom list. */
  readonly profiles?: readonly AgentProfile[];
  readonly events?: AgentEventEmitter;
  readonly permissionTimeoutMs?: number;
  /** Test seam: defaults to `cross-spawn`. */
  readonly spawn?: SpawnAgent;
}

interface PendingPermission {
  readonly optionIds: ReadonlySet<string>;
  readonly settle: (response: acp.RequestPermissionResponse) => void;
}

interface RunningSession {
  readonly sessionId: string;
  readonly profile: AgentProfile;
  readonly docId: string;
  readonly cwd: string;
  readonly child: ChildProcess;
  readonly log: WriteStream;
  readonly permissions: Map<string, PendingPermission>;
  connection?: acp.ClientConnection;
  acpSessionId?: string;
  status: AgentSessionStatus;
  turnGroup: string | undefined;
  turns: number;
  permissionSeq: number;
  logClosed: boolean;
  /** Why the process or ACP connection ended; used for `agent.exited` messages. */
  exitReason: string | null;
}

function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function exitReasonOf(code: number | null, signal: NodeJS.Signals | null): string {
  if (signal !== null) {
    return `Agent process was terminated by ${signal}`;
  }
  return `Agent process exited with code ${String(code)}`;
}

function cancelledResponse(): acp.RequestPermissionResponse {
  return { outcome: { outcome: 'cancelled' } };
}

/** First 120 characters of the prompt text; the history panel turn title. */
function promptLabel(prompt: readonly acp.ContentBlock[]): string | undefined {
  const text = prompt
    .flatMap((block) => (block.type === 'text' ? [block.text] : []))
    .join('\n')
    .trim();
  return text === '' ? undefined : text.slice(0, 120);
}

/**
 * Refuses a permission request: picks a `reject_*` option when the agent offers
 * one, otherwise cancels the request (INV-A7).
 */
function denyResponse(options: readonly acp.PermissionOption[]): acp.RequestPermissionResponse {
  const reject = options.find(
    (option) => option.kind === 'reject_once' || option.kind === 'reject_always',
  );
  return reject === undefined
    ? cancelledResponse()
    : { outcome: { outcome: 'selected', optionId: reject.optionId } };
}

/**
 * Owns agent processes and their ACP sessions (A03). One `start` call spawns
 * one agent process in `<dataDir>/sessions/<sessionId>`; every prompt is one
 * bridge turn group, so a crash or a stop leaves the applied part closed
 * (INV-A3).
 *
 * The agent never learns the `.siq` path (INV-A2) and no environment values are
 * written to the session log (INV-A1). Agent requests for `fs/*` and
 * `terminal/*` cannot reach the editor because those capabilities are not
 * declared in `initialize`.
 */
export class AgentManager {
  private readonly dataDir: string;
  private readonly bridge: AgentManagerBridge;
  private readonly cliMain: string;
  private readonly nodeCommand: string;
  private readonly cliArgs: readonly string[];
  private readonly events: AgentEventEmitter | undefined;
  private readonly permissionTimeoutMs: number;
  private readonly spawn: SpawnAgent;
  private readonly sessions = new Map<string, RunningSession>();
  private profiles = new Map<string, AgentProfile>();

  constructor(options: AgentManagerOptions) {
    this.dataDir = options.dataDir;
    this.bridge = options.bridge;
    this.cliMain = options.cliMain;
    this.nodeCommand = options.nodeCommand ?? process.execPath;
    this.cliArgs = options.cliArgs ?? [];
    this.events = options.events;
    this.permissionTimeoutMs = options.permissionTimeoutMs ?? DEFAULT_PERMISSION_TIMEOUT_MS;
    this.spawn = options.spawn ?? spawn;
    this.setProfiles(options.profiles ?? []);
  }

  /** Replaces the profile registry; sessions already running are unaffected. */
  setProfiles(profiles: readonly AgentProfile[]): void {
    const next = new Map<string, AgentProfile>();
    for (const profile of profiles) {
      if (next.has(profile.id)) {
        throw new Error(`Duplicate agent profile id: ${profile.id}`);
      }
      next.set(profile.id, profile);
    }
    this.profiles = next;
  }

  /** Profiles `agent.start` can resolve by id. */
  listProfiles(): AgentProfile[] {
    return [...this.profiles.values()];
  }

  /** Sessions that are still registered, including ones whose process exited. */
  list(): AgentSessionInfo[] {
    return [...this.sessions.values()].map((session) => ({
      sessionId: session.sessionId,
      profileId: session.profile.id,
      docId: session.docId,
      cwd: session.cwd,
      status: session.status,
    }));
  }

  async startByProfileId(profileId: string, docId: string): Promise<string> {
    const profile = this.profiles.get(profileId);
    if (profile === undefined) {
      throw new AgentError('agent.notFound', `Unknown agent profile: ${profileId}`);
    }
    return this.start(profile, docId);
  }

  /**
   * Spawns the profile in a fresh session folder and completes the ACP
   * handshake. The returned id is the manager's session id; it is also the
   * bridge token owner and the `agent:<id>` author.
   */
  async start(profile: AgentProfile, docId: string): Promise<string> {
    if (profile.id === '' || profile.command === '') {
      throw new AgentError('agent.startFailed', 'Agent profile requires an id and a command');
    }
    const endpoint = this.bridge.endpoint;
    if (endpoint === undefined) {
      throw new AgentError('agent.startFailed', 'Agent bridge is not started');
    }

    const sessionId = randomUUID();
    const sessionDir = join(this.dataDir, 'sessions', sessionId);
    await mkdir(sessionDir, { recursive: true });

    const log = createWriteStream(join(sessionDir, LOG_FILE), { flags: 'a' });
    let child: ChildProcess;
    try {
      child = this.spawn(profile.command, profile.args ?? [], {
        cwd: sessionDir,
        env: { ...process.env, ...(profile.env ?? {}) },
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      });
    } catch (error) {
      log.end();
      throw new AgentError('agent.startFailed', reasonOf(error));
    }

    const session: RunningSession = {
      sessionId,
      profile,
      docId,
      cwd: sessionDir,
      child,
      log,
      permissions: new Map(),
      status: 'running',
      turnGroup: undefined,
      turns: 0,
      permissionSeq: 0,
      logClosed: false,
      exitReason: null,
    };

    if (child.stderr !== null) {
      child.stderr.on('data', (chunk: Buffer) => {
        // Only the agent's own stderr; environment values are never logged.
        if (!session.logClosed) {
          session.log.write(chunk);
        }
      });
    }

    child.on('exit', (code, signal) => {
      this.handleExit(session, exitReasonOf(code, signal));
    });
    child.on('error', (error: Error) => {
      this.handleChildError(session, error);
    });

    const app = acp.client({ name: CLIENT_NAME });
    app.onNotification(acp.methods.client.session.update, ({ params }) => {
      this.emit('agent.update', {
        sessionId: session.sessionId,
        update: params.update,
      });
    });
    app.onRequest(acp.methods.client.session.requestPermission, ({ params }) =>
      this.askPermission(session, params),
    );

    let connection: acp.ClientConnection | undefined;
    try {
      if (child.stdin === null || child.stdout === null) {
        throw new Error('Agent process has no stdio pipes');
      }
      const stream = acp.ndJsonStream(
        Writable.toWeb(child.stdin) as WritableStream<Uint8Array>,
        Readable.toWeb(child.stdout) as ReadableStream<Uint8Array>,
      );
      connection = app.connect(stream);
      session.connection = connection;
      void connection.closed.then(() => {
        this.handleConnectionClosed(session);
      });

      await connection.agent.request(acp.methods.agent.initialize, {
        protocolVersion: 1,
        clientCapabilities: {},
        clientInfo: { name: CLIENT_NAME, version: CLIENT_VERSION },
      });

      const token = this.bridge.issueToken(sessionId, docId);
      const mcpServer: acp.McpServerStdio = {
        name: 'siqraft',
        command: this.nodeCommand,
        args: [...this.cliArgs, this.cliMain, 'mcp', '--live', endpoint, '--token', token],
        env: [],
      };
      const created = await connection.agent.request(acp.methods.agent.session.new, {
        cwd: sessionDir,
        mcpServers: [mcpServer],
      });
      session.acpSessionId = created.sessionId;
    } catch (error) {
      this.discard(session);
      if (error instanceof AgentError) {
        throw error;
      }
      throw new AgentError('agent.startFailed', session.exitReason ?? reasonOf(error));
    }

    this.sessions.set(sessionId, session);
    return sessionId;
  }

  /** Sends one prompt as a single closed bridge group. */
  async prompt(sessionId: string, prompt: readonly acp.ContentBlock[]): Promise<PromptOutcome> {
    const session = this.requireRunning(sessionId);
    if (session.turnGroup !== undefined) {
      throw new Error(`Agent session already has a turn in progress: ${sessionId}`);
    }

    const group = `turn-${session.turns + 1}-${randomBytes(4).toString('hex')}`;
    session.turnGroup = group;
    this.bridge.beginTurn(sessionId, group, promptLabel(prompt));
    try {
      const response = await session.connection.agent.request(acp.methods.agent.session.prompt, {
        sessionId: session.acpSessionId,
        prompt: prompt as acp.ContentBlock[],
      });
      return { stopReason: response.stopReason, group };
    } catch (error) {
      if (session.status !== 'running' || session.exitReason !== null) {
        throw new AgentError(
          'agent.exited',
          session.exitReason ?? `Agent session is not running: ${sessionId}`,
        );
      }
      throw error;
    } finally {
      this.finishTurn(session);
    }
  }

  /**
   * Cancels the current turn. Pending permission requests are answered as
   * cancelled, as ACP requires.
   */
  async cancel(sessionId: string): Promise<void> {
    const session = this.requireRunning(sessionId);
    this.finishPermissions(session, cancelledResponse());
    await session.connection.agent.notify(acp.methods.agent.session.cancel, {
      sessionId: session.acpSessionId,
    });
  }

  /** Answers an `agent.permission` event. Unknown requests are ignored. */
  answerPermission(
    sessionId: string,
    requestId: string,
    outcome: acp.RequestPermissionResponse['outcome'],
  ): void {
    const session = this.sessions.get(sessionId);
    if (session === undefined) {
      return;
    }
    const pending = session.permissions.get(requestId);
    if (pending === undefined) {
      return;
    }
    if (outcome.outcome === 'selected' && !pending.optionIds.has(outcome.optionId)) {
      throw new Error(`Permission option was not offered: ${outcome.optionId}`);
    }
    pending.settle({ outcome });
  }

  /** Stops the process if it is still alive. Safe to call more than once. */
  async stop(sessionId: string): Promise<void> {
    const session = this.sessions.get(sessionId);
    if (session === undefined) {
      return;
    }
    this.sessions.delete(sessionId);
    session.status = 'exited';
    this.finishPermissions(session, cancelledResponse());
    this.finishTurn(session);
    this.bridge.revokeSession(sessionId);
    session.connection?.close();
    this.kill(session);
    this.closeLog(session);
    await this.waitForExit(session);
  }

  async close(): Promise<void> {
    const ids = [...this.sessions.keys()];
    await Promise.all(ids.map((sessionId) => this.stop(sessionId)));
  }

  private askPermission(
    session: RunningSession,
    params: acp.RequestPermissionRequest,
  ): Promise<acp.RequestPermissionResponse> {
    const requestId = `perm-${(session.permissionSeq += 1)}`;
    return new Promise((resolve) => {
      const settle = (response: acp.RequestPermissionResponse): void => {
        if (!session.permissions.has(requestId)) {
          return;
        }
        session.permissions.delete(requestId);
        clearTimeout(timer);
        resolve(response);
      };
      session.permissions.set(requestId, {
        optionIds: new Set(params.options.map((option) => option.optionId)),
        settle,
      });
      const timer = setTimeout(() => {
        settle(denyResponse(params.options));
      }, this.permissionTimeoutMs);

      this.emit('agent.permission', {
        sessionId: session.sessionId,
        requestId,
        toolCall: params.toolCall,
        options: params.options.map((option) => ({
          optionId: option.optionId,
          name: option.name,
          kind: option.kind,
        })),
      });
    });
  }

  private finishPermissions(
    session: RunningSession,
    response: acp.RequestPermissionResponse,
  ): void {
    for (const pending of [...session.permissions.values()]) {
      pending.settle(response);
    }
  }

  private finishTurn(session: RunningSession): void {
    if (session.turnGroup === undefined) {
      return;
    }
    session.turnGroup = undefined;
    session.turns += 1;
    this.bridge.endTurn(session.sessionId);
  }

  private handleExit(session: RunningSession, reason: string): void {
    session.status = 'exited';
    session.exitReason ??= reason;
    this.finishPermissions(session, cancelledResponse());
    this.finishTurn(session);
    this.bridge.revokeSession(session.sessionId);
    this.closeLog(session);
  }

  private handleChildError(session: RunningSession, error: Error): void {
    // INV-A1: messages may name the command, but never its environment.
    session.exitReason ??= error.message;
    if (!session.logClosed) {
      session.log.write(`${error.message}\n`);
    }
    session.connection?.close(error);
  }

  private handleConnectionClosed(session: RunningSession): void {
    session.exitReason ??= 'Agent connection closed';
    this.finishPermissions(session, cancelledResponse());
  }

  private discard(session: RunningSession): void {
    session.status = 'exited';
    session.exitReason ??= 'Agent failed to start';
    this.finishPermissions(session, cancelledResponse());
    this.finishTurn(session);
    this.bridge.revokeSession(session.sessionId);
    session.connection?.close();
    this.kill(session);
    this.closeLog(session);
  }

  private kill(session: RunningSession): void {
    if (session.child.exitCode === null && session.child.signalCode === null) {
      session.child.kill();
    }
  }

  private closeLog(session: RunningSession): void {
    if (!session.logClosed) {
      session.logClosed = true;
      session.log.end();
    }
  }

  private async waitForExit(session: RunningSession): Promise<void> {
    if (session.child.exitCode !== null || session.child.signalCode !== null) {
      return;
    }
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        session.child.kill('SIGKILL');
        resolve();
      }, STOP_GRACE_MS);
      session.child.once('exit', () => {
        clearTimeout(timer);
        resolve();
      });
    });
  }

  private requireRunning(
    sessionId: string,
  ): RunningSession & { connection: acp.ClientConnection; acpSessionId: string } {
    const session = this.sessions.get(sessionId);
    if (session === undefined) {
      throw new AgentError('agent.exited', `Unknown agent session: ${sessionId}`);
    }
    if (session.status !== 'running' || session.connection === undefined) {
      throw new AgentError(
        'agent.exited',
        session.exitReason ?? `Agent session is not running: ${sessionId}`,
      );
    }
    if (session.acpSessionId === undefined) {
      throw new AgentError('agent.startFailed', `Agent session has not finished starting`);
    }
    return session as RunningSession & {
      connection: acp.ClientConnection;
      acpSessionId: string;
    };
  }

  private emit<E extends AgentEventName>(event: E, params: EventParams<E>): void {
    this.events?.(event, params);
  }
}
