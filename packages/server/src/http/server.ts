import { randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer as createHttpServer, type Server } from 'node:http';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';

import { coreQueries, type TreeNode } from '@siqraft/core';
import { METHODS, type EventName, type EventParams, type MethodName } from '@siqraft/protocol';
import { WebSocket, WebSocketServer, type RawData } from 'ws';

import {
  DocumentService,
  coreCodec,
  nodeFsAdapter,
  type FsAdapter,
  type PackageCodec,
} from '../documents/index.js';
import { AgentBridge } from '../agent-bridge/index.js';
import { AgentManager, agentMethods, type AgentLaunchSettings } from '../agents/index.js';
import {
  CreditOptOutStore,
  MemorySecretStore,
  SettingsService,
  SettingsStore,
  settingsMethods,
  type SecretStore,
} from '../settings/index.js';
import { RPC_ERROR_CODES, createHandlers, dispatch, toRpcError } from './backend.js';
import { serveStatic } from './static.js';

/** WS close codes from S03. */
export const CLOSE_CODES = {
  authRequired: 4401,
  forbiddenOrigin: 4403,
} as const;

const AUTH_TIMEOUT_MS = 10_000;
const DEFAULT_STATIC_DIR = fileURLToPath(new URL('../../../../apps/web/dist', import.meta.url));
const DEFAULT_CLI_MAIN = fileURLToPath(new URL('../../../cli/dist/main.js', import.meta.url));

export interface ServerOptions {
  /**
   * Directory for recovery journals (`<dataDir>/recovery`). Defaults to the
   * per-user application data directory.
   */
  readonly dataDir?: string;
  /** Web build directory. Defaults to `apps/web/dist` in this repository. */
  readonly webDir?: string;
  /** `0` (default) picks a free port. */
  readonly port?: number;
  /** Overrides the generated 32-byte session token (tests only). */
  readonly token?: string;
  /** Absolute path opened before the server is returned. */
  readonly openPath?: string;
  /**
   * Path to the CLI entry started as `siqraft mcp --live`. Defaults to
   * `packages/cli/dist/main.js`; P02/W02 supply the packaged
   * `resources/bin/siqraft[.cmd]` wrapper together with its launcher.
   */
  readonly cliMain?: string;
  /** Launcher for the live MCP server; defaults to the current Node executable. */
  readonly nodeCommand?: string;
  /** Arguments before `cliMain`, e.g. `['/c']` for the Windows `.cmd` shim. */
  readonly cliArgs?: readonly string[];
  /**
   * Secret storage. Desktop injects an Electron `safeStorage` implementation;
   * `siqraft serve` passes an in-memory store seeded from the environment.
   * Without it the server keeps keys in memory for the process lifetime.
   */
  readonly secrets?: SecretStore;
  /** Test seam: a prebuilt settings service over the same data directory. */
  readonly settings?: SettingsService;
  /** Settings reader for the agent; defaults to the file store and secret store. */
  readonly agentSettings?: () => Promise<AgentLaunchSettings>;
  /** Pinned OpenCode binary; Desktop passes `opencodeBinaryPath()` (H01/H03). */
  readonly opencodeBinaryPath?: string;
  /** Expected sha256; defaults to `opencode.lock.json` or the pinned table. */
  readonly opencodeBinarySha256?: string;
  readonly opencodeLockPath?: string;
  /** Test seam: skip binary digest verification. */
  readonly verifyOpencodeBinary?: boolean;
  /** Test seam: arguments after the binary; production uses `['acp']`. */
  readonly agentCommandArgs?: readonly string[];
  /** Test seams. */
  readonly fs?: FsAdapter;
  readonly codec?: PackageCodec;
}

export interface RunningServer {
  /** Browser URL including `#token=...`. */
  readonly url: string;
  readonly port: number;
  readonly token: string;
  /**
   * X21: writes pending autosaves and journals without stopping the server.
   * `dirty` is true when some document still has unsaved changes, so the
   * desktop can keep its close prompt.
   */
  flush(): Promise<{ readonly dirty: boolean }>;
  close(): Promise<void>;
}

/** Per-user application data directory. */
export function defaultDataDir(
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
): string {
  if (platform === 'win32') {
    const localAppData = env['LOCALAPPDATA'];
    return localAppData === undefined || localAppData === ''
      ? join(homedir(), 'AppData', 'Local', 'Siqraft')
      : join(localAppData, 'Siqraft');
  }
  if (env['XDG_DATA_HOME'] !== undefined && env['XDG_DATA_HOME'] !== '') {
    return join(env['XDG_DATA_HOME'], 'siqraft');
  }
  if (platform === 'darwin') {
    return join(homedir(), 'Library', 'Application Support', 'siqraft');
  }
  return join(homedir(), '.local', 'share', 'siqraft');
}

