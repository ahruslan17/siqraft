import {
  resolveRef,
  type NodeKind,
  type OpCall,
  type Package,
  type ResolvedNode,
} from '@siqraft/core';
import { z } from 'zod';

import type { CommandBackend } from './backend.js';
import { defineCommand, type CommandResult } from './command.js';
import { CommandError } from './errors.js';
import { commandNodeRef, nodeNotFound } from './target.js';

/**
 * Human question type names from docs/cli.md, mapped to the model codes once.
 * `simple` is the default v5 type and is stored as an empty string.
 */
export const QUESTION_TYPE_NAMES = [
  'simple',
  'stake',
  'stake-all',
  'secret',
  'secret-public-price',
  'secret-no-question',
  'no-risk',
  'for-all',
] as const;

export type QuestionTypeName = (typeof QUESTION_TYPE_NAMES)[number];

export const QUESTION_TYPE_CODES: Readonly<Record<QuestionTypeName, string>> = {
  simple: '',
  stake: 'stake',
  'stake-all': 'stakeAll',
  secret: 'secret',
  'secret-public-price': 'secretPublicPrice',
  'secret-no-question': 'secretNoQuestion',
  'no-risk': 'noRisk',
  'for-all': 'forAll',
};

/** Human round type names, mapped to the model codes once. */
const ROUND_TYPE_NAMES = ['standard', 'final'] as const;

type RoundTypeName = (typeof ROUND_TYPE_NAMES)[number];

const ROUND_TYPE_CODES: Readonly<Record<RoundTypeName, string>> = {
  standard: 'standart',
  final: 'final',
};

type ResolvedKind<K extends NodeKind> = Extract<ResolvedNode, { readonly kind: K }>;

export function requireBackend(backend: CommandBackend | undefined): CommandBackend {
  if (backend === undefined) {
    throw new CommandError('internal', 'This command needs a package target.');
  }
  return backend;
}

/**
 * Resolves a command reference (path, `final` or `#id`) to a node of the
 * expected kind. Failures match the read commands: missing nodes list the
 * closest existing paths (INV-K3).
 */
export function requireKind<K extends NodeKind>(
  backend: CommandBackend,
  ref: string,
  kind: K,
  command: string,
): ResolvedKind<K> {
  const pkg = backend.pkg;
  let resolved: ResolvedNode | undefined;
  try {
    resolved = resolveRef(pkg, commandNodeRef(pkg, ref, backend.idsAcrossCalls, command));
  } catch (error) {
    if (error instanceof CommandError) {
      throw error;
    }
    throw nodeNotFound(pkg, ref, `siqraft help ${command}`);
  }
  if (resolved === undefined) {
    throw nodeNotFound(pkg, ref, `siqraft help ${command}`);
  }
  if (resolved.kind !== kind) {
    throw new CommandError('node.wrongKind', `Expected a ${kind}, got ${resolved.kind}: ${ref}.`, {
      hint: `Run \`siqraft tree\` to see every node and its kind.`,
      see: `siqraft help ${command}`,
    });
  }
  return resolved as ResolvedKind<K>;
}

/** Converts a 1-based flag position to the 0-based op index, with a hint. */
function optionalPosition(
  position: number | undefined,
  max: number,
  command: string,
  flag: string,
): number | undefined {
  if (position === undefined) {
    return undefined;
  }
  if (position < 1 || position > max) {
    throw new CommandError(
      'index.outOfRange',
      `Position ${String(position)} is outside 1..${String(max)} for ${flag}.`,
      {
        hint: `Use a 1-based position from 1 to ${String(max)}.`,
        see: `siqraft help ${command}`,
      },
    );
  }
  return position - 1;
}

function requiredPosition(position: number, max: number, command: string, flag: string): number {
  const index = optionalPosition(position, max, command, flag);
  if (index === undefined) {
    throw new CommandError('internal', `Missing position for ${flag}.`);
  }
  return index;
}

