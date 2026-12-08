import { FileBackend, commandRegistry, type CommandDefinition } from '@siqraft/commands';
import type { Command } from 'commander';

import { CommandError } from '@siqraft/commands';

import { CliError } from './errors.js';
import type { GlobalOptions } from './output.js';
import {
  missingArgument,
  outputResult,
  parseDepth,
  parseLimit,
  parseSearchFields,
  tooManyArguments,
} from './registry-output.js';

interface GlobalOptionsWithCategory {
  readonly category?: string;
  readonly json?: boolean;
  readonly debug?: boolean;
  readonly file?: string;
  readonly lang?: string;
  readonly dryRun?: boolean;
  readonly strict?: boolean;
}

/** Global flags from docs/cli.md, available on the program and every command. */
export function addGlobalOptions(command: Command): Command {
  return command
    .option('--file <path>', 'package .siq file')
    .option('--json', 'print the raw result as JSON')
    .option('--lang <lang>', 'message language: ru or en')
    .option('--dry-run', 'apply in memory and do not write the file')
    .option('--strict', 'do not write when validation finds errors')
    .option('--debug', 'print a stack trace on failure');
}

function optionsOf(command: Command): GlobalOptionsWithCategory {
  return command.optsWithGlobals<GlobalOptionsWithCategory>();
}

/** Target selection from the table in docs/cli.md. */
function openBackend(command: Command, legacyFile?: string): FileBackend {
  const options = optionsOf(command);
  const live = process.env['SIQRAFT_LIVE'];
  const file = options.file ?? legacyFile ?? process.env['SIQRAFT_FILE'];

  if (live !== undefined && live !== '') {
    if (file !== undefined) {
      throw new CommandError('target.ambiguous', 'A live document and a file are both selected.', {
        hint: 'Unset SIQRAFT_LIVE or drop --file/SIQRAFT_FILE.',
        see: 'siqraft help',
      });
    }
    throw new CommandError('command.notImplemented', 'The live backend is not available yet.', {
      hint: 'Live sessions arrive in K06; pass --file <path> for now.',
      see: 'siqraft help',
    });
  }

  if (file === undefined) {
    throw missingArgument('file');
  }

  return FileBackend.open({
    file,
    ...(options.strict === true ? { strict: true } : {}),
    ...(options.dryRun === true ? { dryRun: true } : {}),
  });
}

async function execute(
  definition: CommandDefinition<unknown>,
  command: Command,
  params: unknown,
  legacyFile?: string,
): Promise<void> {
  const options = optionsOf(command);
  const backend =
    definition.requiresTarget === false ? undefined : openBackend(command, legacyFile);
  const result = await commandRegistry.run(definition, backend, params);
  const outputOptions: GlobalOptions = {
    json: options.json === true,
    debug: options.debug === true,
    ...(options.lang === undefined ? {} : { lang: options.lang }),
    ...(options.file === undefined ? {} : { file: options.file }),
    ...(options.dryRun === true ? { dryRun: true } : {}),
    ...(options.strict === true ? { strict: true } : {}),
  };
  process.exitCode = outputResult(definition, result, outputOptions);
}

function definition(id: string): CommandDefinition<unknown> {
  const found = commandRegistry.get(id);
  if (found === undefined) {
    throw new Error(`Missing command definition: ${id}`);
  }
  return found;
}

/**
 * Registers the single-word commands from the registry. `media` is a dispatcher
 * because the legacy `media <file>` alias shares its name with `media list`.
 */
export function addRegistryCommands(program: Command): void {
  addFileCommand(program, 'info');
  addFileCommand(program, 'stats');
  addTreeCommand(program);
  addShowCommand(program);
  addSearchCommand(program);
  addValidateCommand(program);
  addMediaCommand(program);
  addGuideCommand(program);
  addHelpCommand(program);
}

function addFileCommand(program: Command, id: string): void {
  const def = definition(id);
  addGlobalOptions(
    program
      .command(id)
      .description(def.summary)
      .argument('[file]', 'input .siq path (legacy positional form)'),
  ).action(async (file: string | undefined, _options: unknown, command: Command) => {
    await execute(def, command, {}, file);
  });
}

