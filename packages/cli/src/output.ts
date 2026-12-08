import { DEFAULT_LANGUAGE, languageOf, type Lang } from '@siqraft/commands';

import { CliError } from './errors.js';

export interface OutputOptions {
  readonly json?: boolean;
  readonly debug?: boolean;
  readonly compact?: boolean;
  readonly quiet?: boolean;
  readonly lang?: string;
}

export interface GlobalOptions extends OutputOptions {
  readonly file?: string;
  readonly dryRun?: boolean;
  readonly strict?: boolean;
  /** Drop node ids from mutation results (CLI file mode). */
  readonly omitIds?: boolean;
}

let jsonCompact = false;

/** `--compact` switches every subsequent JSON write to one line. */
export function setJsonCompact(enabled: boolean): void {
  jsonCompact = enabled;
}

export function writeText(text: string): void {
  process.stdout.write(`${text}\n`);
}

export function writeJson(value: unknown): void {
  process.stdout.write(
    jsonCompact ? `${JSON.stringify(value)}\n` : `${JSON.stringify(value, null, 2)}\n`,
  );
}

/**
 * One output language for the whole run: `--lang`, then `SIQRAFT_LANG`, then
 * the locale (`LANG`/`LC_ALL`), then English (docs/cli.md principle 6).
 */
export function resolveLang(explicit: string | undefined): Lang {
  const requested = explicit ?? environmentLanguage();
  if (requested === undefined) {
    return DEFAULT_LANGUAGE;
  }
  if (explicit !== undefined && !languageOf(explicit)) {
    throw new CliError('args.lang', `Unsupported language: ${explicit}`, 2);
  }
  return languageOf(requested) ?? DEFAULT_LANGUAGE;
}

/** First non-empty variable, POSIX precedence: LC_ALL, LC_MESSAGES, LANG. */
function localeLanguage(): string | undefined {
  const env = process.env;
  return [env['LC_ALL'], env['LC_MESSAGES'], env['LANG']].find(
    (value) => value !== undefined && value !== '',
  );
}

function environmentLanguage(): string | undefined {
  const siqraft = process.env['SIQRAFT_LANG'];
  if (siqraft !== undefined && siqraft !== '') {
    return siqraft;
  }
  return localeLanguage();
}
