import { app, BrowserWindow, Menu, dialog, ipcMain, safeStorage, shell } from 'electron';
import type { OpenDialogOptions } from 'electron';
import { spawn } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { basename, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  createServer,
  defaultDataDir,
  type RunningServer,
  type SecretStore,
} from '@siqraft/server';

import { aboutInfo, openDataDir } from './about.js';
import { isSmokeRun, openPathFromArgv } from './args.js';
import {
  GRAPHICS_STATE_FILE,
  X11_PLATFORM_SWITCH,
  isGpuStartupFailure,
  readGraphicsState,
  relaunchExecPath,
  resolveHardwareAcceleration,
  shouldRestartOnX11Platform,
  writeGraphicsState,
} from './graphics.js';
import { activateAction, openFileAction, shouldQuitOnWindowAllClosed } from './lifecycle.js';
import { buildMenuTemplate, menuLabels, type DesktopMenuCommand } from './menu.js';
import { isAllowedNavigation, isExternalBrowserUrl } from './navigation.js';
import { opencodeBinaryPath, packagedCli, windowIconPath } from './packaging.js';
import { createSafeStorageSecretStore } from './secret-store.js';

/** `apps/web/dist` relative to the compiled `apps/desktop/dist/main.js`. */
const WEB_DIR = fileURLToPath(new URL('../../web/dist', import.meta.url));
const PRELOAD = fileURLToPath(new URL('./preload.cjs', import.meta.url));

/**
 * X13: the Linux window icon. Without it an AppImage without desktop
 * integration and an X11 window show the generic Electron icon.
 */
const WINDOW_ICON = windowIconPath({
  resourcesPath: process.resourcesPath,
  isPackaged: app.isPackaged,
});

const IPC = {
  dialogOpen: 'dialog:open',
  dialogSave: 'dialog:save',
  dirty: 'desktop:dirty',
  closeCancelled: 'desktop:close-cancelled',
  menuCommand: 'menu:command',
  openFile: 'desktop:open-file',
  aboutInfo: 'about:info',
  aboutOpenDataDir: 'about:open-data-dir',
} as const;

/**
 * E2E only: the Playwright suite cannot drive the native save dialog, so it
 * pre-answers it with this path. Regular launches never set the variable.
 */
const E2E_SAVE_PATH_ENV = 'SIQRAFT_E2E_SAVE_PATH';

/**
 * W03: a Windows GUI process has no console, so the `--smoke` verdict is also
 * written to the file named by this variable. The CI step polls that file.
 */
const SMOKE_OUT_ENV = 'SIQRAFT_SMOKE_OUT';

let window: BrowserWindow | null = null;
let server: RunningServer | null = null;
let dirty = false;
let closeConfirmed = false;
let saveBeforeClose = false;
let prompting = false;
let windowShown = false;
let quitRequested = false;
let quitShutdownStarted = false;
let creatingWindow = false;
let shutdownPromise: Promise<void> | null = null;
let closeFlush: Promise<boolean> | null = null;
const pendingOpenPaths: string[] = [];

const initialOpenPath = openPathFromArgv(process.argv, process.cwd());
const smokeRun = isSmokeRun(process.argv);

// SQ-X12: `disableHardwareAcceleration()` only takes effect before `ready`, so
// the persisted graphics decision has to be read at module load. `setName()`
// runs here too, so `getPath('userData')` matches the packaged app name.
app.setName('Siqraft');
const appVersion = app.getVersion();
const graphicsStatePath = join(app.getPath('userData'), GRAPHICS_STATE_FILE);
const hardwareAcceleration = resolveHardwareAcceleration({
  argv: process.argv,
  state: readGraphicsState(graphicsStatePath),
  version: appVersion,
});
if (hardwareAcceleration.persist !== null) {
  writeGraphicsState(graphicsStatePath, hardwareAcceleration.persist);
}
const hardwareAccelerationDisabled = hardwareAcceleration.mode === 'software';
if (hardwareAccelerationDisabled) {
  app.disableHardwareAcceleration();
}

const hasSingleInstanceLock = app.requestSingleInstanceLock();