function themeAt(
  pkg: Package,
  roundIndex: number,
  themeIndex: number,
): { readonly id: string; readonly path: string; readonly length: number } {
  const round = pkg.rounds[roundIndex];
  const theme = round?.themes[themeIndex];
  if (round === undefined || theme === undefined) {
    throw new CommandError('internal', 'Resolved theme disappeared during the command.');
  }
  return {
    id: theme.id,
    path: `r${String(roundIndex + 1)}.t${String(themeIndex + 1)}`,
    length: theme.questions.length,
  };
}

interface ThemeMeta {
  readonly id: string;
  readonly path: string;
  readonly length: number;
}

function themeMeta(theme: ResolvedKind<'theme'>): ThemeMeta {
  return { id: theme.node.id, path: theme.path, length: theme.node.questions.length };
}

/** Runs one operation or a batch and shapes the contract mutation result. */
export async function mutate(
  backendArg: CommandBackend | undefined,
  calls: readonly OpCall[],
): Promise<CommandResult> {
  const backend = requireBackend(backendArg);
  const report = await backend.apply(calls);
  return {
    kind: 'mutation',
    changed: report.changed,
    ...(report.created === undefined ? {} : { created: report.created }),
    issues: report.issues,
    ...(report.dryRun === true ? { dryRun: true } : {}),
  };
}

const roundAddParams = z.strictObject({
  name: z.string().min(1),
  at: z.number().int().min(1).optional(),
  final: z.boolean().optional(),
});

export const roundAddCommand = defineCommand({
  name: ['round', 'add'],
  summary:
    'Add an empty round; `--at` inserts at a 1-based position and `--final` marks the final round.',
  params: roundAddParams,
  examples: [
    {
      cli: 'siqraft round add "Новый раунд" --file fixtures/examples/example.siq',
      description: 'Append a standard round.',
    },
    {
      cli: 'siqraft round add "Финал" --final --at 1 --file fixtures/examples/example.siq',
      description: 'Insert the final round at the first position.',
    },
  ],
  mutates: true,
  cli: {
    positionals: [{ key: 'name', description: 'round name', required: true }],
    options: [
      { key: 'at', flags: '--at <n>', description: '1-based insertion position' },
      { key: 'final', flags: '--final', description: 'mark the round as final' },
    ],
  },
  async run(backendArg, params) {
    const backend = requireBackend(backendArg);
    const index = optionalPosition(params.at, backend.pkg.rounds.length + 1, 'round add', '--at');
    return mutate(backend, [
      {
        op: 'round.add',
        params: {
          name: params.name,
          ...(index === undefined ? {} : { index }),
          ...(params.final === true ? { type: 'final' } : {}),
        },
      },
    ]);
  },
});

const roundRenameParams = z.strictObject({
  ref: z.string().min(1),
  name: z.string().min(1),
});

export const roundRenameCommand = defineCommand({
  name: ['round', 'rename'],
  summary: 'Rename a round addressed by path (`r1`) or id (`#n42`).',
  params: roundRenameParams,
  examples: [
    {
      cli: 'siqraft round rename r1 "Первый раунд" --file fixtures/examples/example.siq',
      description: 'Rename the first round.',
    },
  ],
  mutates: true,
  cli: {
    positionals: [
      { key: 'ref', description: 'round path or #id', required: true },
      { key: 'name', description: 'new round name', required: true },
    ],
  },
  run(backendArg, params) {
    const backend = requireBackend(backendArg);
    return mutate(backend, [
      {
        op: 'round.rename',
        params: {
          round: commandNodeRef(backend.pkg, params.ref, backend.idsAcrossCalls, 'round rename'),
          name: params.name,
        },
      },
    ]);
  },
});

const roundMoveParams = z.strictObject({
  ref: z.string().min(1),
  to: z.number().int().min(1),
});

