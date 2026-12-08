import { messages, type Lang } from '@siqraft/commands';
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
  lang: Lang,
): string {
  switch (commandCliName(definition)) {
    case 'info':
      return formatInfo(data as Parameters<typeof formatInfo>[0], lang);
    case 'stats':
      return formatStats(data as Parameters<typeof formatStats>[0], lang);
    case 'tree':
      return formatTree(data as Parameters<typeof formatTree>[0], lang);
    case 'show':
      return formatNodeGet(data as Parameters<typeof formatNodeGet>[0], lang);
    case 'search':
      return formatSearch(data as Parameters<typeof formatSearch>[0], lang);
    case 'media list':
      return formatMedia(data as Parameters<typeof formatMedia>[0], lang);
    case 'validate': {
      const issueMessages = lang === 'ru' ? messagesRu : messagesEn;
      return formatIssues(data as Parameters<typeof formatIssues>[0], issueMessages, lang);
    }
    case 'history':
      return formatHistory(data as readonly HistoryEntryView[], lang);
    default:
      return JSON.stringify(data, null, 2);
  }
}

function formatHistory(entries: readonly HistoryEntryView[], lang: Lang): string {
  const m = messages(lang);
  if (entries.length === 0) {
    return m.history.empty;
  }
  return entries
    .map((entry) => {
      const changed =
        entry.changed.length === 0
          ? m.history.nothing
          : entry.changed.map((ref) => ref.path || ref.id).join(', ');
      const label = entry.label === undefined ? '' : ` — ${entry.label}`;
      return `${String(entry.seq)}  ${entry.author}  ${entry.group}${label}\n   ${m.history.changed}: ${changed}`;
    })
    .join('\n');
}

function formatSave(report: SaveReport, lang: Lang): string {
  const m = messages(lang);
  const first = report.saved ? m.save.saved(report.path) : m.save.notSaved(report.path);
  const errors = report.issues.filter((issue) => issue.severity === 'error').length;
  return errors === 0 ? first : `${first} ${m.save.errors(errors)}`;
}

/** Writes the result and returns the INV-C1 exit code. */
export function outputResult(
  definition: CommandDefinition<unknown>,
  result: CommandResult,
  options: GlobalOptions,
): 0 | 1 {
  // Validated even with --json so an unsupported language is always an error.
  const lang = resolveLang(options.lang);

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
        writeJson(mutationJson(result, options.omitIds === true));
        return 0;
    }
  }

  // --quiet: mutations print nothing; errors still reach stderr.
  if (options.quiet === true && result.kind === 'mutation') {
    return 0;
  }

  switch (result.kind) {
    case 'read':
      writeText(formatReadResult(definition, result.data, lang));
      return 0;
    case 'issues': {
      if (commandCliName(definition) === 'save') {
        writeText(formatSave(result.data as SaveReport, lang));
        return result.issues.some((issue) => issue.severity === 'error') ? 1 : 0;
      }
      const issueMessages = lang === 'ru' ? messagesRu : messagesEn;
      writeText(formatIssues(result.issues, issueMessages, lang));
      return result.issues.some((issue) => issue.severity === 'error') ? 1 : 0;
    }
    case 'text':
      writeText(result.text);
      return 0;
    case 'mutation':
      writeText(formatMutation(result, lang, options.omitIds === true));
      return 0;
  }
}

interface RefView {
  readonly id: string;
  readonly path: string;
}

function refJson(ref: RefView, omitIds: boolean): Record<string, string> {
  return omitIds ? { path: ref.path } : { id: ref.id, path: ref.path };
}

function createdJson(
  created: NonNullable<MutationStepReport['created']>,
  omitIds: boolean,
): Record<string, string> {
  return 'category' in created
    ? { category: created.category, name: created.name }
    : refJson(created, omitIds);
}

/** Machine shape of a mutation; a CLI file result has no node ids. */
function mutationJson(
  result: Extract<CommandResult, { kind: 'mutation' }>,
  omitIds: boolean,
): Record<string, unknown> {
  return {
    changed: result.changed.map((ref) => refJson(ref, omitIds)),
    ...(result.created === undefined ? {} : { created: createdJson(result.created, omitIds) }),
    ...(result.steps === undefined
      ? {}
      : {
          steps: result.steps.map((step) => ({
            cmd: step.cmd,
            changed: step.changed.map((ref) => refJson(ref, omitIds)),
            ...(step.created === undefined ? {} : { created: createdJson(step.created, omitIds) }),
          })),
        }),
    ...(result.dryRun === true ? { dryRun: true } : {}),
    issues: result.issues,
  };
}

function refLabel(ref: { readonly id: string; readonly path: string }, omitIds = false): string {
  return omitIds ? ref.path : ref.path || ref.id;
}

function stepLabel(step: MutationStepReport, lang: Lang, omitIds = false): string {
  if (step.created !== undefined) {
    return 'category' in step.created
      ? `${step.created.category}/${step.created.name}`
      : refLabel(step.created, omitIds);
  }
  const m = messages(lang);
  const changed =
    step.changed.length === 0
      ? m.mutation.nothing
      : step.changed.map((ref) => refLabel(ref, omitIds)).join(', ');
  return `${m.history.changed} ${changed}`;
}

export function formatMutation(
  result: Extract<CommandResult, { kind: 'mutation' }>,
  lang: Lang,
  omitIds = false,
): string {
  const m = messages(lang);
  const changed =
    result.changed.length === 0
      ? m.mutation.nothing
      : result.changed.map((ref) => refLabel(ref, omitIds)).join(', ');
  const created =
    result.created === undefined
      ? undefined
      : 'category' in result.created
        ? `${result.created.category}/${result.created.name}`
        : refLabel(result.created, omitIds);
  const parts = [m.mutation.changed(changed)];
  if (created !== undefined) {
    parts.push(m.mutation.created(created));
  }
  const issues =
    result.issues.length === 0 ? m.mutation.noIssues : m.mutation.newIssues(result.issues.length);

  const dryRun = result.dryRun === true ? [m.mutation.dryRun] : [];
  if (result.steps === undefined || result.steps.length === 0) {
    return [...parts, ...dryRun, issues].join(' ');
  }

  const steps = [m.mutation.steps];
  for (const [index, step] of result.steps.entries()) {
    steps.push(m.mutation.step(index + 1, step.cmd, stepLabel(step, lang, omitIds)));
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