if (!hasSingleInstanceLock) {
  app.quit();
} else if (
  shouldRestartOnX11Platform({
    platform: process.platform,
    ozonePlatform: app.commandLine.getSwitchValue('ozone-platform'),
    argv: process.argv,
    env: process.env,
  })
) {
  restartOnX11();
} else {
  // SQ-X12: when the Chromium GPU process dies during startup Chromium aborts
  // the app with "GPU process isn't usable". Restart once with software
  // rendering and remember the decision, so the owner's double-click works.
  app.on('child-process-gone', (_event, details) => {
    if (smokeRun || !isGpuStartupFailure({ details, windowShown, hardwareAccelerationDisabled })) {
      return;
    }
    console.error(
      `GPU process failed (${details.reason}); relaunching without hardware acceleration`,
    );
    writeGraphicsState(graphicsStatePath, {
      hardwareAccelerationDisabled: true,
      version: appVersion,
    });
    spawnRestart([]);
  });

  app.on('second-instance', (_event, argv, workingDirectory) => {
    const target = openPathFromArgv(argv, workingDirectory);
    const current = window;
    if (current === null) {
      if (target !== undefined) {
        pendingOpenPaths.push(target);
      }
      return;
    }
    if (current.isMinimized()) {
      current.restore();
    }
    current.focus();
    if (target !== undefined) {
      openFileInWindow(target);
    }
  });

  // macOS: Finder/Dock deliver `.siq` files through this event instead of
  // argv. It can fire before `ready` and before the window exists, so
  // `openFileInWindow` queues the path until the renderer is ready.
  app.on('open-file', (event, path) => {
    event.preventDefault();
    openFileInWindow(path);
  });

  app.on('window-all-closed', () => {
    // macOS keeps the process (and its server) alive after the last window
    // closes; Cmd+Q reaches this path with `quitRequested` set.
    if (!shouldQuitOnWindowAllClosed({ platform: process.platform, quitRequested })) {
      return;
    }
    void closeServer().finally(() => {
      app.quit();
    });
  });

  app.on('before-quit', (event) => {
    quitRequested = true;
    if (window !== null) {
      // X21 safety net: the close handler already awaits this flush; quitting
      // by another route still starts writing the last operations right away.
      void server?.flush().catch((error: unknown) => {
        console.error('Could not flush pending document writes:', error);
      });
      return;
    }
    if (quitShutdownStarted) {
      // The server is closed; let this quit proceed.
      return;
    }
    // `window-all-closed` does not fire for a quit without windows (macOS can
    // stay alive after the last window), so await the server flush/close here
    // before the process exits.
    event.preventDefault();
    quitShutdownStarted = true;
    void closeServer().finally(() => {
      app.quit();
    });
  });

  app.on('activate', () => {
    if (activateAction({ hasWindow: window !== null, hasServer: server !== null }) === 'create') {
      showWindow();
    }
  });

  void app
    .whenReady()
    .then(start)
    .catch((error: unknown) => {
      fatal(error);
    });
}

/**
 * SQ-X12: starts a detached copy of the app with `extraArgs` on top of the
 * current command line and lets this process exit. `app.relaunch()` cannot
 * launch an AppImage file (verified: the child never appears), so the new
 * process is spawned directly. The single-instance lock is released first,
 * otherwise the new process would quit as a second instance.
 */
function spawnRestart(extraArgs: readonly string[]): void {
  const execPath = relaunchExecPath(process.env, process.execPath);
  app.releaseSingleInstanceLock();
  try {
    const child = spawn(execPath, [...process.argv.slice(1), ...extraArgs], {
      detached: true,
      stdio: 'ignore',
    });
    child.unref();
  } catch (error) {
    console.error('Could not restart the app:', error);
  }
  app.exit(0);
}

/**
 * SQ-X12: restarts the process on the X11 (XWayland) platform. Chromium picks
 * the Ozone platform before this script runs, so the choice can only be changed
 * by starting again with an explicit switch.
 */
function restartOnX11(): void {
  console.error(
    `Wayland platform detected; restarting on X11 via ` +
      `${relaunchExecPath(process.env, process.execPath)} (SIQRAFT_WAYLAND=1 keeps Wayland)`,
  );
  spawnRestart([X11_PLATFORM_SWITCH]);
}

