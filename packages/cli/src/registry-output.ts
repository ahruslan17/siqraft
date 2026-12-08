import { messagesEn, messagesRu } from '@siqraft/core';
import {
  commandCliName,
  type CommandDefinition,
  type CommandResult,
  type HistoryEntryView,
  type MutationStepReport,
  type SaveReport,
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
    case 'history':
      return formatHistory(data as readonly HistoryEntryView[]);
    default:
      return JSON.stringify(data, null, 2);
  }
}

function formatHistory(entries: readonly HistoryEntryView[]): string {
  if (entries.length === 0) {
    return 'Journal is empty.';
  }
  return entries
    .map((entry) => {
      const changed =
        entry.changed.length === 0
          ? 'nothing'
          : entry.changed.map((ref) => ref.path || ref.id).join(', ');
      const label = entry.label === undefined ? '' : ` — ${entry.label}`;
      return `${String(entry.seq)}  ${entry.author}  ${entry.group}${label}\n   changed: ${changed}`;
    })
    .join('\n');
}

function formatSave(report: SaveReport): string {
  const first = report.saved ? `Saved: ${report.path}` : `Not saved: ${report.path}`;
  const errors = report.issues.filter((issue) => issue.severity === 'error').length;
  return errors === 0 ? first : `${first} (${String(errors)} validation errors)`;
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
          ...(result.steps === undefined ? {} : { steps: result.steps }),
          ...(result.dryRun === true ? { dryRun: true } : {}),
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
      if (commandCliName(definition) === 'save') {
        writeText(formatSave(result.data as SaveReport));
        return result.issues.some((issue) => issue.severity === 'error') ? 1 : 0;
      }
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

function refLabel(ref: { readonly id: string; readonly path: string }): string {
  return ref.path || ref.id;
}

function stepLabel(step: MutationStepReport): string {
  if (step.created !== undefined) {
    return 'category' in step.created
      ? `${step.created.category}/${step.created.name}`
      : refLabel(step.created);
  }
  const changed =
    step.changed.length === 0 ? 'nothing' : step.changed.map((ref) => refLabel(ref)).join(', ');
  return `changed ${changed}`;
}

function formatMutation(result: Extract<CommandResult, { kind: 'mutation' }>): string {
  const changed =
    result.changed.length === 0 ? 'nothing' : result.changed.map((ref) => refLabel(ref)).join(', ');
  const created =
    result.created === undefined
      ? undefined
      : 'category' in result.created
        ? `${result.created.category}/${result.created.name}`
        : refLabel(result.created);
  const parts = [`Changed: ${changed}.`];
  if (created !== undefined) {
    parts.push(`Created: ${created}.`);
  }
  const issues =
    result.issues.length === 0
      ? 'No new issues.'
      : `New issues: ${String(result.issues.length)}; run validate for details.`;

  const dryRun = result.dryRun === true ? ['Dry run: nothing was written.'] : [];
  if (result.steps === undefined || result.steps.length === 0) {
    return [...parts, ...dryRun, issues].join(' ');
  }

  const steps = ['Steps:'];
  for (const [index, step] of result.steps.entries()) {
    steps.push(`  ${String(index + 1)}. ${step.cmd} → ${stepLabel(step)}`);
  }
  return [parts.join(' '), ...dryRun, ...steps, issues].join('\n');
}

export function missingArgument(name: string): CliError {
  return new CliError(
    'args.commander.missingArgument',
    `error: missing required argument '${name}'`,
    2,
  );
}
