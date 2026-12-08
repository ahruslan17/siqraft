import electron = require('electron');
import type { IpcRendererEvent } from 'electron';

const { contextBridge, ipcRenderer } = electron;

type DesktopMenuCommand =
  'file.new' | 'file.open' | 'file.save' | 'file.saveAs' | 'edit.undo' | 'edit.redo' | 'help.about';

type DesktopPlatform = 'Linux' | 'Windows' | 'macOS';

interface AboutInfo {
  readonly version: string;
  readonly commit: string;
  readonly dataDir: string;
  readonly logsDir: string;
  readonly sessionsDir: string;
}

interface SiqraftDesktopApi {
  readonly platform: DesktopPlatform;
  openDialog(): Promise<string | null>;
  saveDialog(defaultName: string): Promise<string | null>;
  setDirty(dirty: boolean): void;
  cancelPendingClose(): void;
  aboutInfo(): Promise<AboutInfo>;
  openDataDir(): Promise<void>;
  onMenuCommand(listener: (command: DesktopMenuCommand) => void): () => void;
  onOpenFile(listener: (path: string) => void): () => void;
}

/** INV-R1: the version line shows the platform the desktop app runs on. */
function platformLabel(platform: NodeJS.Platform): DesktopPlatform {
  switch (platform) {
    case 'win32':
      return 'Windows';
    case 'darwin':
      return 'macOS';
    default:
      return 'Linux';
  }
}

function subscribe<T>(channel: string, listener: (value: T) => void): () => void {
  const wrapped = (_event: IpcRendererEvent, value: T): void => {
    listener(value);
  };
  ipcRenderer.on(channel, wrapped);
  return () => {
    ipcRenderer.removeListener(channel, wrapped);
  };
}

const api: SiqraftDesktopApi = {
  platform: platformLabel(process.platform),
  openDialog: () => ipcRenderer.invoke('dialog:open') as Promise<string | null>,
  saveDialog: (defaultName) =>
    ipcRenderer.invoke('dialog:save', defaultName) as Promise<string | null>,
  setDirty: (dirty) => {
    ipcRenderer.send('desktop:dirty', dirty);
  },
  cancelPendingClose: () => {
    ipcRenderer.send('desktop:close-cancelled');
  },
  aboutInfo: () => ipcRenderer.invoke('about:info') as Promise<AboutInfo>,
  openDataDir: () => ipcRenderer.invoke('about:open-data-dir') as Promise<void>,
  onMenuCommand: (listener) => subscribe<DesktopMenuCommand>('menu:command', listener),
  onOpenFile: (listener) => subscribe<string>('desktop:open-file', listener),
};

contextBridge.exposeInMainWorld('siqraftDesktop', Object.freeze(api));
