import { SEARCH_FIELDS, messagesEn, messagesRu } from '@siqraft/core';
import {
  CommandError,
  commandCliName,
  type CommandDefinition,
  type CommandResult,
} from '@siqraft/commands';

import { CliError } from './errors.js';
import {
  formatInfo,
  formatIssues,
  formatMedia,
  formatNodeGet,
  formatSearch,
  formatStats,
  formatTree,
} from './format.js';
import { resolveLang, writeJson, writeText, type GlobalOptions } from './output.js';

export function formatReadResult(
  definition: CommandDefinition<unknown>,
  data: unknown,
  options: GlobalOptions,
): string {
  switch (commandCliName(definition)) {
    case 'info':
      return formatInfo(data as Parameters<typeof formatInfo>[0]);
    case 'stats':
      return formatStats(data as Parameters<typeof formatStats>[0]);
    case 'tree':
      return formatTree(data as Parameters<typeof formatTree>[0]);
    case 'show':
      return formatNodeGet(data as Parameters<typeof formatNodeGet>[0]);
    case 'search':
      return formatSearch(data as Parameters<typeof formatSearch>[0]);
    case 'media list':
      return formatMedia(data as Parameters<typeof formatMedia>[0]);
    case 'validate': {
      const lang = resolveLang(options.lang);
      return formatIssues(
        data as Parameters<typeof formatIssues>[0],
        lang === 'ru' ? messagesRu : messagesEn,
        lang,
      );
    }
    default:
      return JSON.stringify(data, null, 2);
  }
}

/** Writes the result and returns the INV-C1 exit code. */
export function outputResult(
  definition: CommandDefinition<unknown>,
  result: CommandResult,
  options: GlobalOptions,
): 0 | 1 {
  // Validated even with --json so an unsupported language is always an error.
  if (commandCliName(definition) === 'validate') {
    resolveLang(options.lang);
  }

  if (options.json === true) {
    switch (result.kind) {
      case 'read':
        writeJson(result.data);
        return 0;
      case 'issues':
        writeJson(result.data);
        return result.issues.some((issue) => issue.severity === 'error') ? 1 : 0;
      case 'text':
        writeJson(result.data ?? result.text);
        return 0;
      case 'mutation':
        writeJson({
          changed: result.changed,
          ...(result.created === undefined ? {} : { created: result.created }),
          issues: result.issues,
        });
        return 0;
    }
  }

  switch (result.kind) {
    case 'read':
      writeText(formatReadResult(definition, result.data, options));
      return 0;
    case 'issues': {
      const lang = resolveLang(options.lang);
      writeText(formatIssues(result.issues, lang === 'ru' ? messagesRu : messagesEn, lang));
      return result.issues.some((issue) => issue.severity === 'error') ? 1 : 0;
    }
    case 'text':
      writeText(result.text);
      return 0;
    case 'mutation':
      writeText(formatMutation(result));
      return 0;
  }
}

function formatMutation(result: Extract<CommandResult, { kind: 'mutation' }>): string {
  const changed =
    result.changed.length === 0
      ? 'nothing'
      : result.changed.map((ref) => ref.path || ref.id).join(', ');
  const created =
    result.created === undefined
      ? undefined
      : 'category' in result.created
        ? `${result.created.category}/${result.created.name}`
        : result.created.path || result.created.id;
  const parts = [`Changed: ${changed}.`];
  if (created !== undefined) {
    parts.push(`Created: ${created}.`);
  }
  parts.push(
    result.issues.length === 0
      ? 'No new issues.'
      : `New issues: ${String(result.issues.length)}; run validate for details.`,
  );
  return parts.join(' ');
}

export function parseDepth(value: string | undefined): 1 | 2 | 3 | undefined {
  if (value === undefined) {
    return undefined;
  }
  const parsed = Number(value);
  if (parsed !== 1 && parsed !== 2 && parsed !== 3) {
    throw new CliError('args.depth', `Unsupported depth: ${value}`, 2);
  }
  return parsed;
}

export function parseSearchFields(value: string | undefined): string[] | undefined {
  if (value === undefined) {
    return undefined;
  }
  const fields = value
    .split(',')
    .map((field) => field.trim())
    .filter((field) => field !== '');
  for (const field of fields) {
    if (!(SEARCH_FIELDS as readonly string[]).includes(field)) {
      throw new CliError(
        'args.in',
        `Unsupported search field: ${field}. Use ${SEARCH_FIELDS.join(', ')}.`,
        2,
      );
    }
  }
  return fields;
}

export function parseLimit(value: string | undefined): number | undefined {
  if (value === undefined) {
    return undefined;
  }
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new CliError('args.limit', `Invalid limit: ${value}`, 2);
  }
  return parsed;
}

export function missingArgument(name: string): CliError {
  return new CliError(
    'args.commander.missingArgument',
    `error: missing required argument '${name}'`,
    2,
  );
}

export function tooManyArguments(args: readonly string[]): CommandError {
  return new CommandError('args.invalid', `Unexpected arguments: ${args.join(' ')}`, {
    hint: 'Run `siqraft help` to see the command signature.',
    see: 'siqraft help',
  });
}
