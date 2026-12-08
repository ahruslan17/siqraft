import { readFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';

import { messagesEn, validate } from '@siqraft/core';
import { Command, CommanderError } from 'commander';

import {
  commandRegistry,
  messages,
  topLevelHelpText,
  type CommandRegistry,
} from '@siqraft/commands';

import { CliError, errorInfo, type ExitCode } from './errors.js';
import { packPackage, unpackPackage } from './folder.js';
import { formatIssues } from './format.js';
import { exportPackageJson, importPackageJson } from './json-package.js';
import { readOpCalls } from './ops-input.js';
import { formatOps, listOps } from './ops-list.js';
import { applyOpCalls } from './ops-transport.js';
import { createPackage, loadPackage, writePackageFile } from './package-file.js';
import { resolveLang, setJsonCompact, writeJson, writeText, type OutputOptions } from './output.js';
import { addGlobalOptions, addRegistryCommands, rewriteLegacyArgv } from './registry-commands.js';
import { createServeCommand } from './serve.js';

interface NewOptions extends OutputOptions {
  readonly name?: string;
  readonly force?: boolean;
  readonly overwrite?: boolean;
}

interface OpOptions extends OutputOptions {
  readonly ops: string;
  readonly out?: string;
  readonly force?: boolean;
  readonly dryRun?: boolean;
}

interface ExportOptions extends OutputOptions {
  readonly out?: string;
}

interface McpOptions {
  readonly file?: string;
  readonly create?: boolean;
  readonly live?: string;
  readonly token?: string;
}

async function handle(
  options: OutputOptions,
  run: () => ExitCode | Promise<ExitCode>,
): Promise<void> {
  try {
    process.exitCode = await run();
  } catch (error) {
    process.exitCode = reportError(error, options);
  }
}

function reportError(error: unknown, options: OutputOptions): ExitCode {
  const info = errorInfo(error);
  if (options.json === true) {
    writeJson({
      error: {
        code: info.code,
        message: info.message,
        ...(info.hint === undefined ? {} : { hint: info.hint }),
        ...(info.see === undefined ? {} : { see: info.see }),
      },
    });
  } else {
    process.stderr.write(`siqraft: ${info.message}\n`);
    if (info.hint !== undefined) {
      process.stderr.write(`hint: ${info.hint}\n`);
    }
    if (info.see !== undefined) {
      process.stderr.write(`see: ${info.see}\n`);
    }
  }
  if (options.debug === true && error instanceof Error && error.stack !== undefined) {
    process.stderr.write(`${error.stack}\n`);
  }
  return info.exitCode;
}

function packageVersion(): string {
  try {
    const raw = readFileSync(new URL('../package.json', import.meta.url), 'utf8');
    const value: unknown = JSON.parse(raw);
    if (
      typeof value === 'object' &&
      value !== null &&
      'version' in value &&
      typeof value.version === 'string'
    ) {
      return value.version;
    }
  } catch {
    // A missing or malformed package.json must not break --version.
  }
  return '0.0.0';
}

function addOutputOptions(command: Command): Command {
  return command
    .option('--json', 'machine-readable output (stable schema)')
    .option('--debug', 'print a stack trace on failure');
}

function cmdNew(file: string, options: NewOptions): ExitCode {
  const defaultName = basename(file).replace(/\.siq$/iu, '') || 'package';
  const name = options.name ?? defaultName;
  createPackage(file, name, { force: options.force === true || options.overwrite === true });
  const absolute = resolve(file);

  if (options.json === true) {
    writeJson({ ok: true, path: absolute, name });
  } else if (options.quiet !== true) {
    writeText(messages(resolveLang(options.lang)).cli.created(absolute));
  }
  return 0;
}

function cmdOp(file: string, options: OpOptions): ExitCode {
  const loaded = loadPackage(file);
  const calls = readOpCalls(options.ops);
  const applied = applyOpCalls(loaded.pkg, calls, { baseDir: process.cwd() });
  const issues = validate(applied.pkg, { packageBytes: loaded.bytes.byteLength });
  const hasErrors = issues.some((issue) => issue.severity === 'error');
  const blocked = hasErrors && options.force !== true;
  const dryRun = options.dryRun === true;
  const output = options.out ?? file;

  if (!blocked && !dryRun) {
    writePackageFile(output, applied.pkg);
  }

  const lang = resolveLang(options.lang);
  if (options.json === true) {
    writeJson({ ok: !blocked, results: applied.results, issues });
  } else if (options.quiet === true) {
    // Quiet mutations: exit code only; errors still reach stderr.
  } else {
    if (issues.length > 0) {
      writeText(formatIssues(issues, messagesEn, lang));
    }
    const m = messages(lang);
    writeText(blocked || dryRun ? m.cli.notWritten(output) : m.cli.saved(output));
  }

  return blocked ? 1 : 0;
}

function cmdOps(options: OutputOptions): ExitCode {
  const ops = listOps();
  if (options.json === true) {
    writeJson(ops);
  } else {
    writeText(formatOps(ops));
  }
  return 0;
}

function cmdPack(directory: string, file: string, options: OutputOptions): ExitCode {
  const result = packPackage(directory, file);
  if (options.json === true) {
    writeJson({ ok: true, path: file, entries: result.entries });
  } else {
    writeText(messages(resolveLang(options.lang)).cli.packed(file));
  }
  return 0;
}

function cmdUnpack(file: string, directory: string, options: OutputOptions): ExitCode {
  const result = unpackPackage(file, directory);
  if (options.json === true) {
    writeJson({ ok: true, path: directory, entries: result.entries });
  } else {
    writeText(messages(resolveLang(options.lang)).cli.unpacked(file, directory));
  }
  return 0;
}

function defaultJsonPath(file: string): string {
  return `${file.replace(/\.siq$/iu, '')}.json`;
}

function cmdExport(file: string, options: ExportOptions): ExitCode {
  const jsonFile = options.out ?? defaultJsonPath(file);
  const result = exportPackageJson(file, jsonFile);
  if (options.json === true) {
    writeJson({ ok: true, path: jsonFile, media: result.media });
  } else {
    writeText(messages(resolveLang(options.lang)).cli.exported(file, jsonFile));
  }
  return 0;
}

function cmdImport(jsonFile: string, file: string, options: OutputOptions): ExitCode {
  const result = importPackageJson(jsonFile, file);
  if (options.json === true) {
    writeJson({ ok: true, path: file, name: result.name, media: result.media });
  } else {
    writeText(messages(resolveLang(options.lang)).cli.imported(jsonFile, file));
  }
  return 0;
}

export function createProgram(registry: CommandRegistry = commandRegistry): Command {
  const program = new Command();

  program
    .name('siqraft')
    .description(
      'Edit, validate and read SIGame .siq packages: rounds, themes, questions, media and metadata.',
    )
    .version(packageVersion(), '-V, --version', 'print the version')
    .showHelpAfterError(false)
    .addHelpCommand(false);

  addGlobalOptions(program);

  addRegistryCommands(program, registry);

  addOutputOptions(
    program
      .command('new')
      .description('create a new empty package')
      .argument('<file>', 'output .siq path')
      .option('--name <name>', 'package name (defaults to the file name)')
      .option('--overwrite', 'overwrite an existing file')
      .option('--force', 'alias for --overwrite'),
  ).action((file: string, _options: NewOptions, command: Command) => {
    const options = command.optsWithGlobals<NewOptions>();
    void handle(options, () => cmdNew(file, options));
  });

  program.addCommand(createServeCommand());

  addOutputOptions(
    program
      .command('op')
      .description('apply one operation or an atomic array of operations')
      .argument('<file>', 'input .siq path')
      .requiredOption('--ops <source>', 'JSON, @file or - for stdin')
      .option('--out <file>', 'output .siq path (defaults to the input file)')
      .option('--force', 'write even when validation finds errors'),
  ).action((file: string, _options: OpOptions, command: Command) => {
    const options = command.optsWithGlobals<OpOptions>();
    void handle(options, () => cmdOp(file, options));
  });

  addOutputOptions(
    program.command('ops').description('list operations with JSON Schema parameters'),
  ).action((_options: OutputOptions, command: Command) => {
    const options = command.optsWithGlobals<OutputOptions>();
    void handle(options, () => cmdOps(options));
  });

  addOutputOptions(
    program
      .command('pack')
      .description('build a package from an unpacked directory')
      .argument('<dir>', 'directory with content.xml and media folders')
      .argument('<out.siq>', 'output .siq path'),
  ).action((directory: string, file: string, _options: OutputOptions, command: Command) => {
    const options = command.optsWithGlobals<OutputOptions>();
    void handle(options, () => cmdPack(directory, file, options));
  });

  addOutputOptions(
    program
      .command('unpack')
      .description('unpack every archive entry, including unknown ones')
      .argument('<file>', 'input .siq path')
      .argument('<dir>', 'target directory'),
  ).action((file: string, directory: string, _options: OutputOptions, command: Command) => {
    const options = command.optsWithGlobals<OutputOptions>();
    void handle(options, () => cmdUnpack(file, directory, options));
  });

  addOutputOptions(
    program
      .command('export-json')
      .description('export the package model and media paths as JSON')
      .argument('<file>', 'input .siq path')
      .option('--out <file>', 'output JSON path'),
  ).action((file: string, _options: ExportOptions, command: Command) => {
    const options = command.optsWithGlobals<ExportOptions>();
    void handle(options, () => cmdExport(file, options));
  });

  addOutputOptions(
    program
      .command('import-json')
      .description('import the JSON export into a package')
      .argument('<json>', 'input JSON path')
      .argument('<out.siq>', 'output .siq path'),
  ).action((jsonFile: string, file: string, _options: OutputOptions, command: Command) => {
    const options = command.optsWithGlobals<OutputOptions>();
    void handle(options, () => cmdImport(jsonFile, file, options));
  });

  program
    .command('mcp')
    .description('run the MCP server over stdio')
    .option('--file <path>', 'package to open')
    .option('--create', 'create an empty package when the file is missing')
    .option('--live <endpoint>', 'attach to a running server through its local bridge')
    .option('--token <token>', 'one-time token issued by the server bridge')
    .action(async (_options: McpOptions, command: Command) => {
      const options = command.optsWithGlobals<McpOptions>();
      if (options.live !== undefined) {
        if (options.token === undefined) {
          throw new CliError('args.token', 'Missing required option --token with --live', 2);
        }
        if (options.file !== undefined || options.create === true) {
          throw new CliError(
            'args.mode',
            'Use either --file/--create or --live/--token, not both',
            2,
          );
        }
        // Loaded on demand: the MCP SDK is only needed by this command.
        const { serveLiveMcp } = await import('@siqraft/mcp');
        await serveLiveMcp({ endpoint: options.live, token: options.token });
        return;
      }

      if (options.file === undefined) {
        throw new CliError('args.file', 'Missing required option --file or --live', 2);
      }
      const { serveFileMcp } = await import('@siqraft/mcp');
      await serveFileMcp({ file: options.file, create: options.create === true });
    });

  return program;
}

/** Applies exitOverride and silences stderr output on every subcommand. */
function configureExit(command: Command): void {
  command.exitOverride();
  command.configureOutput({ writeErr: () => {} });
  for (const child of command.commands) {
    configureExit(child);
  }
}

const GLOBAL_VALUE_FLAGS: ReadonlySet<string> = new Set([
  '--file',
  '--lang',
  '--ops',
  '--out',
  '--name',
  '--token',
  '--live',
  '--as',
]);

function optionValue(argv: readonly string[], flag: string): string | undefined {
  const index = argv.indexOf(flag);
  return index === -1 ? undefined : argv[index + 1];
}

/** True when `--help` appears without any command token before it. */
function isTopLevelHelp(args: readonly string[]): boolean {
  if (!args.includes('--help') && !args.includes('-h')) {
    return false;
  }
  for (let index = 0; index < args.length; index += 1) {
    const token = args[index] ?? '';
    if (token === '--help' || token === '-h') {
      return true;
    }
    if (token.startsWith('-')) {
      if (GLOBAL_VALUE_FLAGS.has(token)) {
        index += 1;
      }
      continue;
    }
    return false;
  }
  return false;
}

/** Runs the CLI and returns the INV-C1 exit code. */
export async function runCli(
  argv: readonly string[],
  registry: CommandRegistry = commandRegistry,
): Promise<ExitCode> {
  setJsonCompact(argv.includes('--compact'));

  if (isTopLevelHelp(argv.slice(2))) {
    const lang = resolveLang(optionValue(argv, '--lang'));
    writeText(topLevelHelpText(registry, lang));
    return 0;
  }

  const program = createProgram(registry);
  const normalized = rewriteLegacyArgv(argv, registry);
  const wantsJson = argv.includes('--json');
  const wantsDebug = argv.includes('--debug');

  configureExit(program);

  try {
    await program.parseAsync(normalized, { from: 'node' });
    return (process.exitCode as ExitCode | undefined) ?? 0;
  } catch (error) {
    if (error instanceof CommanderError) {
      if (error.exitCode === 0) {
        return 0;
      }
      if (error.code === 'commander.help') {
        program.outputHelp();
        return 2;
      }
      const message = error.message.replace(/^error:\s*/u, '');
      if (wantsJson) {
        writeJson({ error: { code: `args.${error.code}`, message } });
      } else {
        process.stderr.write(`siqraft: ${message}\n`);
      }
      if (wantsDebug && error.stack !== undefined) {
        process.stderr.write(`${error.stack}\n`);
      }
      return 2;
    }

    return reportError(error, { json: wantsJson, debug: wantsDebug });
  }
}