export const roundMoveCommand = defineCommand({
  name: ['round', 'move'],
  summary: 'Move a round to a 1-based final position.',
  params: roundMoveParams,
  examples: [
    {
      cli: 'siqraft round move r1 --to 2 --file fixtures/examples/example.siq',
      description: 'Move the first round to the first position.',
    },
  ],
  mutates: true,
  cli: {
    positionals: [{ key: 'ref', description: 'round path or #id', required: true }],
    options: [{ key: 'to', flags: '--to <n>', description: '1-based final position' }],
  },
  run(backendArg, params) {
    const backend = requireBackend(backendArg);
    const toIndex = requiredPosition(params.to, backend.pkg.rounds.length, 'round move', '--to');
    return mutate(backend, [
      {
        op: 'round.move',
        params: {
          round: commandNodeRef(backend.pkg, params.ref, backend.idsAcrossCalls, 'round move'),
          toIndex,
        },
      },
    ]);
  },
});

const roundRemoveParams = z.strictObject({ ref: z.string().min(1) });

export const roundRemoveCommand = defineCommand({
  name: ['round', 'remove'],
  summary: 'Remove a round with all its themes and questions.',
  params: roundRemoveParams,
  examples: [
    {
      cli: 'siqraft round remove r1 --file fixtures/examples/example.siq',
      description: 'Remove the first round.',
    },
  ],
  mutates: true,
  cli: {
    positionals: [{ key: 'ref', description: 'round path or #id', required: true }],
  },
  run(backendArg, params) {
    const backend = requireBackend(backendArg);
    return mutate(backend, [
      {
        op: 'round.remove',
        params: {
          round: commandNodeRef(backend.pkg, params.ref, backend.idsAcrossCalls, 'round remove'),
        },
      },
    ]);
  },
});

const roundSetTypeParams = z.strictObject({
  ref: z.string().min(1),
  type: z.enum(ROUND_TYPE_NAMES),
});

export const roundSetTypeCommand = defineCommand({
  name: ['round', 'set-type'],
  summary: 'Set the round type: `standard` or `final` (the model spelling stays internal).',
  params: roundSetTypeParams,
  examples: [
    {
      cli: 'siqraft round set-type r1 final --file fixtures/examples/example.siq',
      description: 'Turn the first round into the final round.',
    },
    {
      cli: 'siqraft round set-type r1 standard --file fixtures/examples/example.siq',
      description: 'Turn it back into a standard round.',
    },
  ],
  mutates: true,
  cli: {
    positionals: [
      { key: 'ref', description: 'round path or #id', required: true },
      { key: 'type', description: 'standard or final', required: true },
    ],
  },
  run(backendArg, params) {
    const backend = requireBackend(backendArg);
    return mutate(backend, [
      {
        op: 'round.setType',
        params: {
          round: commandNodeRef(backend.pkg, params.ref, backend.idsAcrossCalls, 'round set-type'),
          type: ROUND_TYPE_CODES[params.type],
        },
      },
    ]);
  },
});

const themeAddParams = z.strictObject({
  round: z.string().min(1),
  name: z.string().min(1),
  at: z.number().int().min(1).optional(),
});

export const themeAddCommand = defineCommand({
  name: ['theme', 'add'],
  summary: 'Add an empty theme to a round; `--at` inserts at a 1-based position.',
  params: themeAddParams,
  examples: [
    {
      cli: 'siqraft theme add r1 "Новая тема" --file fixtures/examples/example.siq',
      description: 'Append a theme to the first round.',
    },
    {
      cli: 'siqraft theme add r1 "Первая тема" --at 1 --file fixtures/examples/example.siq',
      description: 'Insert a theme at the first position.',
    },
  ],
  mutates: true,
  cli: {
    positionals: [
      { key: 'round', description: 'round path or #id', required: true },
      { key: 'name', description: 'theme name', required: true },
    ],
    options: [{ key: 'at', flags: '--at <n>', description: '1-based insertion position' }],
  },
  run(backendArg, params) {
    const backend = requireBackend(backendArg);
    const round = requireKind(backend, params.round, 'round', 'theme add');
    const index = optionalPosition(params.at, round.node.themes.length + 1, 'theme add', '--at');
    return mutate(backend, [
      {
        op: 'theme.add',
        params: {
          round: { id: round.node.id },
          name: params.name,
          ...(index === undefined ? {} : { index }),
        },
      },
    ]);
  },
});

