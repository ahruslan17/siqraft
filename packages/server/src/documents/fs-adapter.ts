import { promises as fs } from 'node:fs';

export interface FileStat {
  readonly size: number;
  readonly mtimeMs: number;
}

/**
 * Minimal filesystem surface used by DocumentService. Tests replace it with an
 * in-memory fake; production uses `nodeFsAdapter`.
 */
export interface FsAdapter {
  readFile(path: string): Promise<Uint8Array>;
  writeFile(path: string, data: Uint8Array): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  /**
   * Flushes a regular file to disk. Opens it for writing because Windows
   * requires write access for `FlushFileBuffers`.
   */
  fsync(path: string): Promise<void>;
  /**
   * Flushes a directory entry to disk. No-op on win32, where directories
   * cannot be opened as file handles.
   */
  fsyncDirectory(path: string): Promise<void>;
  /** `undefined` when the path does not exist. */
  stat(path: string): Promise<FileStat | undefined>;
  unlink(path: string): Promise<void>;
  /** Creates a directory and its parents. */
  mkdir(path: string): Promise<void>;
  /** Lists names directly inside `path`; used by recovery discovery. */
  readdir?(path: string): Promise<string[]>;
}

function errorCode(error: unknown): string | undefined {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code: unknown = error.code;
    return typeof code === 'string' ? code : undefined;
  }
  return undefined;
}

export const nodeFsAdapter: FsAdapter = {
  async readFile(path) {
    return fs.readFile(path);
  },

  async writeFile(path, data) {
    await fs.writeFile(path, data);
  },

  async rename(from, to) {
    await fs.rename(from, to);
  },

  async fsync(path) {
    // `'r+'` opens for read/write without truncating. A read-only handle makes
    // `FlushFileBuffers` fail with EPERM on Windows (Node `FileHandle.sync`).
    const handle = await fs.open(path, 'r+');
    try {
      await handle.sync();
    } finally {
      await handle.close();
    }
  },

  async fsyncDirectory(path) {
    // Windows forbids opening a directory as a file handle, so there is
    // nothing to flush there. Other platforms support it.
    if (process.platform === 'win32') {
      return;
    }
    const handle = await fs.open(path, 'r');
    try {
      await handle.sync();
    } finally {
      await handle.close();
    }
  },

  async stat(path) {
    try {
      const stat = await fs.stat(path);
      return { size: stat.size, mtimeMs: stat.mtimeMs };
    } catch (error) {
      if (errorCode(error) === 'ENOENT') {
        return undefined;
      }
      throw error;
    }
  },

  async unlink(path) {
    await fs.unlink(path);
  },

  async mkdir(path) {
    await fs.mkdir(path, { recursive: true });
  },

  async readdir(path) {
    return fs.readdir(path);
  },
};
