import electron = require('electron');
import type { IpcRendererEvent } from 'electron';

const { contextBridge, ipcRenderer } = electron;

type DesktopMenuCommand =
  'file.new' | 'file.open' | 'file.save' | 'file.saveAs' | 'edit.undo' | 'edit.redo';

interface SiqraftDesktopApi {
  openDialog(): Promise<string | null>;
  saveDialog(defaultName: string): Promise<string | null>;
  setDirty(dirty: boolean): void;
  cancelPendingClose(): void;
  onMenuCommand(listener: (command: DesktopMenuCommand) => void): () => void;
  onOpenFile(listener: (path: string) => void): () => void;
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
  openDialog: () => ipcRenderer.invoke('dialog:open') as Promise<string | null>,
  saveDialog: (defaultName) =>
    ipcRenderer.invoke('dialog:save', defaultName) as Promise<string | null>,
  setDirty: (dirty) => {
    ipcRenderer.send('desktop:dirty', dirty);
  },
  cancelPendingClose: () => {
    ipcRenderer.send('desktop:close-cancelled');
  },
  onMenuCommand: (listener) => subscribe<DesktopMenuCommand>('menu:command', listener),
  onOpenFile: (listener) => subscribe<string>('desktop:open-file', listener),
};

contextBridge.exposeInMainWorld('siqraftDesktop', Object.freeze(api));
