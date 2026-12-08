import { z } from 'zod';

import {
  commandCliName,
  commandMcpName,
  type CommandDefinition,
  type CommandExample,
} from './command.js';
import { messages, type GroupId, type Lang } from './messages.js';
import type { CommandRegistry } from './registry.js';

interface ExtraCommand {
  readonly group: GroupId;
  readonly name: string;
  readonly summary: Readonly<Record<Lang, string>>;
}

/** Commands outside the shared registry that still belong in the top-level help. */
const EXTRA_COMMANDS: readonly ExtraCommand[] = [
  {
    group: 'document',
    name: 'new',
    summary: {
      en: 'create a new empty package',
      ru: 'создать новый пустой пакет',
    },
  },
  {
    group: 'files',
    name: 'pack',
    summary: {
      en: 'build a package from an unlocked directory',
      ru: 'собрать пакет из распакованного каталога',
    },
  },
  {
    group: 'files',
    name: 'unpack',
    summary: {
      en: 'unpack every archive entry, including unknown ones',
      ru: 'распаковать все записи архива, включая неизвестные',
    },
  },
  {
    group: 'files',
    name: 'export-json',
    summary: {
      en: 'export the package model as JSON',
      ru: 'экспортировать модель пакета в JSON',
    },
  },
  {
    group: 'files',
    name: 'import-json',
    summary: {
      en: 'import a JSON export into a package',
      ru: 'импортировать JSON-экспорт в пакет',
    },
  },
  {
    group: 'advanced',
    name: 'op',
    summary: {
      en: 'apply one raw operation or an atomic array',
      ru: 'применить одну операцию или атомарный массив',
    },
  },
  {
    group: 'advanced',
    name: 'ops',
    summary: {
      en: 'list raw operations with JSON Schema parameters',
      ru: 'список операций и схем их параметров',
    },
  },
  {
    group: 'advanced',
    name: 'mcp',
    summary: {
      en: 'run the MCP server over stdio',
      ru: 'запустить MCP-сервер через stdio',
    },
  },
  {
    group: 'advanced',
    name: 'serve',
    summary: {
      en: 'run the local bridge server',
      ru: 'запустить локальный bridge-сервер',
    },
  },
];

const GROUP_ORDER: readonly GroupId[] = [
  'document',
  'read',
  'structure',
  'question',
  'package',
  'media',
  'history',
  'batch',
  'files',
  'advanced',
];

const GROUP_BY_COMMAND: Readonly<Record<string, GroupId>> = {
  info: 'document',
  stats: 'document',
  validate: 'document',
  guide: 'document',
  help: 'document',
  save: 'document',
  tree: 'read',
  show: 'read',
  search: 'read',
  'media list': 'read',
  'media get': 'read',
  history: 'history',
  undo: 'history',
  redo: 'history',
  revert: 'history',
  apply: 'batch',
};

/** Group a command appears under in `siqraft --help`. */
export function commandGroup(definition: CommandDefinition<unknown>): GroupId {
  const name = commandCliName(definition);
  const fixed = GROUP_BY_COMMAND[name];
  if (fixed !== undefined) {
    return fixed;
  }
  const noun = definition.name[0];
  switch (noun) {
    case 'round':
    case 'theme':
      return 'structure';
    case 'question':
      return 'question';
    case 'package':
      return 'package';
    case 'media':
      return 'media';
    default:
      return 'advanced';
  }
}

interface HelpEntry {
  readonly name: string;
  readonly summary: string;
}

function registryEntries(registry: CommandRegistry, lang: Lang): Map<GroupId, HelpEntry[]> {
  const groups = new Map<GroupId, HelpEntry[]>();
  for (const definition of registry.list()) {
    const group = commandGroup(definition);
    const entries = groups.get(group) ?? [];
    entries.push({ name: commandCliName(definition), summary: definition.summary });
    groups.set(group, entries);
  }
  for (const extra of EXTRA_COMMANDS) {
    const entries = groups.get(extra.group) ?? [];
    entries.push({ name: extra.name, summary: extra.summary[lang] });
    groups.set(extra.group, entries);
  }
  return groups;
}

