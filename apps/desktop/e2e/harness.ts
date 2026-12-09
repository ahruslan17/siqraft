import {
  _electron as electron,
  expect,
  type ElectronApplication,
  type Page,
} from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import WebSocket, { type RawData } from 'ws';

import { E2E_ELECTRON_ARGS } from '../playwright.config.ts';

const REPO_ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const APP_EXECUTABLE = join(REPO_ROOT, 'dist/linux-unpacked/siqraft-desktop');
const ORACLE_DLL = join(REPO_ROOT, 'tools/oracle/bin/Release/net10.0/oracle.dll');
export const FAKE_AGENT = join(REPO_ROOT, 'packages/server/test-agent/fake-acp-agent.ts');

const USER_HOME = process.env['HOME'] ?? '.';
export const ARTIFACTS_DIR = join(USER_HOME, 'personal/siqraft/Artifacts/P03');
/** H06: packaged app + bundled OpenCode + fake OpenAI-compatible model. */
export const H06_ARTIFACTS_DIR = join(USER_HOME, 'personal/siqraft/Artifacts/H06');

/**
 * Fixture opened by the H06 spec. `fixtures/examples/example.siq` (K08) is not
 * available on every branch, and the scripted `siqraft_apply` targets `r1`, so
 * the spec opens the repository fixture with a known one-round shape.
 */
export const H06_FIXTURE = join(REPO_ROOT, 'fixtures/si/test.siq');

interface RpcReply {
  readonly jsonrpc?: string;
  readonly id?: number;
  readonly method?: string;
  readonly params?: unknown;
  readonly result?: unknown;
  readonly error?: { readonly message: string; readonly data?: { readonly code?: string } };
}

interface PendingCall {
  readonly resolve: (value: unknown) => void;
  readonly reject: (error: Error) => void;
}

/** Minimal JSON-RPC client for the server the packaged app starts. */
export class DesktopRpc {
  private readonly socket: WebSocket;
  private readonly pending = new Map<number, PendingCall>();
  private nextId = 1;

  private constructor(socket: WebSocket) {
    this.socket = socket;
    this.socket.on('message', (data) => {
      this.receive(data);
    });
  }

  static async connect(page: Page): Promise<DesktopRpc> {
    const url = new URL(page.url());
    const token = new URLSearchParams(url.hash.replace(/^#/, '')).get('token');
    if (token === null || token === '') {
      throw new Error(`The Electron window URL has no token: ${page.url()}`);
    }

    const socket = new WebSocket(`ws://127.0.0.1:${url.port}/ws`, {
      origin: `http://127.0.0.1:${url.port}`,
    });
    await new Promise<void>((resolve, reject) => {
      socket.once('open', resolve);
      socket.once('error', reject);
    });

    const rpc = new DesktopRpc(socket);
    await rpc.request('auth', { token });
    return rpc;
  }

  request<T = unknown>(method: string, params: unknown): Promise<T> {
    if (this.socket.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error('The WebSocket is not connected'));
    }
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, {
        resolve: (value) => resolve(value as T),
        reject,
      });
      this.socket.send(JSON.stringify({ jsonrpc: '2.0', id, method, params }));
    });
  }

  close(): void {
    this.socket.terminate();
  }

  private receive(data: RawData): void {
    const text = Array.isArray(data)
      ? Buffer.concat(data).toString('utf8')
      : Buffer.isBuffer(data)
        ? data.toString('utf8')
        : Buffer.from(data).toString('utf8');

    let message: RpcReply;
    try {
      message = JSON.parse(text) as RpcReply;
    } catch {
      return;
    }

    if (message.method !== undefined) {
      return;
    }
    if (typeof message.id !== 'number') {
      return;
    }
    const pending = this.pending.get(message.id);
    if (pending === undefined) {
      return;
    }
    this.pending.delete(message.id);
    if (message.error !== undefined) {
      pending.reject(
        new Error(`${message.error.message} (${message.error.data?.code ?? 'rpc.error'})`),
      );
      return;
    }
    pending.resolve(message.result);
  }
}

export interface LaunchOptions {
  /** Package opened from the command line instead of the New package flow. */
  readonly openPath?: string;
  /**
   * H06/INV-H2: give the app a throwaway HOME so a missing isolation cannot
   * touch the real `~/.config/opencode`.
   */
  readonly isolatedHome?: boolean;
  /**
   * X22: reuse an existing profile root, so a test can restart the app on the
   * same data dir. The caller owns (and removes) that directory.
   */
  readonly profileRoot?: string;
  /**
   * X22: drop DBus from the child environment, so Electron reports
   * `basic_text` and the app exercises the owner-only file fallback.
   */
  readonly withoutDbus?: boolean;
}

export interface LaunchedApp {
  readonly app: ElectronApplication;
  readonly page: Page;
  readonly rpc: DesktopRpc;
  readonly root: string;
  readonly savePath: string;
  /** Application data directory the server uses (`<XDG_DATA_HOME>/siqraft`). */
  readonly dataDir: string;
  /** HOME the app and the bundled agent see. */
  readonly homePath: string;
  close(): Promise<void>;
}

function stringEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [name, value] of Object.entries(process.env)) {
    if (value !== undefined) {
      env[name] = value;
    }
  }
  return env;
}

/**
 * Starts the packaged `linux-unpacked` build with a throwaway profile and the
 * pre-answered save dialog. The suite waits for the English UI so selectors do
 * not depend on the host locale.
 */
export async function launchP03App(options: LaunchOptions = {}): Promise<LaunchedApp> {
  expect(existsSync(APP_EXECUTABLE), `build linux-unpacked first: ${APP_EXECUTABLE}`).toBe(true);

  const reuseRoot = options.profileRoot;
  const root = reuseRoot ?? (await mkdtemp(join(tmpdir(), 'siqraft-p03-')));
  const savePath = join(root, 'package.siq');
  const dataDir = join(root, 'data', 'siqraft');
  const homePath = join(root, 'home');
  await mkdir(homePath, { recursive: true });

  const env = stringEnv();
  if (options.withoutDbus === true) {
    delete env['DBUS_SESSION_BUS_ADDRESS'];
    delete env['DBUS_SYSTEM_BUS_ADDRESS'];
  }

  const app = await electron.launch({
    executablePath: APP_EXECUTABLE,
    args: [
      ...E2E_ELECTRON_ARGS,
      `--user-data-dir=${join(root, 'user-data')}`,
      ...(options.openPath === undefined ? [] : [options.openPath]),
    ],
    cwd: REPO_ROOT,
    env: {
      ...env,
      ELECTRON_DISABLE_SECURITY_WARNINGS: '1',
      XDG_CONFIG_HOME: join(root, 'config'),
      XDG_DATA_HOME: join(root, 'data'),
      ...(options.isolatedHome === true ? { HOME: homePath } : {}),
      SIQRAFT_E2E_SAVE_PATH: savePath,
    },
    timeout: 120_000,
  });

  const page = await app.firstWindow({ timeout: 120_000 });
  await page.waitForLoadState('domcontentloaded');
  await page.evaluate(() => {
    window.localStorage.setItem('siqraft.lang', 'en');
    window.localStorage.setItem('siqraft.theme', 'light');
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  if (options.openPath === undefined) {
    await page.getByRole('button', { name: 'New package' }).waitFor({ timeout: 60_000 });
  } else {
    await page.getByTestId('tree-panel').waitFor({ timeout: 60_000 });
  }

  const rpc = await DesktopRpc.connect(page);
  const launched: LaunchedApp = {
    app,
    page,
    rpc,
    root,
    savePath,
    dataDir,
    homePath,
    close: async () => {
      try {
        await page.evaluate(() => {
          const api = (
            window as unknown as {
              siqraftDesktop?: { setDirty(value: boolean): void };
            }
          ).siqraftDesktop;
          api?.setDirty(false);
        });
      } catch {
        // The page may already be gone.
      }
      rpc.close();
      await app.close().catch(() => {});
      if (reuseRoot === undefined) {
        await rm(root, { recursive: true, force: true });
      }
    },
  };
  return launched;
}

export async function screenshot(
  page: Page,
  name: string,
  directory: string = ARTIFACTS_DIR,
): Promise<void> {
  await mkdir(directory, { recursive: true });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({
    path: join(directory, name),
    animations: 'disabled',
  });
}

export interface OracleCheck {
  readonly ran: boolean;
  readonly ok: boolean;
  readonly output: string;
}

/**
 * Runs the C# oracle on the saved package when `make oracle` has produced it.
 * The report is kept next to the screenshots.
 */
export async function runOracleCheck(file: string): Promise<OracleCheck> {
  const configured = process.env['SIQRAFT_ORACLE_DLL'];
  const dll =
    configured === undefined
      ? ORACLE_DLL
      : isAbsolute(configured)
        ? configured
        : join(REPO_ROOT, configured);

  if (!existsSync(dll)) {
    return { ran: false, ok: false, output: `oracle is not built: ${dll}` };
  }

  const bundledDotnet = join(homedir(), '.dotnet/dotnet');
  const dotnet = process.env['DOTNET'] ?? (existsSync(bundledDotnet) ? bundledDotnet : 'dotnet');
  const result = spawnSync(dotnet, [dll, 'check', file], { encoding: 'utf8' });
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`.trim();
  await mkdir(ARTIFACTS_DIR, { recursive: true });
  await writeFile(join(ARTIFACTS_DIR, 'oracle-check.json'), `${output}\n`, 'utf8');

  if (result.error !== undefined) {
    throw result.error;
  }
  if (result.status !== 0) {
    return { ran: true, ok: false, output };
  }
  const parsed = JSON.parse(output) as { ok?: boolean };
  return { ran: true, ok: parsed.ok === true, output };
}
