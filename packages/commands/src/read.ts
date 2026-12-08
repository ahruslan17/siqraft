import {
  MEDIA_CATEGORIES,
  SEARCH_FIELDS,
  type Issue,
  type MediaListItem,
  type NodeGetResult,
  type PackageInfoResult,
  type SearchMatch,
  type StatsResult,
  type TreeNode,
} from '@siqraft/core';
import { z } from 'zod';

import type { CommandBackend } from './backend.js';
import {
  commandCliName,
  commandMcpName,
  defineCommand,
  type CommandDefinition,
} from './command.js';
import { CommandError } from './errors.js';
import type { CommandRegistry } from './registry.js';
import { GUIDE_TEXT } from './guide.js';
import { commandNodeRef } from './target.js';

function requireBackend(backend: CommandBackend | undefined): CommandBackend {
  if (backend === undefined) {
    throw new CommandError('internal', 'This command needs a package target.');
  }
  return backend;
}

const emptyParams = z.strictObject({});

export const infoCommand = defineCommand({
  name: ['info'],
  summary: 'Show package metadata and node/media counts.',
  params: emptyParams,
  examples: [
    {
      cli: 'siqraft info --file pack.siq',
      description: 'Print name, version, counts and media summary.',
    },
    {
      cli: 'siqraft info --file pack.siq --json',
      description: 'Same data as a JSON object.',
    },
  ],
  mutates: false,
  cli: { positionals: [] },
  async run(backendArg): Promise<{ kind: 'read'; data: PackageInfoResult }> {
    const backend = requireBackend(backendArg);
    const data = (await backend.query({
      query: 'package.info',
      params: {},
    })) as PackageInfoResult;
    return { kind: 'read', data };
  },
});

export const statsCommand = defineCommand({
  name: ['stats'],
  summary: 'Show price, question type, media and text statistics.',
  params: emptyParams,
  examples: [
    {
      cli: 'siqraft stats --file pack.siq',
      description: 'Show prices per round, question types and media coverage.',
    },
  ],
  mutates: false,
  cli: { positionals: [] },
  async run(backendArg): Promise<{ kind: 'read'; data: StatsResult }> {
    const backend = requireBackend(backendArg);
    const data = (await backend.query({ query: 'stats', params: {} })) as StatsResult;
    return { kind: 'read', data };
  },
});

const treeParams = z.strictObject({
  under: z.string().min(1).optional(),
  depth: z.number().int().min(1).max(3).optional(),
});

export const treeCommand = defineCommand({
  name: ['tree'],
  summary: 'Print the package tree, or one subtree, up to three levels deep.',
  params: treeParams,
  examples: [
    {
      cli: 'siqraft tree --file pack.siq',
      description: 'Print rounds, themes and questions with paths and prices.',
    },
    {
      cli: 'siqraft tree --file pack.siq --under r1 --depth 2',
      description: 'Show only the first round and its themes.',
    },
  ],
  mutates: false,
  cli: {
    positionals: [],
    options: [
      { key: 'under', flags: '--under <ref>', description: 'subtree root path or #id' },
      { key: 'depth', flags: '--depth <level>', description: 'tree depth: 1, 2 or 3' },
    ],
  },
  async run(backendArg, params): Promise<{ kind: 'read'; data: TreeNode }> {
    const backend = requireBackend(backendArg);
    const data = (await backend.query({
      query: 'tree',
      params: {
        ...(params.depth === undefined ? {} : { depth: params.depth }),
        ...(params.under === undefined ? {} : { under: commandNodeRef(backend.pkg, params.under) }),
      },
    })) as TreeNode;
    return { kind: 'read', data };
  },
});

const showParams = z.strictObject({ ref: z.string().min(1) });

