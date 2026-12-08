/**
 * Bridge to the Electron preload script. In the browser (`siqraft serve` and
 * the standalone Web build) `window.siqraftDesktop` is absent and every helper
 * here is a no-op (D07 keeps the path field for that case).
 */
export type DesktopMenuCommand =
  'file.new' | 'file.open' | 'file.save' | 'file.saveAs' | 'edit.undo' | 'edit.redo' | 'help.about';

/** Human-readable platform label supplied by the Electron preload (INV-R1). */
export type DesktopPlatform = 'Linux' | 'Windows' | 'macOS';

/** Paths and build identifiers supplied by the Electron main process. */
export interface DesktopAboutInfo {
  readonly version: string;
  readonly commit: string;
  readonly dataDir: string;
  readonly logsDir: string;
  readonly sessionsDir: string;
}

export interface SiqraftDesktopApi {
  /** Platform label from `process.platform`, e.g. `Linux` (INV-R1). */
  readonly platform: DesktopPlatform;
  /** Native open dialog; resolves to an absolute path or `null` on cancel. */
  readonly openDialog: () => Promise<string | null>;
  /** Native save dialog; resolves to an absolute path or `null` on cancel. */
  readonly saveDialog: (defaultName: string) => Promise<string | null>;
  /** Tells the main process whether closing the window needs a confirmation. */
  readonly setDirty: (dirty: boolean) => void;
  /** Clears a pending "save then close" request after a cancelled or failed save. */
  readonly cancelPendingClose: () => void;
  readonly aboutInfo: () => Promise<DesktopAboutInfo>;
  readonly openDataDir: () => Promise<void>;
  readonly onMenuCommand: (listener: (command: DesktopMenuCommand) => void) => () => void;
  readonly onOpenFile: (listener: (path: string) => void) => () => void;
}

declare global {
  interface Window {
    readonly siqraftDesktop?: SiqraftDesktopApi;
  }
}

export interface DesktopHandlers {
  readonly onNew: () => void;
  readonly onOpen: () => void;
  readonly onSave: () => void;
  readonly onSaveAs: () => void;
  readonly onUndo: () => void;
  readonly onRedo: () => void;
  readonly onAbout: () => void;
  readonly onOpenFile: (path: string) => void;
}

export function getDesktopApi(): SiqraftDesktopApi | null {
  return window.siqraftDesktop ?? null;
}

/**
 * Platform shown next to the version in the desktop app. `null` in the browser
 * (`siqraft serve` and the standalone Web build), where there is no preload.
 */
export function getDesktopPlatform(): DesktopPlatform | null {
  return getDesktopApi()?.platform ?? null;
}

/**
 * Subscribes the UI to menu commands and `.siq` paths opened from the command
 * line or a second app instance. Returns an unsubscribe function.
 */
export function connectDesktop(handlers: DesktopHandlers): () => void {
  const api = getDesktopApi();
  if (api === null) {
    return () => {};
  }

  const unsubscribeMenu = api.onMenuCommand((command) => {
    switch (command) {
      case 'file.new':
        handlers.onNew();
        return;
      case 'file.open':
        handlers.onOpen();
        return;
      case 'file.save':
        handlers.onSave();
        return;
      case 'file.saveAs':
        handlers.onSaveAs();
        return;
      case 'edit.undo':
        handlers.onUndo();
        return;
      case 'edit.redo':
        handlers.onRedo();
        return;
      case 'help.about':
        handlers.onAbout();
        return;
    }
  });
  const unsubscribeOpen = api.onOpenFile((path) => {
    handlers.onOpenFile(path);
  });

  return () => {
    unsubscribeMenu();
    unsubscribeOpen();
  };
}

/** Last path segment, for the recent-files list. */
export function fileNameOf(path: string): string {
  const segments = path.split(/[\\/]/);
  return segments[segments.length - 1] ?? path;
}