function addTreeCommand(program: Command): void {
  const def = definition('tree');
  addGlobalOptions(
    program
      .command('tree')
      .description(def.summary)
      .argument('[file]', 'input .siq path (legacy positional form)')
      .option('--under <ref>', 'subtree root path or #id')
      .option('--depth <level>', 'tree depth: 1, 2 or 3'),
  ).action(
    async (
      file: string | undefined,
      options: GlobalOptionsWithCategory & { under?: string; depth?: string },
      command: Command,
    ) => {
      const depth = parseDepth(options.depth);
      await execute(
        def,
        command,
        {
          ...(options.under === undefined ? {} : { under: options.under }),
          ...(depth === undefined ? {} : { depth }),
        },
        file,
      );
    },
  );
}

function addShowCommand(program: Command): void {
  const def = definition('show');
  addGlobalOptions(
    program
      .command('show')
      .description(def.summary)
      .argument('[args...]', 'legacy: <file> <ref>; new: <ref> with --file'),
  ).action(async (args: string[], _options: unknown, command: Command) => {
    if (args.length === 0) {
      throw missingArgument('ref');
    }
    if (args.length > 2) {
      throw tooManyArguments(args);
    }
    const legacyFile = args.length === 2 ? args[0] : undefined;
    const ref = args.length === 2 ? args[1] : args[0];
    await execute(def, command, { ref }, legacyFile);
  });
}

function addSearchCommand(program: Command): void {
  const def = definition('search');
  addGlobalOptions(
    program
      .command('search')
      .description(def.summary)
      .argument('[args...]', 'legacy: <file> <text>; new: <text> with --file')
      .option('--in <fields>', 'comma-separated fields: question, answer, theme, comment')
      .option('--limit <n>', 'maximum number of matches'),
  ).action(
    async (
      args: string[],
      options: GlobalOptionsWithCategory & { in?: string; limit?: string },
      command: Command,
    ) => {
      if (args.length === 0) {
        throw missingArgument('text');
      }
      if (args.length > 2) {
        throw tooManyArguments(args);
      }
      const legacyFile = args.length === 2 ? args[0] : undefined;
      const text = args.length === 2 ? args[1] : args[0];
      const fields = parseSearchFields(options.in);
      const limit = parseLimit(options.limit);
      await execute(
        def,
        command,
        {
          text,
          ...(fields === undefined ? {} : { in: fields }),
          ...(limit === undefined ? {} : { limit }),
        },
        legacyFile,
      );
    },
  );
}

function addValidateCommand(program: Command): void {
  const def = definition('validate');
  addGlobalOptions(
    program
      .command('validate')
      .description(def.summary)
      .argument('[file]', 'input .siq path (legacy positional form)')
      .option('--level <severity>', 'error or warning (default: both)'),
  ).action(
    async (
      file: string | undefined,
      options: GlobalOptionsWithCategory & { level?: string },
      command: Command,
    ) => {
      if (options.level !== undefined && options.level !== 'error' && options.level !== 'warning') {
        throw new CliError('args.level', `Unsupported level: ${options.level}`, 2);
      }
      await execute(
        def,
        command,
        options.level === undefined ? {} : { level: options.level },
        file,
      );
    },
  );
}

function addMediaCommand(program: Command): void {
  const def = definition('media list');
  addGlobalOptions(
    program
      .command('media')
      .description('List media files; `media list` is the noun/verb form.')
      .argument('[args...]', 'legacy: <file>; new: list with --file')
      .option('--category <name>', 'Images, Audio, Video or Html'),
  ).action(async (args: string[], options: GlobalOptionsWithCategory, command: Command) => {
    if (args[0] === 'get') {
      throw new CommandError('command.notImplemented', 'media get is not available yet.', {
        hint: 'Binary media download arrives in K04.',
        see: 'siqraft help media',
      });
    }
    if (args[0] === 'list') {
      if (args.length > 1) {
        throw tooManyArguments(args.slice(1));
      }
      await execute(
        def,
        command,
        options.category === undefined ? {} : { category: options.category },
      );
      return;
    }
    if (args.length > 1) {
      throw tooManyArguments(args);
    }
    await execute(
      def,
      command,
      options.category === undefined ? {} : { category: options.category },
      args[0],
    );
  });
}

function addGuideCommand(program: Command): void {
  const def = definition('guide');
  addGlobalOptions(program.command('guide').description(def.summary)).action(
    async (_options: unknown, command: Command) => {
      await execute(def, command, {});
    },
  );
}

function addHelpCommand(program: Command): void {
  const def = definition('help');
  addGlobalOptions(
    program
      .command('help')
      .description(def.summary)
      .argument('[command...]', 'command name, for example `media list`'),
  ).action(async (parts: string[], _options: unknown, command: Command) => {
    const name = parts.join(' ').trim();
    await execute(def, command, name === '' ? {} : { command: name });
  });
}