export const showCommand = defineCommand({
  name: ['show'],
  summary: 'Show one node by path (`r1.t2.q3`, `final`) or by id (`#n42`).',
  params: showParams,
  examples: [
    {
      cli: 'siqraft show r1.t1.q1 --file pack.siq',
      description: 'Show the first question of the first theme.',
    },
    {
      cli: 'siqraft show "#n42" --file pack.siq',
      description: 'Show a node by its in-memory id.',
    },
  ],
  mutates: false,
  cli: { positionals: [{ key: 'ref', description: 'node path or #id', required: true }] },
  async run(backendArg, params): Promise<{ kind: 'read'; data: NodeGetResult }> {
    const backend = requireBackend(backendArg);
    const data = (await backend.query({
      query: 'node.get',
      params: { node: commandNodeRef(backend.pkg, params.ref) },
    })) as NodeGetResult;
    return { kind: 'read', data };
  },
});

const searchParams = z.strictObject({
  text: z.string().min(1),
  in: z.array(z.enum(SEARCH_FIELDS)).optional(),
  limit: z.number().int().positive().max(1000).optional(),
});

export const searchCommand = defineCommand({
  name: ['search'],
  summary: 'Search question texts, answers, theme names and comments.',
  params: searchParams,
  examples: [
    {
      cli: 'siqraft search "столица" --file pack.siq',
      description: 'Find the text in questions, answers, themes and comments.',
    },
    {
      cli: 'siqraft search answer --in answer --limit 10 --file pack.siq',
      description: 'Search only answers and stop after ten matches.',
    },
  ],
  mutates: false,
  cli: {
    positionals: [{ key: 'text', description: 'text to search for', required: true }],
    options: [
      {
        key: 'in',
        flags: '--in <field>',
        description: 'search field: question, answer, theme, comment; repeatable',
        repeatable: true,
      },
      { key: 'limit', flags: '--limit <n>', description: 'maximum number of matches' },
    ],
  },
  async run(backendArg, params): Promise<{ kind: 'read'; data: SearchMatch[] }> {
    const backend = requireBackend(backendArg);
    const data = (await backend.query({
      query: 'search',
      params: {
        text: params.text,
        ...(params.in === undefined ? {} : { in: params.in }),
        ...(params.limit === undefined ? {} : { limit: params.limit }),
      },
    })) as SearchMatch[];
    return { kind: 'read', data };
  },
});

const mediaListParams = z.strictObject({
  category: z.enum(MEDIA_CATEGORIES).optional(),
});

export const mediaListCommand = defineCommand({
  name: ['media', 'list'],
  summary: 'List media files with sizes and the nodes that reference them.',
  params: mediaListParams,
  examples: [
    {
      cli: 'siqraft media list --file pack.siq',
      description: 'List every media file and where it is used.',
    },
    {
      cli: 'siqraft media list --category Images --file pack.siq',
      description: 'List only images.',
    },
  ],
  mutates: false,
  defaultVerb: 'list',
  cli: {
    positionals: [],
    options: [
      {
        key: 'category',
        flags: '--category <name>',
        description: 'Images, Audio, Video or Html',
      },
    ],
  },
  async run(backendArg, params): Promise<{ kind: 'read'; data: MediaListItem[] }> {
    const backend = requireBackend(backendArg);
    const data = (await backend.query({
      query: 'media.list',
      params: params.category === undefined ? {} : { category: params.category },
    })) as MediaListItem[];
    return { kind: 'read', data };
  },
});

const validateParams = z.strictObject({
  level: z.enum(['error', 'warning']).optional(),
});

export const validateCommand = defineCommand({
  name: ['validate'],
  summary: 'Validate the package; exits 1 when any error is present.',
  params: validateParams,
  examples: [
    {
      cli: 'siqraft validate --file pack.siq',
      description: 'Print every issue with its code and document path.',
    },
    {
      cli: 'siqraft validate --level error --file pack.siq',
      description: 'Print only errors.',
    },
  ],
  mutates: false,
  cli: {
    positionals: [],
    options: [
      {
        key: 'level',
        flags: '--level <severity>',
        description: 'error or warning (default: both)',
      },
    ],
  },
  async run(
    backendArg,
    params,
  ): Promise<{
    kind: 'issues';
    issues: readonly Issue[];
    data: readonly Issue[];
  }> {
    const backend = requireBackend(backendArg);
    const issues = await backend.validate();
    const filtered =
      params.level === 'error' ? issues.filter((issue) => issue.severity === 'error') : issues;
    return { kind: 'issues', issues: filtered, data: filtered };
  },
});

