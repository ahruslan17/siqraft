import type { ChildProcess, SpawnOptions } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import type { WriteStream } from 'node:fs';
import { join } from 'node:path';
import { Readable, Writable } from 'node:stream';

import * as acp from '@agentclientprotocol/sdk';
import type { NodeRef, TreeNode } from '@siqraft/core';
import type { AgentAttachment, EventParams } from '@siqraft/protocol';
import type { BridgeConfirmRequest } from '@siqraft/mcp';
import spawn from 'cross-spawn';

import {
  ATTACHMENT_PLACEHOLDER,
  attachmentBlocks,
  attachmentHint,
  attachmentLabel,
  nextAttachmentSeq,
  saveAttachments,
  type SavedAttachment,
} from './attachments.js';
import { AgentError } from './errors.js';
import { resolveOpencodeBinary, type OpencodeBinary } from './binary.js';
import { writeOpencodeConfig } from './config.js';
import { buildAgentEnvironment } from './environment.js';
import { modelSelection, type ModelSelection } from './models.js';
import { SessionIndex, type SessionIndexRecord } from './session-index.js';
import type {
  AgentEventEmitter,
  AgentEventName,
  AgentLaunchSettings,
  AgentSessionInfo,
  AgentSessionStatus,
  AgentSettingsReader,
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
  /** Registers the save confirmation dialog the bridge calls (INV-A6, K06). */
  setConfirm?(
    handler: (sessionId: string, request: BridgeConfirmRequest) => Promise<boolean>,
  ): void;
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

/** Nodes the user points the agent at; A08 sends them with `agent.prompt`. */
export interface PromptContext {
  readonly selected?: NodeRef;
  readonly mentions?: readonly NodeRef[];
}

/** Read-only package tree used to describe the prompt context. */
export type PackageTreeProvider = (docId: string) => TreeNode | null;

/** X36: package file a session belongs to; `null` path means not saved yet. */
export interface DocumentInfo {
  readonly path: string | null;
  readonly name: string;
}

/** X36: looks up the package of an open document for the session registry. */
export type DocumentInfoProvider = (docId: string) => DocumentInfo | undefined;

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
  /** Pinned OpenCode binary; defaults to `SIQRAFT_OPENCODE_BIN` or the dev path. */
  readonly binaryPath?: string;
  /** Expected sha256 (H01 lock); defaults to `opencode.lock.json`. */
  readonly binarySha256?: string;
  /** Test seam: skip the digest check when the test runs the host Node binary. */
  readonly verifyBinary?: boolean;
  /** Lock file to read; defaults to `apps/desktop/opencode.lock.json`. */
  readonly lockPath?: string;
  /** Arguments after the binary; production uses `['acp']`. */
  readonly commandArgs?: readonly string[];
  /** Test seam: extra child variables; production has none. */
  readonly extraEnv?: Readonly<Record<string, string>>;
  /** Settings read at every start; defaults to web-search on, no custom provider. */
  readonly settings?: AgentSettingsReader;
  /** X22: called after a successful model switch so settings can remember it. */
  readonly onModelSelected?: (model: string) => void | Promise<void>;
  /** Supplies the package tree for the prompt context block (A08). */
  readonly packageTree?: PackageTreeProvider;
  /** X36: package path and name written to the session registry. */
  readonly documentInfo?: DocumentInfoProvider;
  readonly events?: AgentEventEmitter;
  readonly permissionTimeoutMs?: number;
  /** Test seam: defaults to `cross-spawn`. */
  readonly spawn?: SpawnAgent;
}

interface PendingPermission {
  readonly optionIds: ReadonlySet<string>;
  readonly settle: (response: acp.RequestPermissionResponse) => void;
}

/** X37: a spawned agent process with the ACP client already connected to it. */
interface OpenedSession {
  readonly session: RunningSession;
  readonly connection: acp.ClientConnection;
}