const themeRenameParams = z.strictObject({
  ref: z.string().min(1),
  name: z.string().min(1),
});

export const themeRenameCommand = defineCommand({
  name: ['theme', 'rename'],
  summary: 'Rename a theme addressed by path (`r1.t2`) or id (`#n42`).',
  params: themeRenameParams,
  examples: [
    {
      cli: 'siqraft theme rename r1.t1 "Другая тема" --file fixtures/examples/example.siq',
      description: 'Rename the first theme of the first round.',
    },
  ],
  mutates: true,
  cli: {
    positionals: [
      { key: 'ref', description: 'theme path or #id', required: true },
      { key: 'name', description: 'new theme name', required: true },
    ],
  },
  run(backendArg, params) {
    const backend = requireBackend(backendArg);
    return mutate(backend, [
      {
        op: 'theme.rename',
        params: {
          theme: commandNodeRef(backend.pkg, params.ref, backend.idsAcrossCalls, 'theme rename'),
          name: params.name,
        },
      },
    ]);
  },
});

const themeMoveParams = z.strictObject({
  ref: z.string().min(1),
  toRound: z.string().min(1).optional(),
  at: z.number().int().min(1).optional(),
});

export const themeMoveCommand = defineCommand({
  name: ['theme', 'move'],
  summary:
    'Move a theme within its round or to another round; `--at` is a 1-based target position.',
  params: themeMoveParams,
  examples: [
    {
      cli: 'siqraft theme move r1.t1 --at 2 --file fixtures/examples/example.siq',
      description: 'Move the first theme to the first position of its round.',
    },
  ],
  mutates: true,
  cli: {
    positionals: [{ key: 'ref', description: 'theme path or #id', required: true }],
    options: [
      { key: 'toRound', flags: '--to-round <ref>', description: 'target round path or #id' },
      { key: 'at', flags: '--at <n>', description: '1-based target position' },
    ],
  },
  run(backendArg, params) {
    const backend = requireBackend(backendArg);
    const { pkg } = backend;
    const theme = requireKind(backend, params.ref, 'theme', 'theme move');
    const sourceRoundIndex = theme.indices[0] ?? 0;
    const targetRound =
      params.toRound === undefined
        ? undefined
        : requireKind(backend, params.toRound, 'round', 'theme move');
    const sameRound = targetRound === undefined || targetRound.indices[0] === sourceRoundIndex;
    const targetLength = sameRound
      ? (pkg.rounds[sourceRoundIndex]?.themes.length ?? 0)
      : targetRound.node.themes.length;
    const toIndex = optionalPosition(
      params.at,
      sameRound ? targetLength : targetLength + 1,
      'theme move',
      '--at',
    );
    return mutate(backend, [
      {
        op: 'theme.move',
        params: {
          theme: { id: theme.node.id },
          ...(targetRound === undefined ? {} : { toRound: { id: targetRound.node.id } }),
          ...(toIndex === undefined ? {} : { toIndex }),
        },
      },
    ]);
  },
});

const themeDuplicateParams = z.strictObject({
  ref: z.string().min(1),
  toRound: z.string().min(1).optional(),
  at: z.number().int().min(1).optional(),
});

