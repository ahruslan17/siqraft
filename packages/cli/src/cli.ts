import { readFileSync } from 'node:fs';
import { basename } from 'node:path';

import {
  coreQueries,
  messagesEn,
  messagesRu,
  validate,
  type MediaListItem,
  type NodeGetResult,
  type PackageInfoResult,
  type SearchMatch,
  type StatsResult,
  type TreeDepth,
  type TreeNode,
} from '@siqraft/core';
import { Command, CommanderError } from 'commander';

import { CliError, errorInfo, type ExitCode } from './errors.js';
import { packPackage, unpackPackage } from './folder.js';
import {
  formatInfo,
  formatIssues,
  formatMedia,
  formatNodeGet,
  formatSearch,
  formatStats,
  formatTree,
} from './format.js';
import { exportPackageJson, importPackageJson } from './json-package.js';
import { readOpCalls } from './ops-input.js';
import { formatOps, listOps } from './ops-list.js';
import { applyOpCalls } from './ops-transport.js';
import { createPackage, loadPackage, splitWarnings, writePackageFile } from './package-file.js';
import { createServeCommand } from './serve.js';

interface OutputOptions {
  readonly json?: boolean;
  readonly debug?: boolean;
}

interface TreeOptions extends OutputOptions {
  readonly depth?: string;
}

interface ValidateOptions extends OutputOptions {
  readonly lang?: string;
}

interface NewOptions extends OutputOptions {
  readonly name?: string;
  readonly force?: boolean;
}