interface RunningSession {
  readonly sessionId: string;
  readonly docId: string;
  readonly cwd: string;
  readonly child: ChildProcess;
  readonly log: WriteStream;
  readonly permissions: Map<string, PendingPermission>;
  connection?: acp.ClientConnection;
  acpSessionId?: string;
  status: AgentSessionStatus;
  /** True when the agent allows `resource` blocks in prompts (ACP capability). */
  supportsEmbeddedContext: boolean;
  /** True when the agent accepts `image` prompt blocks (ACP capability, X23). */
  supportsImage: boolean;
  /** True when the agent can replay a stored session through `session/load` (X37). */
  supportsLoadSession: boolean;
  /** Last attachment number used in this session; files of past turns survive. */
  attachmentSeq: number;
  /** X36: registry entry timestamps and the title of the first prompt. */
  createdAt: string;
  title: string;
  turnGroup: string | undefined;
  turns: number;
  permissionSeq: number;
  logClosed: boolean;
  /** Why the process or ACP connection ended; used for `agent.exited` messages. */
  exitReason: string | null;
  /** Model selector state from `session/new` and `session/set_config_option`. */
  models: ModelSelection;
}

function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** X22: true when the running agent still offers `model`. */
function hasModel(selection: ModelSelection, model: string): boolean {
  return selection.groups.some((group) => group.models.some((entry) => entry.id === model));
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
function promptLabel(
  prompt: readonly acp.ContentBlock[],
  attachments: readonly AgentAttachment[],
): string | undefined {
  const text = prompt
    .flatMap((block) => (block.type === 'text' ? [block.text] : []))
    .join('\n')
    .trim();
  if (text !== '') {
    return text.slice(0, 120);
  }
  return attachmentLabel(attachments)?.slice(0, 120);
}

/** X36: first 80 characters of the first prompt text; the session title. */
function promptTitle(prompt: readonly acp.ContentBlock[]): string {
  const text = prompt
    .flatMap((block) => (block.type === 'text' ? [block.text] : []))
    .join('\n')
    .trim();
  return text.slice(0, 80);
}

interface TreeEntry {
  readonly node: TreeNode;
  readonly parent: TreeEntry | null;
}

interface TreeIndex {
  readonly byId: ReadonlyMap<string, TreeEntry>;
  readonly byPath: ReadonlyMap<string, TreeEntry>;
}

function indexTree(root: TreeNode): TreeIndex {
  const byId = new Map<string, TreeEntry>();
  const byPath = new Map<string, TreeEntry>();

  const walk = (node: TreeNode, parent: TreeEntry | null): void => {
    const entry: TreeEntry = { node, parent };
    byId.set(node.id, entry);
    byPath.set(node.path, entry);
    for (const child of node.children) {
      walk(child, entry);
    }
  };

  walk(root, null);
  return { byId, byPath };
}

function treeEntry(index: TreeIndex, ref: NodeRef): TreeEntry | undefined {
  return 'id' in ref ? index.byId.get(ref.id) : index.byPath.get(ref.path);
}

/** Last path segment number: `r1.t2.q3` + `q` → `3`. */
function pathNumber(path: string, prefix: string): string {
  const segment = path.slice(path.lastIndexOf('.') + 1);
  return segment.startsWith(prefix) ? segment.slice(1) : segment;
}

/** Breadcrumb words; a question contributes no text content. */
function nodeWord(node: TreeNode, path: string): string {
  switch (node.kind) {
    case 'package':
      return `пакет «${node.title}»`;
    case 'round':
      return `раунд ${pathNumber(path, 'r')} «${node.title}»`;
    case 'theme':
      return `тема ${pathNumber(path, 't')} «${node.title}»`;
    case 'question':
      return `вопрос ${pathNumber(path, 'q')}`;
  }
}

function breadcrumb(entry: TreeEntry): string {
  const parts: string[] = [];
  let current: TreeEntry | null = entry;
  while (current !== null) {
    parts.unshift(nodeWord(current.node, current.node.path));
    current = current.parent;
  }
  return parts.join(' / ');
}

function nodeDescription(entry: TreeEntry): string {
  const path = entry.node.path === '' ? 'pkg' : entry.node.path;
  const price =
    entry.node.kind === 'question' && entry.node.price !== undefined
      ? `, цена ${String(entry.node.price)}`
      : '';
  return `${breadcrumb(entry)} — путь ${path}, id ${entry.node.id}${price}`;
}

function nodeRefLine(label: string, entry: TreeEntry): string {
  return `${label}: ${nodeDescription(entry)}`;
}

function treeSummary(root: TreeNode): string[] {
  const lines = [`Пакет «${root.title}»: раундов ${String(root.children.length)}.`];
  for (const round of root.children) {
    const questions = round.children.reduce((sum, theme) => sum + theme.children.length, 0);
    lines.push(
      `- ${nodeWord(round, round.path)} (${round.path}): тем ${String(round.children.length)}, вопросов ${String(questions)}.`,
    );
    for (const theme of round.children) {
      lines.push(
        `  - ${nodeWord(theme, theme.path)} (${theme.path}): вопросов ${String(theme.children.length)}.`,
      );
    }
  }
  return lines;
}

/** Text of the `resource` block: paths, ids and a tree without question text. */
export function promptContextText(root: TreeNode, context: PromptContext): string {
  const index = indexTree(root);
  const lines = ['Контекст siqraft'];

  if (context.selected !== undefined) {
    const selected = treeEntry(index, context.selected);
    lines.push(
      selected === undefined
        ? 'Выбранный узел: не найден в текущем пакете.'
        : nodeRefLine('Выбранный узел', selected),
    );
  }

  const mentions = context.mentions ?? [];
  if (mentions.length > 0) {
    lines.push('Упомянутые узлы:');
    for (const mention of mentions) {
      const entry = treeEntry(index, mention);
      lines.push(`- ${entry === undefined ? 'узел не найден' : nodeDescription(entry)}`);
    }
  }

  lines.push('Дерево пакета:', ...treeSummary(root));
  return lines.join('\n');
}

/** Caps the resource text at 2 KB, as A08 requires. */
function limitBytes(text: string, maxBytes = 2048): string {
  if (Buffer.byteLength(text, 'utf8') <= maxBytes) {
    return text;
  }
  let end = text.length;
  while (end > 0 && Buffer.byteLength(text.slice(0, end), 'utf8') > maxBytes - 1) {
    end -= 1;
  }
  return `${text.slice(0, end)}…`;
}

function promptContextBlock(
  tree: TreeNode | null,
  context: PromptContext,
  embeddedContext: boolean,
): acp.ContentBlock | null {
  if (tree === null) {
    return null;
  }
  const text = limitBytes(promptContextText(tree, context));
  return embeddedContext
    ? {
        type: 'resource',
        resource: {
          uri: 'siqraft://context',
          mimeType: 'text/markdown',
          text,
        },
      }
    : { type: 'text', text };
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
  private readonly binaryPath: string | undefined;
  private readonly binarySha256: string | undefined;
  private readonly verifyBinary: boolean;
  private readonly lockPath: string | undefined;
  private readonly commandArgs: readonly string[];
  private readonly extraEnv: Readonly<Record<string, string>>;
  private readonly settings: AgentSettingsReader;
  private readonly onModelSelected: ((model: string) => void | Promise<void>) | undefined;
  private readonly packageTree: PackageTreeProvider | undefined;
  private readonly documentInfo: DocumentInfoProvider | undefined;
  private readonly events: AgentEventEmitter | undefined;
  private readonly permissionTimeoutMs: number;
  private readonly spawn: SpawnAgent;
  private readonly live = new Map<string, RunningSession>();
  private readonly index: SessionIndex;
  private binary: OpencodeBinary | undefined;

  constructor(options: AgentManagerOptions) {
    this.dataDir = options.dataDir;
    this.bridge = options.bridge;
    this.cliMain = options.cliMain;
    this.nodeCommand = options.nodeCommand ?? process.execPath;
    this.cliArgs = options.cliArgs ?? [];
    this.binaryPath = options.binaryPath;
    this.binarySha256 = options.binarySha256;
    this.verifyBinary = options.verifyBinary ?? true;
    this.lockPath = options.lockPath;
    this.commandArgs = options.commandArgs ?? ['acp'];
    this.extraEnv = options.extraEnv ?? {};
    this.settings = options.settings ?? (() => Promise.resolve({ websearch: { enabled: true } }));
    this.onModelSelected = options.onModelSelected;
    this.packageTree = options.packageTree;
    this.documentInfo = options.documentInfo;
    this.events = options.events;
    this.permissionTimeoutMs = options.permissionTimeoutMs ?? DEFAULT_PERMISSION_TIMEOUT_MS;
    this.spawn = options.spawn ?? spawn;
    this.index = new SessionIndex({ dataDir: options.dataDir });
    this.bridge.setConfirm?.((sessionId, request) => this.confirmSave(sessionId, request));
  }

  /** Sessions that are still registered, including ones whose process exited. */
  list(): AgentSessionInfo[] {
    return [...this.live.values()].map((session) => ({
      sessionId: session.sessionId,
      docId: session.docId,
      cwd: session.cwd,
      status: session.status,
    }));
  }

  /**
   * X37: past sessions of one package file, newest first. A package without a
   * saved file has no records yet, so its list is empty.
   */
  async sessions(path: string | null): Promise<SessionIndexRecord[]> {
    return path === null ? [] : this.index.listByPath(path);
  }

  /**
   * Verifies the pinned binary once per process and returns it. A digest
   * mismatch is `agent.binaryTampered` (INV-H3).
   */
  private async ensureBinary(): Promise<OpencodeBinary> {
    if (this.binary === undefined) {
      this.binary = await resolveOpencodeBinary({
        ...(this.binaryPath === undefined ? {} : { binaryPath: this.binaryPath }),
        ...(this.binarySha256 === undefined ? {} : { binarySha256: this.binarySha256 }),
        ...(this.lockPath === undefined ? {} : { lockPath: this.lockPath }),
        verify: this.verifyBinary,
      });
    }
    return this.binary;
  }

  /**
   * Spawns the pinned agent in a fresh session folder and completes the ACP
   * handshake. The generated config and environment are recreated each start.
   */
  async start(docId: string): Promise<string> {
    const endpoint = this.requireEndpoint();

    const binary = await this.ensureBinary();
    const settings = await this.settings();
    await writeOpencodeConfig(this.dataDir, settings);

    const sessionId = randomUUID();
    const sessionDir = join(this.dataDir, 'sessions', sessionId);

    let opened: OpenedSession | undefined;
    try {
      opened = await this.openSession({ sessionId, docId, cwd: sessionDir, binary, settings });
      const { session, connection } = opened;
      await this.initializeSession(session, connection);

      const token = this.bridge.issueToken(sessionId, docId);
      const created = await connection.agent.request(acp.methods.agent.session.new, {
        cwd: sessionDir,
        mcpServers: [this.mcpServer(endpoint, token)],
      });
      session.acpSessionId = created.sessionId;
      session.models = modelSelection(created.configOptions);
      await this.applyStoredModel(session, settings.selectedModel);
      this.emitModels(session);
      // X36: the record lands before `start` returns; the file outlives `stop`.
      // The registry is auxiliary, so a failed write does not fail the start.
      await this.writeSessionRecord(session).catch(() => undefined);
      this.live.set(sessionId, session);
      return sessionId;
    } catch (error) {
      if (opened !== undefined) {
        this.discard(opened.session);
      }
      if (error instanceof AgentError) {
        throw error;
      }
      throw new AgentError('agent.startFailed', opened?.session.exitReason ?? reasonOf(error));
    }
  }

  /**
   * X37: brings a recorded session back to life in its own folder. The process
   * is spawned in `<dataDir>/sessions/<sessionId>`, `session/load` replays the
   * stored history through the same `agent.update` channel as a live turn, and
   * the session accepts a `prompt` afterwards. A session that is still running
   * is returned as is; an agent without `loadSession` is refused.
   */
  async load(sessionId: string, docId: string): Promise<string> {
    const live = this.live.get(sessionId);
    if (live !== undefined) {
      if (live.status === 'running' && live.connection !== undefined) {
        return sessionId;
      }
      this.live.delete(sessionId);
      this.discard(live);
    }

    const endpoint = this.requireEndpoint();
    const record = await this.findSessionRecord(sessionId, docId);
    if (record === undefined) {
      throw new AgentError('agent.notFound', `Unknown agent session: ${sessionId}`);
    }

    const binary = await this.ensureBinary();
    const settings = await this.settings();
    await writeOpencodeConfig(this.dataDir, settings);
    const sessionDir = join(this.dataDir, 'sessions', sessionId);

    let opened: OpenedSession | undefined;
    try {
      opened = await this.openSession({ sessionId, docId, cwd: sessionDir, binary, settings });
      const { session, connection } = opened;
      // X37: continue the attachment numbering of earlier turns, so a new file
      // never overwrites one the history still points at.
      session.attachmentSeq = await nextAttachmentSeq(sessionDir);
      await this.initializeSession(session, connection);
      if (!session.supportsLoadSession) {
        throw new AgentError(
          'agent.loadUnsupported',
          `Agent does not support session/load: ${sessionId}`,
        );
      }

      const token = this.bridge.issueToken(sessionId, docId);
      // Replay updates arrive before this response and reach the UI through
      // the `agent.update` handler wired in `openSession`.
      const loaded = await connection.agent.request(acp.methods.agent.session.load, {
        sessionId: record.acpSessionId,
        cwd: sessionDir,
        mcpServers: [this.mcpServer(endpoint, token)],
      });
      session.acpSessionId = record.acpSessionId;
      session.models = modelSelection(loaded.configOptions);
      session.title = record.title;
      session.createdAt = record.createdAt;
      this.emitModels(session);
      this.live.set(sessionId, session);
      return sessionId;
    } catch (error) {
      if (opened !== undefined) {
        this.discard(opened.session);
      }
      if (error instanceof AgentError) {
        throw error;
      }
      throw new AgentError('agent.startFailed', opened?.session.exitReason ?? reasonOf(error));
    }
  }

  /** The live bridge endpoint; without it no MCP server can be announced. */
  private requireEndpoint(): string {
    const endpoint = this.bridge.endpoint;
    if (endpoint === undefined) {
      throw new AgentError('agent.startFailed', 'Agent bridge is not started');
    }
    return endpoint;
  }

  /** The `siqraft mcp --live` server of one session; the token is its only secret. */
  private mcpServer(endpoint: string, token: string): acp.McpServerStdio {
    return {
      name: 'siqraft',
      command: this.nodeCommand,
      args: [...this.cliArgs, this.cliMain, 'mcp', '--live', endpoint, '--token', token],
      env: [],
    };
  }

  /**
   * Spawns the pinned agent in `cwd` and connects the ACP client to it. The
   * stream handlers are wired before the handshake, so both a live turn and a
   * replay reach `agent.update` the same way.
   */
  private async openSession(options: {
    readonly sessionId: string;
    readonly docId: string;
    readonly cwd: string;
    readonly binary: OpencodeBinary;
    readonly settings: AgentLaunchSettings;
  }): Promise<OpenedSession> {
    const { sessionId, docId, cwd, binary, settings } = options;
    await mkdir(cwd, { recursive: true });

    const log = createWriteStream(join(cwd, LOG_FILE), { flags: 'a' });
    let child: ChildProcess;
    try {
      child = this.spawn(binary.path, [...this.commandArgs], {
        cwd,
        env: {
          ...buildAgentEnvironment({
            dataDir: this.dataDir,
            keys: {
              ...(settings.opencodeApiKey === undefined
                ? {}
                : { opencodeApiKey: settings.opencodeApiKey }),
              ...(settings.providerApiKey === undefined
                ? {}
                : { providerApiKey: settings.providerApiKey }),
            },
          }),
          ...this.extraEnv,
        },
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      });
    } catch (error) {
      log.end();
      throw new AgentError('agent.startFailed', reasonOf(error));
    }

    const session: RunningSession = {
      sessionId,
      docId,
      cwd,
      child,
      log,
      permissions: new Map(),
      status: 'running',
      supportsEmbeddedContext: false,
      supportsImage: false,
      supportsLoadSession: false,
      attachmentSeq: 0,
      createdAt: new Date().toISOString(),
      title: '',
      turnGroup: undefined,
      turns: 0,
      permissionSeq: 0,
      logClosed: false,
      exitReason: null,
      models: { groups: [] },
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

    try {
      if (child.stdin === null || child.stdout === null) {
        throw new Error('Agent process has no stdio pipes');
      }
      const stream = acp.ndJsonStream(
        Writable.toWeb(child.stdin) as WritableStream<Uint8Array>,
        Readable.toWeb(child.stdout) as ReadableStream<Uint8Array>,
      );
      const connection = app.connect(stream);
      session.connection = connection;
      void connection.closed.then(() => {
        this.handleConnectionClosed(session);
      });
      return { session, connection };
    } catch (error) {
      this.discard(session);
      if (error instanceof AgentError) {
        throw error;
      }
      throw new AgentError('agent.startFailed', session.exitReason ?? reasonOf(error));
    }
  }

  /** ACP handshake; remembers the capabilities the manager branches on. */
  private async initializeSession(
    session: RunningSession,
    connection: acp.ClientConnection,
  ): Promise<void> {
    const initialized = await connection.agent.request(acp.methods.agent.initialize, {
      protocolVersion: 1,
      clientCapabilities: {},
      clientInfo: { name: CLIENT_NAME, version: CLIENT_VERSION },
    });
    session.supportsEmbeddedContext =
      initialized.agentCapabilities?.promptCapabilities?.embeddedContext === true;
    session.supportsImage = initialized.agentCapabilities?.promptCapabilities?.image === true;
    session.supportsLoadSession = initialized.agentCapabilities?.loadSession === true;
  }

  /**
   * X37: the registry record of a session of this document. Records are listed
   * by package path, so a document without a saved file has no sessions.
   */
  private async findSessionRecord(
    sessionId: string,
    docId: string,
  ): Promise<SessionIndexRecord | undefined> {
    const path = this.documentInfo?.(docId)?.path ?? null;
    if (path === null) {
      return undefined;
    }
    const records = await this.index.listByPath(path);
    return records.find((record) => record.sessionId === sessionId);
  }

  /**
   * Sends one prompt as a single closed bridge group. X23: images are saved to
   * the session folder and reach the agent as `image` blocks plus a text hint;
   * an image-only turn gets the placeholder text so the label and the model
   * still see a message.
   */
  async prompt(
    sessionId: string,
    prompt: readonly acp.ContentBlock[],
    context?: PromptContext,
    attachments: readonly AgentAttachment[] = [],
  ): Promise<PromptOutcome> {
    const session = this.requireRunning(sessionId);
    if (session.turnGroup !== undefined) {
      throw new Error(`Agent session already has a turn in progress: ${sessionId}`);
    }
    if (attachments.length > 0 && !session.supportsImage) {
      throw new AgentError(
        'agent.imageUnsupported',
        `Agent session does not accept images: ${sessionId}`,
      );
    }

    // Reserve the turn before the first await: two concurrent prompts must not
    // write attachment files with the same numbers.
    const group = `turn-${session.turns + 1}-${randomBytes(4).toString('hex')}`;
    session.turnGroup = group;

    let saved: SavedAttachment[] = [];
    try {
      saved =
        attachments.length === 0
          ? []
          : await saveAttachments(session.cwd, attachments, session.attachmentSeq + 1);
    } catch (error) {
      session.turnGroup = undefined;
      throw error;
    }
    session.attachmentSeq += saved.length;

    const hasText = prompt.some((block) => block.type === 'text' && block.text.trim() !== '');
    const userPrompt: acp.ContentBlock[] = [...prompt];
    if (saved.length > 0) {
      if (!hasText) {
        userPrompt.unshift({ type: 'text', text: ATTACHMENT_PLACEHOLDER });
      }
      userPrompt.push(...attachmentBlocks(saved));
      userPrompt.push({ type: 'text', text: attachmentHint(saved) });
    }

    const contextBlock =
      context === undefined || this.packageTree === undefined
        ? null
        : promptContextBlock(
            this.packageTree(session.docId),
            context,
            session.supportsEmbeddedContext,
          );
    const requestPrompt =
      contextBlock === null
        ? [...userPrompt]
        : contextBlock.type === 'resource'
          ? [...userPrompt, contextBlock]
          : [contextBlock, ...userPrompt];

    this.bridge.beginTurn(sessionId, group, promptLabel(prompt, attachments));
    await this.recordPrompt(session, prompt);
    try {
      const response = await session.connection.agent.request(acp.methods.agent.session.prompt, {
        sessionId: session.acpSessionId,
        prompt: requestPrompt,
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
   * Switches the session model through ACP `session/set_config_option`
   * (H03 §4). The answer carries the new selector state. X22 remembers the
   * choice so the next `session/new` can start with it.
   */
  async setModel(sessionId: string, model: string): Promise<void> {
    const session = this.requireRunning(sessionId);
    const response = await session.connection.agent.request(
      acp.methods.agent.session.setConfigOption,
      { sessionId: session.acpSessionId, configId: 'model', value: model },
    );
    session.models = modelSelection(response.configOptions);
    if (this.onModelSelected !== undefined) {
      try {
        await this.onModelSelected(model);
      } catch {
        // The switch itself succeeded; a failed settings write must not undo it.
      }
    }
    this.emitModels(session);
  }

  /**
   * X22: applies the remembered chat-header model to a fresh session. A model
   * the agent no longer offers is ignored, so startup never fails because of a
   * stale setting.
   */
  private async applyStoredModel(
    session: RunningSession,
    model: string | undefined,
  ): Promise<void> {
    if (
      model === undefined ||
      model === session.models.selected ||
      !hasModel(session.models, model) ||
      session.connection === undefined ||
      session.acpSessionId === undefined
    ) {
      return;
    }
    try {
      const response = await session.connection.agent.request(
        acp.methods.agent.session.setConfigOption,
        { sessionId: session.acpSessionId, configId: 'model', value: model },
      );
      session.models = modelSelection(response.configOptions);
    } catch {
      // The default model from `session/new` stays in place.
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
    const session = this.live.get(sessionId);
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
    const session = this.live.get(sessionId);
    if (session === undefined) {
      return;
    }
    this.live.delete(sessionId);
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
    const ids = [...this.live.keys()];
    await Promise.all(ids.map((sessionId) => this.stop(sessionId)));
  }

  /**
   * Turns the bridge `save` callback into the same permission dialog the UI
   * already answers (`agent.permission`); no answer is a refusal (INV-A6).
   */
  private confirmSave(sessionId: string, request: BridgeConfirmRequest): Promise<boolean> {
    const session = this.live.get(sessionId);
    if (session === undefined || session.status !== 'running') {
      return Promise.resolve(false);
    }

    const requestId = `perm-${(session.permissionSeq += 1)}`;
    const allowId = 'save-allow';
    const denyId = 'save-deny';
    return new Promise((resolve) => {
      const settle = (response: acp.RequestPermissionResponse): void => {
        if (!session.permissions.has(requestId)) {
          return;
        }
        session.permissions.delete(requestId);
        clearTimeout(timer);
        resolve(response.outcome.outcome === 'selected' && response.outcome.optionId === allowId);
      };
      session.permissions.set(requestId, {
        optionIds: new Set([allowId, denyId]),
        settle,
      });
      const timer = setTimeout(() => {
        settle({ outcome: { outcome: 'selected', optionId: denyId } });
      }, this.permissionTimeoutMs);

      this.emit('agent.permission', {
        sessionId,
        requestId,
        toolCall: {
          toolCallId: requestId,
          title: `Save ${request.path ?? 'the document'}?`,
          kind: 'edit',
          content: request.issues,
        },
        options: [
          { optionId: allowId, name: 'Save', kind: 'allow_once' },
          { optionId: denyId, name: 'Do not save', kind: 'reject_once' },
        ],
      });
    });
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

  /**
   * X36: every prompt refreshes the package path, its name and `updatedAt`;
   * the title is taken once from the first prompt text. A failed write must
   * not fail the turn: the registry is auxiliary.
   */
  private async recordPrompt(
    session: RunningSession,
    prompt: readonly acp.ContentBlock[],
  ): Promise<void> {
    if (session.title === '') {
      session.title = promptTitle(prompt);
    }
    await this.writeSessionRecord(session).catch(() => undefined);
  }

  /** X36: atomic registry write; the file is never deleted on stop or exit. */
  private async writeSessionRecord(session: RunningSession): Promise<void> {
    const info = this.documentInfo?.(session.docId);
    await this.index.write({
      sessionId: session.sessionId,
      acpSessionId: session.acpSessionId ?? '',
      path: info?.path ?? null,
      name: info?.name ?? '',
      title: session.title,
      createdAt: session.createdAt,
      updatedAt: new Date().toISOString(),
    });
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
    const session = this.live.get(sessionId);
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

  private emitModels(session: RunningSession): void {
    this.emit('agent.models', {
      sessionId: session.sessionId,
      groups: session.models.groups.map((group) => ({
        id: group.id,
        name: group.name,
        models: group.models.map((model) => ({ id: model.id, name: model.name })),
      })),
      ...(session.models.selected === undefined ? {} : { selected: session.models.selected }),
    });
  }

  private emit<E extends AgentEventName>(event: E, params: EventParams<E>): void {
    this.events?.(event, params);
  }
}