export const themeDuplicateCommand = defineCommand({
  name: ['theme', 'duplicate'],
  summary:
    'Duplicate a theme with all its questions, content and info (media references kept); ' +
    '`--to` selects the target round and `--at` a 1-based insertion position.',
  params: themeDuplicateParams,
  examples: [
    {
      cli: 'siqraft theme duplicate r1.t1 --file fixtures/examples/example.siq',
      description: 'Append a copy of the first theme with all its questions.',
    },
    {
      cli: 'siqraft theme duplicate r1.t1 --to r2 --at 1 --file fixtures/examples/example.siq',
      description: 'Insert the copy at the start of the second round.',
    },
  ],
  mutates: true,
  cli: {
    positionals: [{ key: 'ref', description: 'theme path or #id', required: true }],
    options: [
      { key: 'toRound', flags: '--to <round>', description: 'target round path or #id' },
      { key: 'at', flags: '--at <n>', description: '1-based insertion position' },
    ],
  },
  async run(backendArg, params) {
    const backend = requireBackend(backendArg);
    const { pkg } = backend;
    const theme = requireKind(backend, params.ref, 'theme', 'theme duplicate');
    const sourceRoundIndex = theme.indices[0] ?? 0;
    const targetRound =
      params.toRound === undefined
        ? undefined
        : requireKind(backend, params.toRound, 'round', 'theme duplicate');
    const targetRoundIndex = targetRound?.indices[0] ?? sourceRoundIndex;
    const targetLength =
      targetRound?.node.themes.length ?? pkg.rounds[sourceRoundIndex]?.themes.length ?? 0;
    const index = optionalPosition(params.at, targetLength + 1, 'theme duplicate', '--at');
    const insertIndex = index ?? targetLength;
    const newPath = `r${String(targetRoundIndex + 1)}.t${String(insertIndex + 1)}`;
    const roundId = targetRound?.node.id ?? pkg.rounds[sourceRoundIndex]?.id;
    if (roundId === undefined) {
      throw new CommandError('internal', 'Resolved round disappeared during the command.');
    }

    const info = theme.node.info;
    const calls: OpCall[] = [
      {
        op: 'theme.add',
        params: { round: { id: roundId }, name: theme.node.name, index: insertIndex },
      },
      ...theme.node.questions.map((question, questionIndex) => ({
        op: 'question.duplicate',
        params: {
          question: { id: question.id },
          toTheme: { path: newPath },
          index: questionIndex,
        },
      })),
      {
        op: 'theme.setInfo',
        params: {
          node: { path: newPath },
          authors: [...info.authors],
          sources: [...info.sources],
          comments: info.comments,
          showmanComments: info.showmanComments,
        },
      },
    ];

    const result = await mutate(backend, calls);
    if (result.kind !== 'mutation') {
      return result;
    }
    const resolved = resolveRef(backend.pkg, { path: newPath });
    return resolved === undefined
      ? result
      : { ...result, created: { id: resolved.node.id, path: newPath } };
  },
});

const themeRemoveParams = z.strictObject({ ref: z.string().min(1) });

export const themeRemoveCommand = defineCommand({
  name: ['theme', 'remove'],
  summary: 'Remove a theme with all its questions.',
  params: themeRemoveParams,
  examples: [
    {
      cli: 'siqraft theme remove r1.t1 --file fixtures/examples/example.siq',
      description: 'Remove the first theme of the first round.',
    },
  ],
  mutates: true,
  cli: {
    positionals: [{ key: 'ref', description: 'theme path or #id', required: true }],
  },
  run(backendArg, params) {
    const backend = requireBackend(backendArg);
    return mutate(backend, [
      {
        op: 'theme.remove',
        params: {
          theme: commandNodeRef(backend.pkg, params.ref, backend.idsAcrossCalls, 'theme remove'),
        },
      },
    ]);
  },
});

const questionAddParams = z.strictObject({
  theme: z.string().min(1),
  price: z.number().int().min(0).optional(),
  type: z.enum(QUESTION_TYPE_NAMES).optional(),
  text: z.string().min(1).optional(),
  answers: z.array(z.string()).optional(),
  wrong: z.array(z.string()).optional(),
  at: z.number().int().min(1).optional(),
});