async function start(): Promise<void> {
  registerIpc();
  Menu.setApplicationMenu(
    Menu.buildFromTemplate(buildMenuTemplate(app.getLocale(), sendMenuCommand, process.platform)),
  );
  const dataDir = defaultDataDir();
  // `start()` runs from `app.whenReady()`: `safeStorage` reports its Linux
  // backend (`basic_text`, keyring, …) only after the app is ready.
  const secrets = createSafeStorageSecretStore({
    dir: join(dataDir, 'secrets'),
    safeStorage,
  });
  server = await startServer(initialOpenPath, dataDir, secrets);
  window = await createWindow(server.url);
  if (smokeRun) {
    await finishSmoke(server.url);
  }
}

async function startServer(
  openPath: string | undefined,
  dataDir: string,
  secrets: SecretStore,
): Promise<RunningServer> {
  // In a package the CLI lives in `resources/bin/siqraft` and runs Electron as
  // Node; in a checkout `createServer` uses `packages/cli/dist/main.js`.
  const cli = app.isPackaged ? packagedCli(process.resourcesPath, process.platform) : undefined;
  const opencodeBinary = opencodeBinaryPath({
    resourcesPath: process.resourcesPath,
    platform: process.platform,
    arch: process.arch,
    isPackaged: app.isPackaged,
  });
  const options = {
    dataDir,
    secrets,
    port: 0,
    webDir: WEB_DIR,
    opencodeBinaryPath: opencodeBinary,
    ...(cli === undefined ? {} : cli),
    ...(openPath === undefined ? {} : { openPath }),
  };
  try {
    return await createServer(options);
  } catch (error) {
    if (openPath === undefined || smokeRun) {
      // A smoke run must never wait on a modal dialog: `fatal()` turns this
      // into `SMOKE FAIL …` and exits.
      throw error;
    }
    dialog.showErrorBox('Siqraft', `Could not open ${openPath}\n\n${messageOf(error)}`);
    return createServer({
      dataDir,
      secrets,
      port: 0,
      webDir: WEB_DIR,
      opencodeBinaryPath: opencodeBinary,
      ...(cli === undefined ? {} : cli),
    });
  }
}

const SMOKE_TIMEOUT_MS = 60_000;
/** How long a `SMOKE` line may block the exit before we stop waiting (W03). */
const SMOKE_FLUSH_TIMEOUT_MS = 5_000;

/**
 * P04: the distribution smoke run keeps the app alive only long enough to prove
 * that the packaged server answered and the packaged UI rendered, then exits 0.
 */
async function finishSmoke(url: string): Promise<void> {
  const current = window;
  if (current === null) {
    throw new Error('smoke: the window was not created');
  }
  const deadline = Date.now() + SMOKE_TIMEOUT_MS;
  for (;;) {
    let ready = false;
    try {
      ready =
        (await current.webContents.executeJavaScript(
          'Boolean(document.querySelector(\'[data-testid="editor-pane"]\') && document.querySelector(\'[data-kind="question"]\'))',
        )) === true;
    } catch {
      ready = false;
    }
    if (ready) {
      break;
    }
    if (Date.now() >= deadline) {
      throw new Error(`smoke: the UI did not load within ${SMOKE_TIMEOUT_MS / 1000} s`);
    }
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 250));
  }
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`smoke: the server answered HTTP ${response.status}`);
  }
  const verdict = `SMOKE OK ${url}`;
  writeSmokeVerdict(verdict);
  await writeSmokeLine(process.stdout, verdict);
  await closeServer();
  app.exit(0);
}

/**
 * Writes the `SMOKE` verdict to `SIQRAFT_SMOKE_OUT` when it is set (W03). On
 * Windows the packaged app is a GUI process without a console, so the CI step
 * reads this file instead of stdout.
 */
function writeSmokeVerdict(verdict: string): void {
  const target = process.env[SMOKE_OUT_ENV];
  if (target === undefined || target === '') {
    return;
  }
  try {
    writeFileSync(target, `${verdict}\n`);
  } catch (error) {
    console.error(`smoke: cannot write ${target}:`, error);
  }
}

/**
 * Prints one smoke line and resolves even when the stream never reports a
 * finished write, which happens to a GUI process without a console (W03).
 * The verdict file, written before this call, stays authoritative.
 */