export const guideCommand = defineCommand({
  name: ['guide'],
  summary: 'Print the package format guide and the recommended workflow.',
  params: emptyParams,
  examples: [
    {
      cli: 'siqraft guide',
      description: 'Print the same guide the MCP `get_guide` tool returns.',
    },
  ],
  mutates: false,
  requiresTarget: false,
  run(): { kind: 'text'; text: string; data: string } {
    return { kind: 'text', text: GUIDE_TEXT, data: GUIDE_TEXT };
  },
});

const helpParams = z.strictObject({ command: z.string().optional() });

export const helpCommand = defineCommand({
  name: ['help'],
  summary: 'Show command help with examples; `--json` prints every schema.',
  params: helpParams,
  examples: [
    { cli: 'siqraft help', description: 'List all commands.' },
    { cli: 'siqraft help tree', description: 'Show the `tree` command with examples.' },
    { cli: 'siqraft help --json', description: 'Print the parameter schema of every command.' },
  ],
  mutates: false,
  requiresTarget: false,
  cli: {
    positionals: [{ key: 'command', description: 'command name', variadic: true, required: false }],
  },
  run(
    _backend,
    params,
    context,
  ): {
    kind: 'text';
    text: string;
    data: unknown;
  } {
    const data = helpJson(context.registry);
    if (params.command !== undefined) {
      const definition = context.registry.find(params.command);
      if (definition === undefined) {
        return {
          kind: 'text',
          text: `Unknown command: ${params.command}.\n\n${commandListText(context.registry)}`,
          data,
        };
      }
      return {
        kind: 'text',
        text: commandHelpText(definition),
        data: commandSchema(definition),
      };
    }
    return { kind: 'text', text: commandListText(context.registry), data };
  },
});

export const readCommandDefinitions = [
  infoCommand,
  statsCommand,
  treeCommand,
  showCommand,
  searchCommand,
  mediaListCommand,
  validateCommand,
  guideCommand,
  helpCommand,
] as const;

function commandListText(registry: CommandRegistry): string {
  const lines = registry
    .list()
    .map((definition) => `  ${commandCliName(definition).padEnd(14)} ${definition.summary}`);
  return [
    'siqraft — command list',
    '',
    ...lines,
    '',
    'Run `siqraft help <command>` for details.',
  ].join('\n');
}

function commandHelpText(definition: CommandDefinition<unknown>): string {
  const lines = [
    `${commandCliName(definition)} — ${definition.summary}`,
    '',
    `Usage: siqraft ${commandCliName(definition)}`,
    `MCP: ${commandMcpName(definition)}`,
    `Mutates the package: ${definition.mutates ? 'yes' : 'no'}`,
  ];

  if (definition.cli?.positionals !== undefined && definition.cli.positionals.length > 0) {
    lines.push('', 'Arguments:');
    for (const positional of definition.cli.positionals) {
      lines.push(`  <${positional.key}>  ${positional.description}`);
    }
  }
  if (definition.cli?.options !== undefined && definition.cli.options.length > 0) {
    lines.push('', 'Options:');
    for (const option of definition.cli.options) {
      lines.push(`  ${option.flags.padEnd(22)} ${option.description}`);
    }
  }

  lines.push('', 'Examples:');
  for (const example of definition.examples) {
    lines.push(`  ${example.cli}`, `    ${example.description}`);
  }
  return lines.join('\n');
}

function commandSchema(definition: CommandDefinition<unknown>): unknown {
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

function helpJson(registry: CommandRegistry): unknown {
  return { commands: registry.list().map(commandSchema) };
}