export const questionAddCommand = defineCommand({
  name: ['question', 'add'],
  summary:
    'Add a question to a theme; the type uses human names (`stake`, `secret`, `for-all`, …).',
  params: questionAddParams,
  examples: [
    {
      cli: 'siqraft question add r1.t1 --price 300 --text "Столица Франции?" --answer "Париж" --file fixtures/examples/example.siq',
      description: 'Add a simple question with a price, text and right answer.',
    },
    {
      cli: 'siqraft question add r1.t1 --type stake --price 500 --text "Сколько?" --answer "3" --wrong "2" --at 1 --file fixtures/examples/example.siq',
      description: 'Insert a stake question with right and wrong answers.',
    },
  ],
  mutates: true,
  cli: {
    positionals: [{ key: 'theme', description: 'theme path or #id', required: true }],
    options: [
      { key: 'price', flags: '--price <n>', description: 'question price' },
      { key: 'type', flags: '--type <type>', description: 'human question type name' },
      { key: 'text', flags: '--text <text>', description: 'question text' },
      {
        key: 'answers',
        flags: '--answer <text>',
        description: 'right answer; repeatable',
        repeatable: true,
      },
      {
        key: 'wrong',
        flags: '--wrong <text>',
        description: 'wrong answer; repeatable',
        repeatable: true,
      },
      { key: 'at', flags: '--at <n>', description: '1-based insertion position' },
    ],
  },
  run(backendArg, params) {
    const backend = requireBackend(backendArg);
    const theme = requireKind(backend, params.theme, 'theme', 'question add');
    const index = optionalPosition(
      params.at,
      theme.node.questions.length + 1,
      'question add',
      '--at',
    );
    const code = params.type === undefined ? undefined : QUESTION_TYPE_CODES[params.type];
    const calls: OpCall[] = [
      {
        op: 'question.add',
        params: {
          theme: { id: theme.node.id },
          ...(index === undefined ? {} : { index }),
          ...(params.price === undefined ? {} : { price: params.price }),
          ...(code === undefined || code === '' ? {} : { type: code }),
          ...(params.text === undefined ? {} : { text: params.text }),
          ...(params.answers === undefined ? {} : { answers: params.answers }),
        },
      },
    ];

    if (params.wrong !== undefined) {
      const right = params.answers ?? [];
      if (right.length === 0) {
        throw new CommandError('args.wrong', '`--wrong` needs at least one `--answer`.', {
          hint: 'Add a right answer with --answer; a question cannot have only wrong answers.',
          see: 'siqraft help question add',
        });
      }
      const position = index ?? theme.node.questions.length;
      calls.push({
        op: 'question.setAnswers',
        params: {
          question: { path: `${theme.path}.q${String(position + 1)}` },
          right,
          wrong: params.wrong,
        },
      });
    }

    return mutate(backend, calls);
  },
});

const questionDuplicateParams = z.strictObject({
  ref: z.string().min(1),
  toTheme: z.string().min(1).optional(),
  at: z.number().int().min(1).optional(),
});

export const questionDuplicateCommand = defineCommand({
  name: ['question', 'duplicate'],
  summary:
    'Duplicate a question with all its content into the same or another theme; `--at` is a 1-based position.',
  params: questionDuplicateParams,
  examples: [
    {
      cli: 'siqraft question duplicate r1.t1.q1 --file fixtures/examples/example.siq',
      description: 'Append a copy of the first question to its theme.',
    },
  ],
  mutates: true,
  cli: {
    positionals: [{ key: 'ref', description: 'question path or #id', required: true }],
    options: [
      { key: 'toTheme', flags: '--to-theme <ref>', description: 'target theme path or #id' },
      { key: 'at', flags: '--at <n>', description: '1-based insertion position' },
    ],
  },
  run(backendArg, params) {
    const backend = requireBackend(backendArg);
    const { pkg } = backend;
    const question = requireKind(backend, params.ref, 'question', 'question duplicate');
    const source = themeAt(pkg, question.indices[0] ?? 0, question.indices[1] ?? 0);
    const target =
      params.toTheme === undefined
        ? source
        : themeMeta(requireKind(backend, params.toTheme, 'theme', 'question duplicate'));
    const index = optionalPosition(params.at, target.length + 1, 'question duplicate', '--at');

    return mutate(backend, [
      {
        op: 'question.duplicate',
        params: {
          question: { id: question.node.id },
          ...(params.toTheme === undefined ? {} : { toTheme: { id: target.id } }),
          ...(index === undefined ? {} : { index }),
        },
      },
    ]);
  },
});