function writeSmokeLine(stream: NodeJS.WriteStream, line: string): Promise<void> {
  return new Promise((resolveWrite) => {
    const timer = setTimeout(resolveWrite, SMOKE_FLUSH_TIMEOUT_MS);
    stream.write(`${line}\n`, () => {
      clearTimeout(timer);
      resolveWrite();
    });
  });
}

async function createWindow(target: string): Promise<BrowserWindow> {
  const created = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    show: false,
    title: 'Siqraft',
    backgroundColor: '#14161a',
    ...(existsSync(WINDOW_ICON) ? { icon: WINDOW_ICON } : {}),
    webPreferences: {
      preload: PRELOAD,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webviewTag: false,
    },
  });

  const origin = new URL(target).origin;

  created.once('ready-to-show', () => {
    windowShown = true;
    created.show();
  });

  created.on('closed', () => {
    if (window === created) {
      window = null;
    }
    dirty = false;
  });

  created.on('close', (event) => {
    if (closeConfirmed) {
      return;
    }
    // X21: quitting or closing writes the pending autosave through the server
    // before the window goes away. Only then does the unsaved prompt appear.
    event.preventDefault();
    void flushAndClose(created);
  });

  created.webContents.on('will-navigate', (event, url) => {
    if (isAllowedNavigation(url, origin)) {
      return;
    }
    event.preventDefault();
    openExternal(url);
  });

  created.webContents.on('will-redirect', (event, url) => {
    if (isAllowedNavigation(url, origin)) {
      return;
    }
    event.preventDefault();
    openExternal(url);
  });

  created.webContents.setWindowOpenHandler(({ url }) => {
    openExternal(url);
    return { action: 'deny' };
  });

  created.webContents.on('did-finish-load', () => {
    flushPendingPaths();
  });

  await created.loadURL(target);
  return created;
}

function registerIpc(): void {
  ipcMain.handle(IPC.dialogOpen, async (event): Promise<string | null> => {
    const parent = BrowserWindow.fromWebContents(event.sender);
    const options: OpenDialogOptions = {
      title: menuLabels(app.getLocale()).dialogOpenTitle,
      properties: ['openFile'],
      filters: [
        { name: 'SIGame package', extensions: ['siq'] },
        { name: 'All files', extensions: ['*'] },
      ],
    };
    const result =
      parent === null
        ? await dialog.showOpenDialog(options)
        : await dialog.showOpenDialog(parent, options);
    if (result.canceled) {
      return null;
    }
    return result.filePaths[0] ?? null;
  });

  ipcMain.handle(IPC.dialogSave, async (event, defaultName: unknown): Promise<string | null> => {
    const e2ePath = process.env[E2E_SAVE_PATH_ENV];
    if (e2ePath !== undefined && e2ePath !== '') {
      return e2ePath;
    }
    const parent = BrowserWindow.fromWebContents(event.sender);
    const options = {
      title: menuLabels(app.getLocale()).dialogSaveTitle,
      defaultPath: defaultSavePath(defaultName),
      filters: [{ name: 'SIGame package', extensions: ['siq'] }],
    };
    const result =
      parent === null
        ? await dialog.showSaveDialog(options)
        : await dialog.showSaveDialog(parent, options);
    if (result.canceled) {
      return null;
    }
    return result.filePath ?? null;
  });

  ipcMain.on(IPC.dirty, (event, value: unknown) => {
    if (window === null || event.sender !== window.webContents) {
      return;
    }
    dirty = value === true;
    if (!dirty && saveBeforeClose) {
      saveBeforeClose = false;
      closeConfirmed = true;
      window.close();
    }
  });

  ipcMain.on(IPC.closeCancelled, (event) => {
    if (window === null || event.sender !== window.webContents) {
      return;
    }
    saveBeforeClose = false;
    quitRequested = false;
  });

  ipcMain.handle(IPC.aboutInfo, () => aboutInfo());
  ipcMain.handle(IPC.aboutOpenDataDir, () => openDataDir());
}

function defaultSavePath(defaultName: unknown): string {
  const name =
    typeof defaultName === 'string' && defaultName.trim() !== '' ? defaultName.trim() : '';
  const fileName = name === '' ? 'package.siq' : name;
  if (isAbsolute(fileName)) {
    return fileName;
  }
  return join(app.getPath('documents'), basename(fileName));
}