/** Reads what the agent needs; keys are read only to build the child env (INV-A1). */
async function agentSettings(
  store: SettingsStore,
  secrets: SecretStore,
): Promise<AgentLaunchSettings> {
  const settings = await store.load();
  const [opencodeApiKey, providerApiKey] = await Promise.all([
    secrets.get('opencodeApiKey').catch(() => undefined),
    secrets.get('providerApiKey').catch(() => undefined),
  ]);
  return {
    ...(settings.agent?.selectedModel === undefined
      ? {}
      : { selectedModel: settings.agent.selectedModel }),
    ...(settings.custom === undefined
      ? {}
      : {
          custom: {
            baseURL: settings.custom.baseURL,
            models: [...settings.custom.models],
            ...(settings.custom.selectedModel === undefined
              ? {}
              : { selectedModel: settings.custom.selectedModel }),
            imageModels: [...settings.custom.imageModels],
          },
        }),
    websearch: { enabled: settings.websearch.enabled },
    ...(opencodeApiKey === undefined ? {} : { opencodeApiKey }),
    ...(providerApiKey === undefined ? {} : { providerApiKey }),
  };
}

type ClientMessage = Record<string, unknown>;

/**
 * Starts the HTTP + WebSocket server on 127.0.0.1. Static files are served
 * without a token; every WS connection must authenticate first and pass the
 * `Origin` check (INV-S4).
 */
