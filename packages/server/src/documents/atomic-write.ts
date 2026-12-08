import type { FsAdapter } from './fs-adapter.js';

/** Total rename attempts, including the first one (W01: retry 3 times). */
export const RENAME_ATTEMPTS = 3;

/** Pause between rename attempts while a file is still open on Windows. */
export const RENAME_RETRY_DELAY_MS = 100;

const RETRYABLE_RENAME_CODES = new Set(['EPERM', 'EBUSY']);

export interface RenameRetryOptions {
  /** Total attempts, including the first one. */
  readonly attempts?: number;
  readonly delayMs?: number;
  readonly platform?: NodeJS.Platform;
  /** Test seam; defaults to a timer-based sleep. */
  readonly sleep?: (ms: number) => Promise<void>;
}

function errorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('code' in error)) {
    return undefined;
  }
  const code: unknown = error.code;
  return typeof code === 'string' ? code : undefined;
}

/**
 * `rename` over an existing file works on every supported platform, but on
 * Windows it fails with `EPERM`/`EBUSY` while the target is open in another
 * process. Retry a few times with a short pause, then surface the error.
 */
export async function renameWithRetry(
  fs: FsAdapter,
  from: string,
  to: string,
  options: RenameRetryOptions = {},
): Promise<void> {
  const platform = options.platform ?? process.platform;
  const attempts = options.attempts ?? RENAME_ATTEMPTS;
  const delayMs = options.delayMs ?? RENAME_RETRY_DELAY_MS;
  const sleep =
    options.sleep ??
    ((ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms)));

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      await fs.rename(from, to);
      return;
    } catch (error) {
      const retryable = platform === 'win32' && RETRYABLE_RENAME_CODES.has(errorCode(error) ?? '');
      if (!retryable || attempt === attempts) {
        throw error;
      }
      await sleep(delayMs);
    }
  }
}