const questionMoveParams = z.strictObject({
  ref: z.string().min(1),
  toTheme: z.string().min(1).optional(),
  at: z.number().int().min(1).optional(),
});

export const questionMoveCommand = defineCommand({
  name: ['question', 'move'],
  summary:
    'Move a question within its theme or to another theme; `--at` is a 1-based target position.',
  params: questionMoveParams,
  examples: [
    {
      cli: 'siqraft question move r1.t1.q2 --at 1 --file fixtures/examples/example.siq',
      description: 'Move the second question to the first position of its theme.',
    },
  ],
  mutates: true,
  cli: {
    positionals: [{ key: 'ref', description: 'question path or #id', required: true }],
    options: [
      { key: 'toTheme', flags: '--to-theme <ref>', description: 'target theme path or #id' },
      { key: 'at', flags: '--at <n>', description: '1-based target position' },
    ],
  },
  run(backendArg, params) {
    const backend = requireBackend(backendArg);
    const { pkg } = backend;
    const question = requireKind(backend, params.ref, 'question', 'question move');
    const source = themeAt(pkg, question.indices[0] ?? 0, question.indices[1] ?? 0);
    const target =
      params.toTheme === undefined
        ? source
        : themeMeta(requireKind(backend, params.toTheme, 'theme', 'question move'));
    const sameTheme = target.id === source.id;
    const toIndex = optionalPosition(
      params.at,
      sameTheme ? target.length : target.length + 1,
      'question move',
      '--at',
    );
    return mutate(backend, [
      {
        op: 'question.move',
        params: {
          question: { id: question.node.id },
          ...(params.toTheme === undefined ? {} : { toTheme: { id: target.id } }),
          ...(toIndex === undefined ? {} : { toIndex }),
        },
      },
    ]);
  },
});

const questionRemoveParams = z.strictObject({ ref: z.string().min(1) });

export const questionRemoveCommand = defineCommand({
  name: ['question', 'remove'],
  summary: 'Remove a question addressed by path (`r1.t1.q1`) or id (`#n42`).',
  params: questionRemoveParams,
  examples: [
    {
      cli: 'siqraft question remove r1.t1.q1 --file fixtures/examples/example.siq',
      description: 'Remove the first question of the first theme.',
    },
  ],
  mutates: true,
  cli: {
    positionals: [{ key: 'ref', description: 'question path or #id', required: true }],
  },
  run(backendArg, params) {
    const backend = requireBackend(backendArg);
    return mutate(backend, [
      {
        op: 'question.remove',
        params: {
          question: commandNodeRef(
            backend.pkg,
            params.ref,
            backend.idsAcrossCalls,
            'question remove',
          ),
        },
      },
    ]);
  },
});

export const structureCommandDefinitions = [
  roundAddCommand,
  roundRenameCommand,
  roundMoveCommand,
  roundRemoveCommand,
  roundSetTypeCommand,
  themeAddCommand,
  themeRenameCommand,
  themeMoveCommand,
  themeDuplicateCommand,
  themeRemoveCommand,
  questionAddCommand,
  questionDuplicateCommand,
  questionMoveCommand,
  questionRemoveCommand,
] as const;