export async function createServer(opts: ServerOptions): Promise<RunningServer> {
  const token = opts.token ?? randomBytes(32).toString('base64url');
  const codec = opts.codec ?? coreCodec;
  const dataDir = opts.dataDir ?? defaultDataDir();
  const secrets = opts.secrets ?? new MemorySecretStore();
  const settingsStore = new SettingsStore({ dataDir });
  // X21/R-CREDIT-4: editor behaviour is a server-side setting; the document
  // service reads these holders on every operation instead of re-reading the
  // settings file.
  const initialSettings =
    opts.settings === undefined ? await settingsStore.load() : await opts.settings.get();
  const autosave = { enabled: initialSettings.editor.autosave };
  const credit = { enabled: initialSettings.editor.credit };
  const creditOptOut = new CreditOptOutStore({ dataDir });
  const service = new DocumentService({
    fs: opts.fs ?? nodeFsAdapter,
    dataDir,
    codec,
    autosave: { enabled: () => autosave.enabled },
    credit: { enabled: () => credit.enabled, optOut: creditOptOut },
  });
  // X20b: journals with no operations are leftovers of a successful save or of
  // a document opened but never edited; drop them before the UI can list them.
  await service.pruneEmptyRecoveries();
  const settings =
    opts.settings ??
    new SettingsService({
      dataDir,
      secrets,
      store: settingsStore,
      onAutosaveChanged: (enabled) => {
        autosave.enabled = enabled;
      },
      onCreditChanged: (enabled) => {
        credit.enabled = enabled;
      },
      // Screenshot and e2e harnesses point the OpenCode catalogues at a local
      // fake; production leaves both variables unset.
      ...(process.env['SIQRAFT_OPENCODE_MODELS_URL'] === undefined &&
      process.env['SIQRAFT_OPENCODE_GO_MODELS_URL'] === undefined
        ? {}
        : {
            http: {
              opencodeEndpoints: {
                console:
                  process.env['SIQRAFT_OPENCODE_MODELS_URL'] ??
                  'https://opencode.ai/inference/v1/models',
                go:
                  process.env['SIQRAFT_OPENCODE_GO_MODELS_URL'] ??
                  'https://opencode.ai/inference/go/v1/models',
              },
            },
          }),
    });

  const bridge = new AgentBridge({ dataDir, documents: service });
  await bridge.start();
  // X36/X38: package path and name of an open document. The session registry
  // and `agent.sessions` read the path from here, so both agree on the key.
  const documentInfo = (docId: string) => {
    const handle = service.get(docId);
    return handle === undefined
      ? undefined
      : { path: handle.path ?? null, name: handle.doc.pkg.name };
  };
  const manager = new AgentManager({
    dataDir,
    bridge,
    cliMain: opts.cliMain ?? DEFAULT_CLI_MAIN,
    ...(opts.nodeCommand === undefined ? {} : { nodeCommand: opts.nodeCommand }),
    ...(opts.cliArgs === undefined ? {} : { cliArgs: opts.cliArgs }),
    ...(opts.opencodeBinaryPath === undefined ? {} : { binaryPath: opts.opencodeBinaryPath }),
    ...(opts.opencodeBinarySha256 === undefined ? {} : { binarySha256: opts.opencodeBinarySha256 }),
    ...(opts.opencodeLockPath === undefined ? {} : { lockPath: opts.opencodeLockPath }),
    ...(opts.verifyOpencodeBinary === undefined ? {} : { verifyBinary: opts.verifyOpencodeBinary }),
    ...(opts.agentCommandArgs === undefined ? {} : { commandArgs: opts.agentCommandArgs }),
    settings: opts.agentSettings ?? (() => agentSettings(settingsStore, secrets)),
    onModelSelected: (model) => settings.setSelectedModel(model),
    packageTree: (docId) => {
      const handle = service.get(docId);
      return handle === undefined
        ? null
        : (coreQueries.run(handle.doc.pkg, {
            query: 'tree',
            params: { depth: 3 },
          }) as TreeNode);
    },
    documentInfo,
    events: (event, params) => broadcast(event, params),
  });
  const handlers = {
    ...createHandlers({ service }),
    ...agentMethods(manager, { documentInfo }),
    ...settingsMethods(settings),
  };
  const webDir = resolve(opts.webDir ?? DEFAULT_STATIC_DIR);

  let expectedOrigin = '';
  const server = createHttpServer((req, res) => {
    void serveStatic(req, res, { root: webDir }).catch(() => {
      if (res.headersSent) {
        res.destroy();
      } else {
        res.writeHead(500);
        res.end();
      }
    });
  });

  const wss = new WebSocketServer({ noServer: true });
  const authenticated = new Set<WebSocket>();

  server.on('upgrade', (req, socket, head) => {
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });

  wss.on('connection', (ws, req) => {
    if (req.headers.origin !== expectedOrigin) {
      ws.close(CLOSE_CODES.forbiddenOrigin, 'Forbidden origin');
      return;
    }

    let authed = false;
    const authTimer = setTimeout(() => {
      ws.close(CLOSE_CODES.authRequired, 'Authentication required');
    }, AUTH_TIMEOUT_MS);
    authTimer.unref();

    ws.on('message', (data) => {
      void handleMessage(ws, data).catch(() => {
        ws.close(1011, 'Internal error');
      });
    });

    ws.on('close', () => {
      clearTimeout(authTimer);
      authenticated.delete(ws);
    });

    async function handleMessage(socket: WebSocket, data: RawData): Promise<void> {
      const message = parseJson(data);
      if (message === undefined) {
        if (!authed) {
          socket.close(CLOSE_CODES.authRequired, 'Authentication required');
          return;
        }
        sendError(socket, null, -32700, 'Parse error', { code: 'request.parse' });
        return;
      }

      if (!authed) {
        const result = authenticate(message, token);
        if (result === undefined) {
          socket.close(CLOSE_CODES.authRequired, 'Authentication required');
          return;
        }
        authed = true;
        clearTimeout(authTimer);
        authenticated.add(socket);
        send(socket, { jsonrpc: '2.0', id: result.id, result: { ok: true } });
        return;
      }

      if (!isClientMessage(message)) {
        sendError(socket, null, -32600, 'Invalid request', { code: 'request.invalid' });
        return;
      }

      const hasId = Object.hasOwn(message, 'id');
      const id = hasId ? message.id : null;
      const method = message.method;
      if (typeof method !== 'string' || !Object.hasOwn(METHODS, method)) {
        if (hasId) {
          sendError(socket, id, -32601, `Unknown method: ${String(method)}`, {
            code: RPC_ERROR_CODES.methodNotFound,
          });
        }
        return;
      }

      try {
        const result = await dispatch(handlers, method as MethodName, message.params ?? {});
        if (hasId) {
          send(socket, { jsonrpc: '2.0', id, result });
        }
      } catch (error) {
        if (hasId) {
          const rpc = toRpcError(error);
          sendError(socket, id, rpc.code, rpc.message, rpc.data);
        }
      }
    }
  });

  service.on('changed', (event) => {
    broadcast('doc.changed', {
      docId: event.docId,
      seq: event.seq,
      changed: event.changed,
      author: event.author,
    });
  });
  service.on('saved', (event) => {
    broadcast('doc.saved', {
      docId: event.docId,
      path: event.path,
      auto: event.auto,
      at: event.at.toISOString(),
    });
  });
  service.on('autosave', (event) => {
    broadcast('doc.autosave', {
      docId: event.docId,
      status: event.status,
      ...(event.at === undefined ? {} : { at: event.at.toISOString() }),
      ...(event.errors === true ? { errors: true } : {}),
      ...(event.message === undefined ? {} : { message: event.message }),
    });
  });

  await new Promise<void>((resolveListen, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(opts.port ?? 0, '127.0.0.1', () => {
      server.off('error', rejectListen);
      const bound = server.address();
      if (bound !== null && typeof bound !== 'string') {
        expectedOrigin = `http://127.0.0.1:${bound.port}`;
      }
      resolveListen();
    });
  }).catch(async (error: unknown) => {
    await manager.close();
    await bridge.close();
    throw error;
  });

  const address = server.address();
  if (address === null || typeof address === 'string') {
    await closeHttp(server);
    throw new Error('Server did not bind a TCP port');
  }
  const port = address.port;

  let closed = false;

  if (opts.openPath !== undefined) {
    try {
      await service.open(opts.openPath);
    } catch (error) {
      await shutdown();
      throw error;
    }
  }

  async function shutdown(): Promise<void> {
    if (closed) {
      return;
    }
    closed = true;
    await manager.close();
    await bridge.close();
    // X21: the last agent operations and pending autosaves reach the disk
    // before the process exits (`siqraft serve` SIGTERM, desktop quit).
    await flushPending();
    for (const socket of wss.clients) {
      socket.terminate();
    }
    authenticated.clear();
    await new Promise<void>((resolveClose) => {
      wss.close(() => resolveClose());
    });
    await closeHttp(server);
  }

  async function flushPending(): Promise<{ readonly dirty: boolean }> {
    try {
      return await service.flush();
    } catch (error) {
      // A failed final write must not hang the exit; the journal remains for
      // the next run and the desktop keeps its prompt.
      console.error('Could not flush pending document writes:', messageOf(error));
      return { dirty: true };
    }
  }

  function send(socket: WebSocket, message: unknown): void {
    if (socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(message));
    }
  }

  function sendError(
    socket: WebSocket,
    id: unknown,
    code: number,
    message: string,
    data?: unknown,
  ): void {
    send(socket, {
      jsonrpc: '2.0',
      id: typeof id === 'string' || typeof id === 'number' ? id : null,
      error: { code, message, ...(data === undefined ? {} : { data }) },
    });
  }

  function broadcast<E extends EventName>(event: E, params: EventParams<E>): void {
    for (const socket of authenticated) {
      send(socket, { jsonrpc: '2.0', method: event, params });
    }
  }

  return {
    url: `http://127.0.0.1:${port}/#token=${token}`,
    port,
    token,
    flush: flushPending,
    close: shutdown,
  };
}

