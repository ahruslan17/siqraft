import { CliError } from './errors.js';

export interface OutputOptions {
  readonly json?: boolean;
  readonly debug?: boolean;
}

export interface GlobalOptions extends OutputOptions {
  readonly file?: string;
  readonly lang?: string;
  readonly dryRun?: boolean;
  readonly strict?: boolean;
}

export function writeText(text: string): void {
  process.stdout.write(`${text}\n`);
}

export function writeJson(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

export function resolveLang(explicit: string | undefined): 'ru' | 'en' {
  if (explicit === 'ru' || explicit === 'en') {
    return explicit;
  }
  if (explicit !== undefined) {
    throw new CliError('args.lang', `Unsupported language: ${explicit}`, 2);
  }
  return (process.env['LANG'] ?? '').toLowerCase().startsWith('ru') ? 'ru' : 'en';
}
