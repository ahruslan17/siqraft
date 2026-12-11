/**
 * macOS-specific window and file-open behaviour, extracted from `main.ts` so
 * it can be unit-tested without Electron.
 *
 * macOS differs from Linux and Windows in three ways the app has to respect:
 * Finder delivers `.siq` files through the `open-file` event (not argv) before
 * `ready` or before a window exists, the process stays alive when the last
 * window closes, and clicking the Dock icon must create a window again.
 */

/** What to do with a `.siq` path that arrived from an OS event. */
export type OpenFileAction = 'open' | 'queue' | 'createWindow';

export interface OpenFileState {
  /** `app.isReady()`; nothing can be delivered before the app is ready. */
  readonly ready: boolean;
  /** A `BrowserWindow` exists and can receive the path. */
  readonly hasWindow: boolean;
  /** The window's main frame is still loading, so the renderer is not ready. */
  readonly loadingMainFrame: boolean;
  /**
   * The server is running, so `createWindow` can point a new window at it.
   * On macOS it stays alive after the last window was closed.
   */
  readonly hasServer: boolean;
}

/**
 * A path is queued until the app is ready and a window can take it. When the
 * app is alive without windows (macOS after closing the last one), a Finder
 * open must recreate the window instead of parking the path forever.
 */
export function openFileAction(state: OpenFileState): OpenFileAction {
  if (!state.ready) {
    return 'queue';
  }
  if (state.hasWindow) {
    return state.loadingMainFrame ? 'queue' : 'open';
  }
  return state.hasServer ? 'createWindow' : 'queue';
}

export interface WindowAllClosedState {
  readonly platform: NodeJS.Platform;
  /** Cmd+Q (or another `app.quit()` caller) started the shutdown. */
  readonly quitRequested: boolean;
}

/**
 * Linux and Windows quit when the last window closes. macOS keeps the process
 * and its server alive by convention; Cmd+Q still quits, because `before-quit`
 * has already marked the quit as requested.
 */
export function shouldQuitOnWindowAllClosed(state: WindowAllClosedState): boolean {
  return state.quitRequested || state.platform !== 'darwin';
}

/** What to do when the OS activates the app (Dock click, taskbar click). */
export type ActivateAction = 'create' | 'none';

export interface ActivateState {
  readonly hasWindow: boolean;
  /** The server is running, so a new window can be pointed at its URL. */
  readonly hasServer: boolean;
}

/** `activate` recreates the window after the last one was closed. */
export function activateAction(state: ActivateState): ActivateAction {
  return !state.hasWindow && state.hasServer ? 'create' : 'none';
}
