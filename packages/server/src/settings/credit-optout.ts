import { randomBytes } from 'node:crypto';
import { basename, dirname, join } from 'node:path';

import { renameWithRetry } from '../documents/atomic-write.js';
import { nodeFsAdapter, type FsAdapter } from '../documents/fs-adapter.js';
import { SETTINGS_DIR } from './store.js';

/**
 * `R-CREDIT-4`: packages the owner unchecked the credit checkbox for. It lives
 * next to `settings.json`, because a `.siq` cannot carry the flag without
 * changing the format (INV-F2). Keys are `id:<packageId>` or `path:<file>`.
 */
export const CREDIT_OPTOUT_FILE = 'credit-opt-out.json';

export interface CreditOptOutStoreOptions {
  /** Application data directory (`defaultDataDir()` in production). */
  readonly dataDir: string;
  /** Test seam; defaults to the real filesystem. */
  readonly fs?: FsAdapter;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function errorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('code' in error)) {
    return undefined;
  }
  const code: unknown = error.code;
  return typeof code === 'string' ? code : undefined;
}

/** Accepts only the keys this store writes; anything else is dropped. */
function parseKeys(value: unknown): Set<string> {
  if (!isRecord(value) || !Array.isArray(value['optOut'])) {
    return new Set();
  }
  const keys = new Set<string>();
  for (const item of value['optOut']) {
    if (typeof item === 'string' && item !== '') {
      keys.add(item);
    }
  }
  return keys;
}

function serialize(keys: ReadonlySet<string>): string {
  return `${JSON.stringify({ optOut: [...keys].sort() }, null, 2)}\n`;
}

/**
 * JSON set with an atomic replace on write. A damaged or missing file means
 * "nothing opted out": the next toggle rewrites it.
 */
export class CreditOptOutStore {
  private readonly fs: FsAdapter;
  readonly file: string;
  private cache: Set<string> | undefined;
  private writes: Promise<void> = Promise.resolve();

  constructor(options: CreditOptOutStoreOptions) {
    this.fs = options.fs ?? nodeFsAdapter;
    this.file = join(options.dataDir, SETTINGS_DIR, CREDIT_OPTOUT_FILE);
  }

  async has(key: string): Promise<boolean> {
    return (await this.load()).has(key);
  }

  /** Serialized, so two documents cannot lose each other's updates. */
  async set(key: string, optedOut: boolean): Promise<void> {
    const run = this.writes.then(async () => {
      const current = await this.load();
      const next = new Set(current);
      if (optedOut) {
        next.add(key);
      } else {
        next.delete(key);
      }
      if (next.size === current.size && [...next].every((item) => current.has(item))) {
        return;
      }
      await this.write(next);
      this.cache = next;
    });
    this.writes = run.then(
      () => undefined,
      () => undefined,
    );
    await run;
  }

  private async load(): Promise<Set<string>> {
    if (this.cache !== undefined) {
      return this.cache;
    }
    let text: string;
    try {
      text = new TextDecoder().decode(await this.fs.readFile(this.file));
    } catch (error) {
      if (errorCode(error) === 'ENOENT') {
        this.cache = new Set();
        return this.cache;
      }
      throw error;
    }
    try {
      this.cache = parseKeys(JSON.parse(text) as unknown);
    } catch {
      this.cache = new Set();
    }
    return this.cache;
  }

  private async write(keys: ReadonlySet<string>): Promise<void> {
    const directory = dirname(this.file);
    await this.fs.mkdir(directory);
    const temp = join(
      directory,
      `.${basename(this.file)}.siqraft-tmp-${randomBytes(6).toString('hex')}`,
    );

    try {
      await this.fs.writeFile(temp, new TextEncoder().encode(serialize(keys)));
      await this.fs.fsync(temp);
      await renameWithRetry(this.fs, temp, this.file);
    } catch (error) {
      try {
        await this.fs.unlink(temp);
      } catch {
        // The temp file may not exist; the original error is what matters.
      }
      throw error;
    }

    await this.fs.fsyncDirectory(directory);
  }
}
