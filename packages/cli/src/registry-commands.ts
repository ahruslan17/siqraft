import {
  CommandError,
  FileBackend,
  LiveCommandBackend,
  type CommandBackend,
} from '@siqraft/commands';
import {
  commandCliName,
  commandRegistry,
  type CommandDefinition,
  type CommandPositional,
  type CommandRegistry,
  type OrderedFlagValue,
} from '@siqraft/commands';
import { Command } from 'commander';
import { z } from 'zod';

import { messages } from '@siqraft/commands';

import { resolveLang, writeJson, writeText, type GlobalOptions } from './output.js';
import { missingArgument, outputResult } from './registry-output.js';

interface GlobalOptionValues {
  readonly json?: boolean;
  readonly debug?: boolean;
  readonly file?: string;
  readonly lang?: string;
  readonly dryRun?: boolean;
  readonly strict?: boolean;
  readonly quiet?: boolean;
  readonly compact?: boolean;
}

/** Global flags from docs/cli.md, available on the program and every command. */
export function addGlobalOptions(command: Command): Command {
  return command
    .option('--file <path>', 'package .siq file')
    .option('--json', 'machine-readable output (stable schema)')
    .option('--lang <lang>', 'output language: ru or en')
    .option('--compact', 'one-line JSON output')
    .option('--quiet', 'print only the exit code and errors')
    .option('--dry-run', 'apply in memory and do not write the file')
    .option('--strict', 'do not write when validation finds errors')
    .option('--debug', 'print a stack trace on failure');
}

function optionsOf(command: Command): GlobalOptionValues {
  return command.optsWithGlobals<GlobalOptionValues>();
}

/** Target selection from the table in docs/cli.md. */
async function openBackend(command: Command): Promise<CommandBackend> {
  const options = optionsOf(command);
  const live = process.env['SIQRAFT_LIVE'];
  const token = process.env['SIQRAFT_TOKEN'];
  const file = options.file ?? process.env['SIQRAFT_FILE'];

  if (live !== undefined && live !== '') {
    if (file !== undefined) {
      throw new CommandError('target.ambiguous', 'A live document and a file are both selected.', {
        hint: 'Unset SIQRAFT_LIVE or drop --file/SIQRAFT_FILE.',
        see: 'siqraft help',
      });
    }
    if (token === undefined || token === '') {
      throw new CommandError('target.token', 'SIQRAFT_LIVE is set but SIQRAFT_TOKEN is missing.', {
        hint: 'Set SIQRAFT_TOKEN to the token issued by the app for this agent session.',
        see: 'siqraft help',
      });
    }
    return LiveCommandBackend.open({
      endpoint: live,
      token,
      ...(options.dryRun === true ? { dryRun: true } : {}),
      ...(options.strict === true ? { strict: true } : {}),
    });
  }

  if (file === undefined) {
    throw missingArgument('file');
  }

  return FileBackend.open({
    file,
    ...(options.strict === true ? { strict: true } : {}),
    ...(options.dryRun === true ? { dryRun: true } : {}),
    // A CLI file call starts from a fresh read, so ids from a previous call
    // do not name the same nodes. Live and MCP sessions keep them.
    idsAcrossCalls: false,
  });
}

async function execute(
  definition: CommandDefinition<unknown>,
  command: Command,
  params: unknown,
  registry: CommandRegistry,
): Promise<void> {
  const options = optionsOf(command);
  const lang = resolveLang(options.lang);
  const backend = definition.requiresTarget === false ? undefined : await openBackend(command);
  const withLang =
    commandCliName(definition) === 'help' && typeof params === 'object' && params !== null
      ? { ...params, lang }
      : params;
  const result = await registry.run(definition, backend, withLang, { lang });
  if (result.kind === 'text' && result.bytes !== undefined) {
    // Binary results must reach stdout untouched; `formatMutation`/`writeText`
    // would append a newline and corrupt the file.
    if (options.json === true) {
      writeJson(result.data ?? null);
    } else {
      process.stdout.write(Buffer.from(result.bytes));
    }
    process.exitCode = 0;
    return;
  }
  const outputOptions: GlobalOptions = {
    json: options.json === true,
    debug: options.debug === true,
    ...(options.compact === true ? { compact: true } : {}),
    ...(options.quiet === true ? { quiet: true } : {}),
    ...(options.lang === undefined ? {} : { lang: options.lang }),
    ...(options.file === undefined ? {} : { file: options.file }),
    ...(options.dryRun === true ? { dryRun: true } : {}),
    ...(options.strict === true ? { strict: true } : {}),
    ...(backend !== undefined && !backend.idsAcrossCalls ? { omitIds: true } : {}),
  };
  process.exitCode = outputResult(definition, result, outputOptions);
  if (
    options.json !== true &&
    options.quiet !== true &&
    result.kind === 'mutation' &&
    result.hint !== undefined
  ) {
    writeText(messages(lang).mutation.hint(result.hint));
  }
}