/** `siqraft --help` and `siqraft help`: commands grouped by what they work on. */
export function topLevelHelpText(registry: CommandRegistry, lang: Lang): string {
  const m = messages(lang);
  const groups = registryEntries(registry, lang);
  const lines = [m.help.title, '', m.help.intro, '', m.help.start, ''];

  for (const group of GROUP_ORDER) {
    const entries = groups.get(group);
    if (entries === undefined || entries.length === 0) {
      continue;
    }
    lines.push(`# ${m.groups[group]}`);
    const width = Math.max(...entries.map((entry) => entry.name.length));
    for (const entry of entries) {
      lines.push(`  ${entry.name.padEnd(width)}  ${entry.summary}`);
    }
    lines.push('');
  }

  lines.push(m.help.globalOptions);
  lines.push(`  --file <path>   ${m.help.flags.file}`);
  lines.push(`  --json          ${m.help.flags.json}`);
  lines.push(`  --lang <lang>   ${m.help.flags.lang}`);
  lines.push(`  --compact       ${m.help.flags.compact}`);
  lines.push(`  --quiet         ${m.help.flags.quiet}`);
  lines.push(`  --dry-run       ${m.help.flags.dryRun}`);
  lines.push(`  --strict        ${m.help.flags.strict}`);
  lines.push(`  --debug         ${m.help.flags.debug}`);
  lines.push('');
  lines.push(m.help.helpHint);
  return lines.join('\n');
}

function unwrap(schema: z.ZodTypeAny): z.ZodTypeAny {
  if (
    schema instanceof z.ZodOptional ||
    schema instanceof z.ZodNullable ||
    schema instanceof z.ZodDefault
  ) {
    return unwrap(schema.unwrap() as z.ZodTypeAny);
  }
  return schema;
}

function enumValues(schema: z.ZodTypeAny): string[] | undefined {
  const inner = unwrap(schema);
  if (inner instanceof z.ZodEnum) {
    return inner.options.map(String);
  }
  if (inner instanceof z.ZodLiteral) {
    return [String(inner.value)];
  }
  if (inner instanceof z.ZodUnion) {
    const values = inner.options.flatMap((option) => enumValues(option as z.ZodTypeAny) ?? []);
    return values.length === 0 ? undefined : values;
  }
  return undefined;
}

interface NumberCheck {
  readonly _zod?: {
    readonly def?: {
      readonly check?: string;
      readonly value?: number;
    };
  };
}

interface NumberChecks {
  readonly _zod?: {
    readonly def?: {
      readonly checks?: readonly NumberCheck[];
    };
  };
}

/** Explicit `.min()`/`.max()` bounds; unconstrained numbers report safe-int limits. */
function numberBounds(schema: z.ZodTypeAny): { min?: number; max?: number } {
  const checks = (schema as unknown as NumberChecks)._zod?.def?.checks ?? [];
  let min: number | undefined;
  let max: number | undefined;
  for (const check of checks) {
    const def = check._zod?.def;
    if (def?.check === 'greater_than' || def?.check === 'min_number') {
      min = def.value;
    }
    if (def?.check === 'less_than' || def?.check === 'max_number') {
      max = def.value;
    }
  }
  return {
    ...(min === undefined ? {} : { min }),
    ...(max === undefined ? {} : { max }),
  };
}