function parseJson(data: RawData): unknown {
  let text: string;
  if (typeof data === 'string') {
    text = data;
  } else if (Array.isArray(data)) {
    text = Buffer.concat(data).toString('utf8');
  } else if (Buffer.isBuffer(data)) {
    text = data.toString('utf8');
  } else {
    text = Buffer.from(data).toString('utf8');
  }

  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

function isClientMessage(value: unknown): value is ClientMessage {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return record['jsonrpc'] === '2.0';
}

interface AuthResult {
  readonly id: string | number;
}

/**
 * Auth is the first WS message and must be a canonical JSON-RPC request:
 * `{jsonrpc:"2.0", id, method:"auth", params:{token}}`. The `id` is echoed.
 */
function authenticate(message: unknown, token: string): AuthResult | undefined {
  if (typeof message !== 'object' || message === null || Array.isArray(message)) {
    return undefined;
  }

  const record = message as Record<string, unknown>;
  const id = record['id'];
  if (
    record['jsonrpc'] !== '2.0' ||
    record['method'] !== 'auth' ||
    (typeof id !== 'string' && typeof id !== 'number')
  ) {
    return undefined;
  }

  const params = record['params'];
  if (typeof params !== 'object' || params === null) {
    return undefined;
  }

  const candidate = (params as Record<string, unknown>)['token'];
  if (typeof candidate !== 'string' || !tokensEqual(candidate, token)) {
    return undefined;
  }

  return { id };
}

function tokensEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

function closeHttp(server: Server): Promise<void> {
  return new Promise((resolveClose, rejectClose) => {
    server.close((error) => {
      if (error === undefined) {
        resolveClose();
      } else {
        rejectClose(error);
      }
    });
  });
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