function findChild(parent: Command, name: string): Command | undefined {
  return parent.commands.find((command) => command.name() === name);
}

function argumentSpec(positional: CommandPositional): string {
  const name = `${positional.key}${positional.variadic === true ? '...' : ''}`;
  return positional.required === true ? `<${name}>` : `[${name}]`;
}

function addLeaf(
  parent: Command,
  definition: CommandDefinition<unknown>,
  name: string,
  registry: CommandRegistry,
): Command {
  const command = addGlobalOptions(parent.command(name).description(definition.summary));
  const ordered = new Map<string, OrderedFlagValue[]>();

  for (const positional of definition.cli?.positionals ?? []) {
    command.argument(argumentSpec(positional), positional.description);
  }

  for (const option of definition.cli?.options ?? []) {
    if (option.ordered === true) {
      const key = option.key;
      const flag = longFlag(option.flags);
      command.option(option.flags, option.description, (value: string) => {
        const values = ordered.get(key) ?? [];
        values.push({ flag, value });
        ordered.set(key, values);
        return value;
      });
    } else if (option.repeatable === true) {
      command.option(option.flags, option.description, (value: string, previous: string[] = []) => [
        ...previous,
        value,
      ]);
    } else {
      command.option(option.flags, option.description);
    }
  }

  command.action(async (...actionArgs: unknown[]) => {
    const target = actionArgs.at(-1);
    if (!(target instanceof Command)) {
      throw new Error(`Commander did not pass the command to ${definition.name.join(' ')}`);
    }
    const optionValues = (actionArgs.at(-2) ?? {}) as Record<string, unknown>;
    const positionalValues = actionArgs.slice(0, -2);
    await execute(
      definition,
      target,
      buildParams(definition, positionalValues, optionValues, ordered),
      registry,
    );
  });

  return command;
}

/**
 * Registers every definition from the registry: one-word names become
 * top-level commands, two-word names become `noun verb` groups. Adding a
 * command to the registry requires no changes here.
 */
export function addRegistryCommands(
  program: Command,
  registry: CommandRegistry = commandRegistry,
): void {
  for (const definition of registry.list()) {
    if (definition.name.length === 1) {
      addLeaf(program, definition, definition.name[0], registry);
      continue;
    }

    const [noun, verb] = definition.name;
    const group =
      findChild(program, noun) ??
      addGlobalOptions(program.command(noun).description(`Commands for "${noun}".`));
    addLeaf(group, definition, verb, registry);
  }
}

/**
 * Rewrites the legacy positional forms to the new flags before Commander sees
 * them: a leading existing `.siq` argument becomes `--file`, and bare `media`
 * gains its `list` verb. This is the only legacy-specific code in the CLI.
 */
export function rewriteLegacyArgv(
  argv: readonly string[],
  registry: CommandRegistry = commandRegistry,
): string[] {
  const args = [...argv];
  // argv is [node, script, ...]. Only command-first invocations are rewritten.
  const command = args[2];
  if (command === undefined || command.startsWith('-')) {
    return args;
  }

  // A noun may declare the verb used when it is typed alone (`media` ->
  // `media list`). This is registry data, so no per-command code lives here.
  const nounCommands = registry
    .list()
    .filter((candidate) => candidate.name.length === 2 && candidate.name[0] === command);
  const defaultVerb = nounCommands.find(
    (candidate) => candidate.defaultVerb !== undefined,
  )?.defaultVerb;
  if (defaultVerb !== undefined) {
    const next = args[3];
    if (next !== undefined && nounCommands.some((candidate) => candidate.name[1] === next)) {
      return args;
    }
    if (next === undefined || next.startsWith('-')) {
      args.splice(3, 0, defaultVerb);
      return args;
    }
    if (isPackageFile(next)) {
      args.splice(3, 1);
      args.splice(3, 0, defaultVerb, '--file', next);
    }
    return args;
  }

  // A noun with exactly one verb also accepts the legacy bare form:
  // `media file.siq` → `media list --file file.siq`. No per-command code.
  if (nounCommands.length === 1) {
    const verb = nounCommands[0]?.name[1];
    if (verb === undefined) {
      return args;
    }
    const next = args[3];
    if (next === verb) {
      return args;
    }
    if (next === undefined || next.startsWith('-')) {
      args.splice(3, 0, verb);
      return args;
    }
    if (isPackageFile(next)) {
      args.splice(3, 1);
      args.splice(3, 0, verb, '--file', next);
    }
    return args;
  }

  const definition = registry.get(command);
  if (definition === undefined || definition.requiresTarget === false) {
    return args;
  }
  if (definition.name.length !== 1) {
    return args;
  }

  const candidate = args[3];
  if (candidate === undefined || candidate.startsWith('-') || !isPackageFile(candidate)) {
    return args;
  }

  args.splice(3, 1);
  args.push('--file', candidate);
  return args;
}

