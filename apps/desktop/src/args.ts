import { isAbsolute, resolve } from 'node:path';

/** File extension of a SIGame package. */
export const SIQ_EXTENSION = '.siq';

/**
 * First non-switch argument that looks like a package path. Electrons adds its
 * own argument (the app entry) before the user arguments; that path does not
 * end in `.siq`, so the same scan works in development and in a packaged app.
 */
export function parseOpenPath(argv: readonly string[]): string | undefined {
  for (const arg of argv) {
    if (arg === '' || arg.startsWith('-')) {
      continue;
    }
    if (arg.toLowerCase().endsWith(SIQ_EXTENSION)) {
      return arg;
    }
  }
  return undefined;
}

/**
 * `--smoke` switches the packaged app into the distribution smoke run (P04):
 * open the window, wait for the UI, print `SMOKE OK <url>` and exit 0.
 */
export function isSmokeRun(argv: readonly string[]): boolean {
  return argv.includes('--smoke');
}

/** Resolves a command-line path against the working directory of the launch. */
export function openPathFromArgv(
  argv: readonly string[],
  workingDirectory: string,
): string | undefined {
  const raw = parseOpenPath(argv);
  if (raw === undefined) {
    return undefined;
  }
  return isAbsolute(raw) ? raw : resolve(workingDirectory, raw);
}