function typeLabel(schema: z.ZodTypeAny | undefined, lang: Lang): string {
  if (schema === undefined) {
    return '';
  }
  const values = enumValues(schema);
  if (values !== undefined) {
    return values.join('|');
  }
  const inner = unwrap(schema);
  if (inner instanceof z.ZodNumber) {
    const bounds = numberBounds(inner);
    if (bounds.min !== undefined && bounds.max !== undefined) {
      return `number ${String(bounds.min)}..${String(bounds.max)}`;
    }
    if (bounds.min !== undefined) {
      return `number >= ${String(bounds.min)}`;
    }
    if (bounds.max !== undefined) {
      return `number <= ${String(bounds.max)}`;
    }
    return lang === 'ru' ? 'число' : 'number';
  }
  if (inner instanceof z.ZodBoolean) {
    return 'true|false';
  }
  if (inner instanceof z.ZodArray) {
    const item = typeLabel(inner.element as z.ZodTypeAny, lang) || 'value';
    return `${item}...`;
  }
  if (inner instanceof z.ZodString) {
    return lang === 'ru' ? 'текст' : 'text';
  }
  return lang === 'ru' ? 'значение' : 'value';
}

function fieldSchema(
  definition: CommandDefinition<unknown>,
  key: string,
): z.ZodTypeAny | undefined {
  if (!(definition.params instanceof z.ZodObject)) {
    return undefined;
  }
  return (definition.params.shape as Record<string, z.ZodTypeAny>)[key];
}

function positionalSpec(key: string, required: boolean, variadic: boolean): string {
  const name = `${key}${variadic ? '...' : ''}`;
  return required ? `<${name}>` : `[${name}]`;
}

function exampleLines(example: CommandExample, lang: Lang): string[] {
  const m = messages(lang);
  const suffix =
    example.expectError === undefined ? '' : ` (${m.help.expectedError(example.expectError)})`;
  return [`  ${example.cli}`, `    ${example.description}${suffix}`];
}

/** `siqraft help <command>`: usage, typed parameters with allowed values, examples. */
export function commandHelpText(definition: CommandDefinition<unknown>, lang: Lang): string {
  const m = messages(lang);
  const positionals = definition.cli?.positionals ?? [];
  const options = definition.cli?.options ?? [];

  const argumentSpec = positionals.map((positional) =>
    positionalSpec(positional.key, positional.required === true, positional.variadic === true),
  );
  const optionSpec = options.length === 0 ? '' : '[options]';
  const usage = ['siqraft', ...definition.name, ...argumentSpec, optionSpec]
    .filter((part) => part !== '')
    .join(' ');

  const lines = [
    `${commandCliName(definition)} — ${definition.summary}`,
    '',
    `${m.help.usage} ${usage}`,
    `${m.help.mcp} ${commandMcpName(definition)}`,
    m.help.mutates(definition.mutates),
    m.help.requiresTarget(definition.requiresTarget !== false),
  ];

  if (positionals.length > 0) {
    lines.push('', m.help.arguments);
    for (const positional of positionals) {
      const type = typeLabel(fieldSchema(definition, positional.key), lang);
      const spec = positionalSpec(
        positional.key,
        positional.required === true,
        positional.variadic === true,
      );
      lines.push(`  ${spec.padEnd(16)} ${type.padEnd(12)} ${positional.description}`.trimEnd());
    }
  }

  if (options.length > 0) {
    lines.push('', m.help.options);
    for (const option of options) {
      const type = typeLabel(fieldSchema(definition, option.key), lang);
      lines.push(`  ${option.flags.padEnd(28)} ${type.padEnd(12)} ${option.description}`.trimEnd());
    }
  }

  lines.push('', m.help.examples);
  for (const example of definition.examples) {
    lines.push(...exampleLines(example, lang));
  }
  return lines.join('\n');
}

export function commandSchema(definition: CommandDefinition<unknown>): unknown {
  return {
    name: commandCliName(definition),
    mcp: commandMcpName(definition),
    summary: definition.summary,
    mutates: definition.mutates,
    liveOnly: definition.liveOnly === true,
    fileOnly: definition.fileOnly === true,
    params: z.toJSONSchema(definition.params, { unrepresentable: 'any' }),
    examples: definition.examples,
  };
}

export function helpJson(registry: CommandRegistry): unknown {
  return { commands: registry.list().map(commandSchema) };
}