interface OpOptions extends OutputOptions {
  readonly ops: string;
  readonly out?: string;
  readonly force?: boolean;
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

function writeText(text: string): void {
  process.stdout.write(`${text}\n`);
}

function writeJson(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

function handle(options: OutputOptions, run: () => ExitCode): void {
  try {
    process.exitCode = run();
  } catch (error) {
    const info = errorInfo(error);
    if (options.json === true) {
      writeJson({ ok: false, error: { code: info.code, message: info.message } });
    } else {
      process.stderr.write(`siqraft: ${info.message}\n`);
    }
    if (options.debug === true && error instanceof Error && error.stack !== undefined) {
      process.stderr.write(`${error.stack}\n`);
    }
    process.exitCode = info.exitCode;
  }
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

function resolveLang(explicit: string | undefined): 'ru' | 'en' {
  if (explicit === 'ru' || explicit === 'en') {
    return explicit;
  }
  if (explicit !== undefined) {
    throw new CliError('args.lang', `Unsupported language: ${explicit}`, 2);
  }
  return (process.env['LANG'] ?? '').toLowerCase().startsWith('ru') ? 'ru' : 'en';
}

function addOutputOptions(command: Command): Command {
  return command
    .option('--json', 'print the raw query result as JSON')
    .option('--debug', 'print a stack trace on failure');
}

function cmdInfo(file: string, json: boolean): ExitCode {
  const loaded = loadPackage(file);
  const result = coreQueries.run(loaded.pkg, {
    query: 'package.info',
    params: {},
  }) as PackageInfoResult;

  if (json) {
    writeJson(result);
  } else {
    writeText(formatInfo(result));
  }
  return 0;
}

function parseDepth(value: string | undefined): TreeDepth {
  if (value === undefined) {
    return 3;
  }
  const parsed = Number(value);
  if (parsed !== 1 && parsed !== 2 && parsed !== 3) {
    throw new CliError('args.depth', `Unsupported depth: ${value}`, 2);
  }
  return parsed;
}

function cmdTree(file: string, options: TreeOptions): ExitCode {
  const loaded = loadPackage(file);
  const tree = coreQueries.run(loaded.pkg, {
    query: 'tree',
    params: { depth: parseDepth(options.depth) },
  }) as TreeNode;

  if (options.json === true) {
    writeJson(tree);
  } else {
    writeText(formatTree(tree));
  }
  return 0;
}

function cmdShow(file: string, path: string, json: boolean): ExitCode {
  const loaded = loadPackage(file);
  const result = coreQueries.run(loaded.pkg, {
    query: 'node.get',
    params: { node: { path } },
  }) as NodeGetResult;

  if (json) {
    writeJson(result);
  } else {
    writeText(formatNodeGet(result));
  }
  return 0;
}

function cmdSearch(file: string, text: string, json: boolean): ExitCode {
  const loaded = loadPackage(file);
  const matches = coreQueries.run(loaded.pkg, {
    query: 'search',
    params: { text },
  }) as SearchMatch[];

  if (json) {
    writeJson(matches);
  } else {
    writeText(formatSearch(matches));
  }
  return 0;
}

function cmdMedia(file: string, json: boolean): ExitCode {
  const loaded = loadPackage(file);
  const items = coreQueries.run(loaded.pkg, {
    query: 'media.list',
    params: {},
  }) as MediaListItem[];

  if (json) {
    writeJson(items);
  } else {
    writeText(formatMedia(items));
  }
  return 0;
}

function cmdStats(file: string, json: boolean): ExitCode {
  const loaded = loadPackage(file);
  const stats = coreQueries.run(loaded.pkg, {
    query: 'stats',
    params: {},
  }) as StatsResult;

  if (json) {
    writeJson(stats);
  } else {
    writeText(formatStats(stats));
  }
  return 0;
}

function cmdValidate(file: string, options: ValidateOptions): ExitCode {
  const loaded = loadPackage(file);
  const { containerWarnings, xmlWarnings } = splitWarnings(loaded.warnings);
  const issues = validate(loaded.pkg, {
    packageBytes: loaded.bytes.byteLength,
    containerWarnings,
    xmlWarnings,
  });
  const lang = resolveLang(options.lang);

  if (options.json === true) {
    writeJson(issues);
  } else {
    const messages = lang === 'ru' ? messagesRu : messagesEn;
    writeText(formatIssues(issues, messages, lang));
  }

  return issues.some((issue) => issue.severity === 'error') ? 1 : 0;
}

function cmdNew(file: string, options: NewOptions): ExitCode {
  const defaultName = basename(file).replace(/\.siq$/iu, '') || 'package';
  const name = options.name ?? defaultName;
  createPackage(file, name, { force: options.force === true });

  if (options.json === true) {
    writeJson({ ok: true, path: file, name });
  } else {
    writeText(`Создан пакет ${file}`);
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
  const output = options.out ?? file;

  if (!blocked) {
    writePackageFile(output, applied.pkg);
  }

  if (options.json === true) {
    writeJson({ ok: !blocked, results: applied.results, issues });
  } else {
    if (issues.length > 0) {
      writeText(formatIssues(issues, messagesEn, 'en'));
    }
    writeText(blocked ? `Файл не изменён: ${output}` : `Сохранено: ${output}`);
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
    writeText(`Собран пакет ${file}`);
  }
  return 0;
}

function cmdUnpack(file: string, directory: string, options: OutputOptions): ExitCode {
  const result = unpackPackage(file, directory);
  if (options.json === true) {
    writeJson({ ok: true, path: directory, entries: result.entries });
  } else {
    writeText(`Распакован ${file} в ${directory}`);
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
    writeText(`Экспортирован ${file} в ${jsonFile}`);
  }
  return 0;
}

function cmdImport(jsonFile: string, file: string, options: OutputOptions): ExitCode {
  const result = importPackageJson(jsonFile, file);
  if (options.json === true) {
    writeJson({ ok: true, path: file, name: result.name, media: result.media });
  } else {
    writeText(`Импортирован ${jsonFile} в ${file}`);
  }
  return 0;
}

export function createProgram(): Command {
  const program = new Command();

  program
    .name('siqraft')
    .description('Read and validate SIGame .siq packages')
    .version(packageVersion(), '-V, --version', 'print the version')
    .showHelpAfterError(false);

  addOutputOptions(
    program
      .command('new')
      .description('create a new empty package')
      .argument('<file>', 'output .siq path')
      .option('--name <name>', 'package name (defaults to the file name)')
      .option('--force', 'overwrite an existing file'),
  ).action((file: string, options: NewOptions) => {
    handle(options, () => cmdNew(file, options));
  });

  addOutputOptions(
    program
      .command('info')
      .description('show package metadata and counts')
      .argument('<file>', 'input .siq path'),
  ).action((file: string, options: OutputOptions) => {
    handle(options, () => cmdInfo(file, options.json === true));
  });

  addOutputOptions(
    program
      .command('tree')
      .description('print the package tree')
      .argument('<file>', 'input .siq path')
      .option('--depth <level>', 'tree depth: 1, 2 or 3'),
  ).action((file: string, options: TreeOptions) => {
    handle(options, () => cmdTree(file, options));
  });

  addOutputOptions(
    program
      .command('show')
      .description('show one node by path')
      .argument('<file>', 'input .siq path')
      .argument('<path>', 'node path, for example r1.t2.q3'),
  ).action((file: string, path: string, options: OutputOptions) => {
    handle(options, () => cmdShow(file, path, options.json === true));
  });

  addOutputOptions(
    program
      .command('search')
      .description('search question texts, answers, theme names and comments')
      .argument('<file>', 'input .siq path')
      .argument('<text>', 'text to search for'),
  ).action((file: string, text: string, options: OutputOptions) => {
    handle(options, () => cmdSearch(file, text, options.json === true));
  });

  addOutputOptions(
    program
      .command('media')
      .description('list package media files')
      .argument('<file>', 'input .siq path'),
  ).action((file: string, options: OutputOptions) => {
    handle(options, () => cmdMedia(file, options.json === true));
  });

  addOutputOptions(
    program
      .command('stats')
      .description('show price, type, media and text statistics')
      .argument('<file>', 'input .siq path'),
  ).action((file: string, options: OutputOptions) => {
    handle(options, () => cmdStats(file, options.json === true));
  });

  addOutputOptions(
    program
      .command('validate')
      .description('validate a package')
      .argument('<file>', 'input .siq path')
      .option('--lang <lang>', 'message language: ru or en'),
  ).action((file: string, options: ValidateOptions) => {
    handle(options, () => cmdValidate(file, options));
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
  ).action((file: string, options: OpOptions) => {
    handle(options, () => cmdOp(file, options));
  });

  addOutputOptions(
    program.command('ops').description('list operations with JSON Schema parameters'),
  ).action((options: OutputOptions) => {
    handle(options, () => cmdOps(options));
  });

  addOutputOptions(
    program
      .command('pack')
      .description('build a package from an unpacked directory')
      .argument('<dir>', 'directory with content.xml and media folders')
      .argument('<out.siq>', 'output .siq path'),
  ).action((directory: string, file: string, options: OutputOptions) => {
    handle(options, () => cmdPack(directory, file, options));
  });

  addOutputOptions(
    program
      .command('unpack')
      .description('unpack every archive entry, including unknown ones')
      .argument('<file>', 'input .siq path')
      .argument('<dir>', 'target directory'),
  ).action((file: string, directory: string, options: OutputOptions) => {
    handle(options, () => cmdUnpack(file, directory, options));
  });

  addOutputOptions(
    program
      .command('export-json')
      .description('export the package model and media paths as JSON')
      .argument('<file>', 'input .siq path')
      .option('--out <file>', 'output JSON path'),
  ).action((file: string, options: ExportOptions) => {
    handle(options, () => cmdExport(file, options));
  });

  addOutputOptions(
    program
      .command('import-json')
      .description('import the JSON export into a package')
      .argument('<json>', 'input JSON path')
      .argument('<out.siq>', 'output .siq path'),
  ).action((jsonFile: string, file: string, options: OutputOptions) => {
    handle(options, () => cmdImport(jsonFile, file, options));
  });

  program
    .command('mcp')
    .description('run the MCP server over stdio')
    .option('--file <path>', 'package to open')
    .option('--create', 'create an empty package when the file is missing')
    .option('--live <endpoint>', 'attach to a running server through its local bridge')
    .option('--token <token>', 'one-time token issued by the server bridge')
    .action(async (options: McpOptions) => {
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

/** Runs the CLI and returns the INV-C1 exit code. */
export async function runCli(argv: readonly string[]): Promise<ExitCode> {
  const program = createProgram();
  const wantsJson = argv.includes('--json');
  const wantsDebug = argv.includes('--debug');

  program.exitOverride();
  program.configureOutput({ writeErr: () => {} });
  for (const command of program.commands) {
    command.exitOverride();
    command.configureOutput({ writeErr: () => {} });
  }

  try {
    await program.parseAsync([...argv], { from: 'node' });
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
        writeJson({ ok: false, error: { code: `args.${error.code}`, message } });
      } else {
        process.stderr.write(`siqraft: ${message}\n`);
      }
      if (wantsDebug && error.stack !== undefined) {
        process.stderr.write(`${error.stack}\n`);
      }
      return 2;
    }

    const info = errorInfo(error);
    if (wantsJson) {
      writeJson({ ok: false, error: { code: info.code, message: info.message } });
    } else {
      process.stderr.write(`siqraft: ${info.message}\n`);
    }
    if (wantsDebug && error instanceof Error && error.stack !== undefined) {
      process.stderr.write(`${error.stack}\n`);
    }
    return info.exitCode;
  }
}
