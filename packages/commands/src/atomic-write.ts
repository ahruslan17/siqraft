import { randomBytes } from 'node:crypto';
import { closeSync, fsyncSync, openSync, renameSync, rmSync, writeSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

/**
 * Writes a file atomically through a temporary file in the same directory
 * (INV-F8). A failure leaves the previous file untouched.
 */
export function atomicWrite(file: string, data: Uint8Array | string): void {
  const directory = dirname(file);
  const temporary = join(
    directory,
    `.${basename(file)}.${String(process.pid)}.${randomBytes(6).toString('hex')}.tmp`,
  );
  let descriptor: number | undefined;

  try {
    descriptor = openSync(temporary, 'wx');
    writeSync(descriptor, typeof data === 'string' ? Buffer.from(data, 'utf8') : data);
    fsyncSync(descriptor);
    closeSync(descriptor);
    descriptor = undefined;
    renameSync(temporary, file);
    syncDirectory(directory);
  } catch (error) {
    if (descriptor !== undefined) {
      try {
        closeSync(descriptor);
      } catch {
        // The descriptor may already be closed.
      }
    }
    try {
      rmSync(temporary, { force: true });
    } catch {
      // The temporary file may not have been created.
    }
    throw error;
  }
}

/** Best-effort directory fsync; Windows does not allow opening directories. */
function syncDirectory(directory: string): void {
  if (process.platform === 'win32') {
    return;
  }
  let descriptor: number | undefined;
  try {
    descriptor = openSync(directory, 'r');
    fsyncSync(descriptor);
  } catch {
    // Durability of the rename is best-effort on platforms that forbid this.
  } finally {
    if (descriptor !== undefined) {
      try {
        closeSync(descriptor);
      } catch {
        // Ignore close failures on the directory handle.
      }
    }
  }
}