/**
 * X21: flushes the server-side autosave before the window closes, then keeps
 * the usual unsaved-changes prompt for documents autosave cannot write (no
 * path or the setting is off).
 */
async function flushAndClose(target: BrowserWindow): Promise<void> {
  if (closeFlush === null) {
    closeFlush = (async (): Promise<boolean> => {
      const running = server;
      if (running === null) {
        return dirty;
      }
      try {
        const result = await running.flush();
        return result.dirty;
      } catch (error) {
        console.error('Could not flush pending document writes:', messageOf(error));
        return true;
      }
    })().finally(() => {
      closeFlush = null;
    });
  }
  const stillDirty = await closeFlush;
  if (!stillDirty) {
    closeConfirmed = true;
    target.close();
    return;
  }
  await promptUnsaved(target);
}

async function promptUnsaved(target: BrowserWindow): Promise<void> {
  if (prompting) {
    return;
  }
  prompting = true;
  try {
    const labels = menuLabels(app.getLocale());
    const result = await dialog.showMessageBox(target, {
      type: 'warning',
      noLink: true,
      buttons: [labels.unsavedSave, labels.unsavedDiscard, labels.unsavedCancel],
      defaultId: 0,
      cancelId: 2,
      message: labels.unsavedMessage,
      detail: labels.unsavedDetail,
    });
    if (result.response === 0) {
      saveBeforeClose = true;
      target.webContents.send(IPC.menuCommand, 'file.save');
      return;
    }
    if (result.response === 1) {
      closeConfirmed = true;
      target.close();
      return;
    }
    // Cancel aborts the close; on macOS it also aborts a Cmd+Q, so a later
    // window close must not quit the app.
    quitRequested = false;
  } finally {
    prompting = false;
  }
}

function sendMenuCommand(command: DesktopMenuCommand): void {
  window?.webContents.send(IPC.menuCommand, command);
}

function openFileInWindow(path: string): void {
  const current = window;
  const action = openFileAction({
    ready: app.isReady(),
    hasWindow: current !== null,
    loadingMainFrame: current?.webContents.isLoadingMainFrame() ?? false,
    hasServer: server !== null,
  });
  if (action === 'createWindow') {
    // Queue before creating: the new window flushes the pending paths once its
    // main frame finished loading.
    pendingOpenPaths.push(path);
    showWindow();
    return;
  }
  if (action === 'queue' || current === null) {
    pendingOpenPaths.push(path);
    return;
  }
  current.webContents.send(IPC.openFile, path);
}

/**
 * Recreates the window after the last one was closed (macOS `activate`, or a
 * Finder file open while the app is alive without windows). One creation at a
 * time so a burst of `open-file` events does not spawn several windows.
 */
function showWindow(): void {
  const running = server;
  if (running === null || window !== null || creatingWindow) {
    return;
  }
  creatingWindow = true;
  void createWindow(running.url)
    .then((created) => {
      window = created;
    })
    .finally(() => {
      creatingWindow = false;
    });
}

function flushPendingPaths(): void {
  const current = window;
  if (current === null) {
    return;
  }
  for (const path of pendingOpenPaths.splice(0)) {
    current.webContents.send(IPC.openFile, path);
  }
}

function openExternal(target: string): void {
  if (!isExternalBrowserUrl(target)) {
    return;
  }
  void shell.openExternal(target).catch((error: unknown) => {
    console.error('Could not open the external link:', error);
  });
}

function closeServer(): Promise<void> {
  if (shutdownPromise !== null) {
    return shutdownPromise;
  }
  const running = server;
  server = null;
  shutdownPromise =
    running === null
      ? Promise.resolve()
      : running.close().catch((error: unknown) => {
          console.error('Could not stop the local server:', error);
        });
  return shutdownPromise;
}

function fatal(error: unknown): void {
  console.error(error);
  if (smokeRun) {
    const verdict = `SMOKE FAIL ${messageOf(error)}`;
    writeSmokeVerdict(verdict);
    void writeSmokeLine(process.stderr, verdict)
      .then(() => closeServer())
      .finally(() => {
        app.exit(1);
      });
    return;
  }
  dialog.showErrorBox('Siqraft', messageOf(error));
  void closeServer().finally(() => {
    app.quit();
  });
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