function isPackageFile(token: string): boolean {
  // Extension, not existence: a missing `.siq` must reach FileBackend so the
  // CLI can report `io.ENOENT` (exit 3) instead of a missing-argument error.
  return token.toLowerCase().endsWith('.siq');
}

function buildParams(
  definition: CommandDefinition<unknown>,
  positionalValues: readonly unknown[],
  optionValues: Record<string, unknown>,
  ordered: ReadonlyMap<string, readonly OrderedFlagValue[]> = new Map(),
): Record<string, unknown> {
  const params: Record<string, unknown> = {};

  for (const [index, positional] of (definition.cli?.positionals ?? []).entries()) {
    const raw = positionalValues[index];
    if (raw === undefined || (Array.isArray(raw) && raw.length === 0)) {
      continue;
    }
    const schema = fieldSchema(definition, positional.key);
    if (schema !== undefined) {
      params[positional.key] = coerceValue(schema, raw);
    }
  }

  for (const option of definition.cli?.options ?? []) {
    if (option.ordered === true) {
      continue;
    }
    const raw = optionValues[optionName(option.flags)];
    if (raw === undefined) {
      continue;
    }
    const schema = fieldSchema(definition, option.key);
    if (schema !== undefined) {
      params[option.key] = coerceValue(schema, raw);
    }
  }

  for (const [key, values] of ordered) {
    if (values.length > 0) {
      params[key] = [...values];
    }
  }

  return params;
}

/** The long spelling of a flag, for example `--text` from `--text <value>`. */
function longFlag(flags: string): string {
  const long = flags
    .split(',')
    .map((part) => part.trim())
    .find((part) => part.startsWith('--'));
  const token = long ?? flags.trim();
  return token.split(/[\s<[]/u)[0] ?? token;
}

/** Commander stores a value under its camelCase long flag name, not the schema key. */
function optionName(flags: string): string {
  const name = longFlag(flags).replace(/^--/u, '');
  return name.replace(/-([a-z])/gu, (_match, letter: string) => letter.toUpperCase());
}

/** Schema field backing a CLI parameter, used only for value coercion. */
function fieldSchema(
  definition: CommandDefinition<unknown>,
  key: string,
): z.ZodTypeAny | undefined {
  if (!(definition.params instanceof z.ZodObject)) {
    return undefined;
  }
  return (definition.params.shape as Record<string, z.ZodTypeAny>)[key];
}

function unwrapSchema(schema: z.ZodTypeAny): z.ZodTypeAny {
  if (
    schema instanceof z.ZodOptional ||
    schema instanceof z.ZodNullable ||
    schema instanceof z.ZodDefault
  ) {
    return unwrapSchema(schema.unwrap() as z.ZodTypeAny);
  }
  return schema;
}

function coerceScalar(schema: z.ZodTypeAny, value: unknown): unknown {
  const inner = unwrapSchema(schema);
  if (inner instanceof z.ZodNumber && typeof value === 'string') {
    const text = value.trim();
    return text === '' ? Number.NaN : Number(text);
  }
  if (inner instanceof z.ZodBoolean && typeof value === 'string') {
    return value === 'true' || value === '1';
  }
  return value;
}

function coerceValue(schema: z.ZodTypeAny, value: unknown): unknown {
  const inner = unwrapSchema(schema);
  if (inner instanceof z.ZodArray) {
    const items = Array.isArray(value) ? value : [value];
    return items.map((item) => coerceScalar(inner.element as z.ZodTypeAny, item));
  }
  if (Array.isArray(value)) {
    if (inner instanceof z.ZodString) {
      return value.join(' ');
    }
    return value.length === 0 ? undefined : coerceScalar(inner, value[0]);
  }
  return coerceScalar(inner, value);
}
