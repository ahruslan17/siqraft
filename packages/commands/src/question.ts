import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
  CONTENT_TYPES,
  PLACEMENTS,
  unescapeDataString,
  type ContentItem,
  type MediaCategory,
  type OpCall,
  type Package,
  type Param,
} from '@siqraft/core';
import { z } from 'zod';

import type { CommandName, OrderedFlagValue } from './command.js';
import { defineCommand } from './command.js';
import { CommandError } from './errors.js';
import {
  mutate,
  QUESTION_TYPE_CODES,
  QUESTION_TYPE_NAMES,
  requireBackend,
  requireKind,
  type QuestionTypeName,
} from './structure.js';
import { commandNodeRef } from './target.js';

/** Flags that carry a question type parameter, per human type name. */
const TYPE_FLAGS: Readonly<Record<QuestionTypeName, readonly string[]>> = {
  simple: [],
  stake: ['--stake-visibility'],
  'stake-all': ['--stake-visibility'],
  secret: ['--theme-name', '--min', '--max', '--step', '--selection-mode'],
  'secret-public-price': ['--theme-name', '--min', '--max', '--step', '--selection-mode'],
  'secret-no-question': ['--min', '--max', '--step', '--selection-mode'],
  'no-risk': [],
  'for-all': ['--completion-mode'],
};

const SELECTION_MODES = ['any', 'highest', 'allPossible', 'exceptCurrent'] as const;
const STAKE_VISIBILITIES = ['visible', 'hidden'] as const;
const ANSWER_TYPES = ['text', 'number', 'point', 'select'] as const;

const MEDIA_CATEGORY_BY_TYPE: Readonly<Record<string, MediaCategory>> = {
  image: 'Images',
  audio: 'Audio',
  video: 'Video',
  html: 'Html',
};

const ContentItemParams = z.strictObject({
  type: z.enum(CONTENT_TYPES),
  value: z.string(),
  placement: z.enum(PLACEMENTS).optional(),
  durationMs: z.number().int().min(0).optional(),
  waitForFinish: z.boolean().optional(),
  external: z.literal(true).optional(),
});

type ContentItemInput = z.infer<typeof ContentItemParams>;

function helpFor(command: string, hint: string): CommandError {
  return new CommandError('args.invalid', hint, {
    hint,
    see: `siqraft help ${command}`,
  });
}

function hasMedia(pkg: Package, category: MediaCategory, name: string): boolean {
  const entries = pkg.media[category];
  if (entries.some((entry) => entry.name === name)) {
    return true;
  }
  const decoded = unescapeDataString(name);
  return decoded !== name && entries.some((entry) => entry.name === decoded);
}

function requireMedia(pkg: Package, type: string, value: string): void {
  const category = MEDIA_CATEGORY_BY_TYPE[type];
  if (category === undefined || hasMedia(pkg, category, value)) {
    return;
  }
  throw new CommandError('media.notFound', `Media file not found: ${category}/${value}`, {
    hint: `Add the file with \`siqraft media add <path> --category ${category}\` first.`,
    see: 'siqraft help question set-content',
  });
}

/** Converts a stored content item back into the op input shape. */
function contentItemInput(item: ContentItem): ContentItemInput {
  const placement = (PLACEMENTS as readonly string[]).includes(item.placement)
    ? (item.placement as ContentItemInput['placement'])
    : undefined;
  return {
    type: item.type as ContentItemInput['type'],
    value: item.value,
    ...(placement === undefined ? {} : { placement }),
    durationMs: item.durationMs,
    waitForFinish: item.waitForFinish,
    ...(item.type !== 'text' && !item.isRef ? { external: true as const } : {}),
  };
}

function textItem(value: string): ContentItemInput {
  return { type: 'text', value };
}

function flagItem(type: string, value: string): ContentItemInput {
  if (type === 'text') {
    return textItem(value);
  }
  return /^https?:\/\//iu.test(value)
    ? { type: type as ContentItemInput['type'], value, external: true }
    : { type: type as ContentItemInput['type'], value };
}

/* ------------------------------------------------------------------ price */

export const questionSetPriceCommand = defineCommand({
  name: ['question', 'set-price'],
  summary: 'Set the question price; `empty` stores -1 for an empty board cell.',
  params: z.strictObject({
    ref: z.string().min(1),
    price: z.union([z.literal('empty'), z.coerce.number().int().min(0)]),
  }),
  examples: [
    {
      cli: 'siqraft question set-price r1.t1.q1 300 --file fixtures/examples/example.siq',
      description: 'Price the first question at 300.',
    },
    {
      cli: 'siqraft question set-price r1.t1.q1 empty --file fixtures/examples/example.siq',
      description: 'Mark the cell as empty.',
    },
  ],
  mutates: true,
  cli: {
    positionals: [
      { key: 'ref', description: 'question path or #id', required: true },
      { key: 'price', description: 'non-negative price or "empty"', required: true },
    ],
  },
  run(backendArg, params) {
    const backend = requireBackend(backendArg);
    const price = params.price === 'empty' ? -1 : params.price;
    return mutate(backend, [
      {
        op: 'question.setPrice',
        params: {
          question: commandNodeRef(
            backend.pkg,
            params.ref,
            backend.idsAcrossCalls,
            'question set-price',
          ),
          price,
        },
      },
    ]);
  },
});

/* ------------------------------------------------------------------- type */

export const questionSetTypeCommand = defineCommand({
  name: ['question', 'set-type'],
  summary:
    'Set the question type by human name: simple, stake, stake-all, secret, ' +
    'secret-public-price, secret-no-question, no-risk, for-all. Type parameters: ' +
    'secret/secret-public-price use --theme-name, --min/--max/--step, --selection-mode; ' +
    'secret-no-question uses --min/--max/--step, --selection-mode; for-all uses ' +
    '--completion-mode; stake/stake-all use --stake-visibility.',
  params: z.strictObject({
    ref: z.string().min(1),
    type: z.enum(QUESTION_TYPE_NAMES),
    themeName: z.string().optional(),
    min: z.number().int().optional(),
    max: z.number().int().optional(),
    step: z.number().int().optional(),
    selectionMode: z.enum(SELECTION_MODES).optional(),
    completionMode: z.enum(['firstCorrect']).optional(),
    stakeVisibility: z.enum(STAKE_VISIBILITIES).optional(),
  }),
  examples: [
    {
      cli: 'siqraft question set-type r1.t1.q1 stake --stake-visibility visible --file fixtures/examples/example.siq',
      description: 'Turn the first question into a stake question.',
    },
    {
      cli: 'siqraft question set-type r1.t1.q2 secret --theme-name "Новая тема" --min 100 --max 500 --step 100 --selection-mode any --file fixtures/examples/example.siq',
      description: 'Turn the second question into a secret question with a price range.',
    },
  ],
  mutates: true,
  cli: {
    positionals: [
      { key: 'ref', description: 'question path or #id', required: true },
      { key: 'type', description: 'human type name', required: true },
    ],
    options: [
      { key: 'themeName', flags: '--theme-name <name>', description: 'secret: theme to show' },
      { key: 'min', flags: '--min <n>', description: 'secret: minimum price' },
      { key: 'max', flags: '--max <n>', description: 'secret: maximum price' },
      { key: 'step', flags: '--step <n>', description: 'secret: price step' },
      {
        key: 'selectionMode',
        flags: '--selection-mode <mode>',
        description: 'secret: any, highest, allPossible, exceptCurrent',
      },
      {
        key: 'completionMode',
        flags: '--completion-mode <mode>',
        description: 'for-all: firstCorrect',
      },
      {
        key: 'stakeVisibility',
        flags: '--stake-visibility <mode>',
        description: 'stake: visible or hidden',
      },
    ],
  },
  run(backendArg, params) {
    const backend = requireBackend(backendArg);
    const command = 'question set-type';
    const provided: string[] = [];
    if (params.themeName !== undefined) provided.push('--theme-name');
    if (params.min !== undefined) provided.push('--min');
    if (params.max !== undefined) provided.push('--max');
    if (params.step !== undefined) provided.push('--step');
    if (params.selectionMode !== undefined) provided.push('--selection-mode');
    if (params.completionMode !== undefined) provided.push('--completion-mode');
    if (params.stakeVisibility !== undefined) provided.push('--stake-visibility');

    const allowed = TYPE_FLAGS[params.type];
    const extra = provided.find((flag) => !allowed.includes(flag));
    if (extra !== undefined) {
      throw new CommandError(
        'args.flagNotAllowed',
        `\`${extra}\` is not used by question type "${params.type}".`,
        {
          hint:
            allowed.length === 0
              ? `Type "${params.type}" has no type parameters.`
              : `Allowed flags: ${allowed.join(', ')}.`,
          see: `siqraft help ${command}`,
        },
      );
    }

    const priceParts = [params.min, params.max, params.step].filter(
      (value) => value !== undefined,
    ).length;
    if (priceParts > 0 && priceParts < 3) {
      throw new CommandError('args.priceRange', 'Use --min, --max and --step together.', {
        hint: 'A secret price range needs all three numbers.',
        see: `siqraft help ${command}`,
      });
    }

    const typeParams: Record<string, unknown> = {};
    if (params.themeName !== undefined) typeParams.theme = params.themeName;
    if (priceParts === 3) {
      typeParams.price = { minimum: params.min, maximum: params.max, step: params.step };
    }
    if (params.selectionMode !== undefined) typeParams.selectionMode = params.selectionMode;
    if (params.completionMode !== undefined) typeParams.completionMode = params.completionMode;
    if (params.stakeVisibility !== undefined) typeParams.stakeVisibility = params.stakeVisibility;

    const question = commandNodeRef(
      backend.pkg,
      params.ref,
      backend.idsAcrossCalls,
      'question set-type',
    );
    const calls: OpCall[] = [
      {
        op: 'question.setType',
        params: { question, type: QUESTION_TYPE_CODES[params.type] },
      },
    ];
    if (Object.keys(typeParams).length > 0) {
      calls.push({ op: 'question.setTypeParams', params: { question, ...typeParams } });
    }
    return mutate(backend, calls);
  },
});

/* ------------------------------------------------------------------ text */

function contentParam(params: readonly Param[], name: string): Param | undefined {
  return params.find((param) => param.name === name && param.kind === 'content');
}

export const questionSetTextCommand = defineCommand({
  name: ['question', 'set-text'],
  summary:
    'Replace the first text item of the question body, or create one. ' +
    '`--answer-part` edits the content shown after the answer instead.',
  params: z.strictObject({
    ref: z.string().min(1),
    text: z.string(),
    answerPart: z.boolean().optional(),
  }),
  examples: [
    {
      cli: 'siqraft question set-text r1.t1.q1 "Столица Франции?" --file fixtures/examples/example.siq',
      description: 'Set the question text.',
    },
    {
      cli: 'siqraft question set-text r1.t1.q1 "Париж" --answer-part --file fixtures/examples/example.siq',
      description: 'Set the text shown after the answer.',
    },
  ],
  mutates: true,
  cli: {
    positionals: [
      { key: 'ref', description: 'question path or #id', required: true },
      { key: 'text', description: 'new text', required: true },
    ],
    options: [{ key: 'answerPart', flags: '--answer-part', description: 'edit answer content' }],
  },
  run(backendArg, params) {
    const backend = requireBackend(backendArg);
    const question = requireKind(backend, params.ref, 'question', 'question set-text');
    const paramName = params.answerPart === true ? 'answer' : 'question';
    const questionRef = { id: question.node.id };
    const param = contentParam(question.node.params, paramName);
    const textIndex =
      param !== undefined && param.kind === 'content'
        ? param.items.findIndex((item) => item.type === 'text')
        : -1;

    if (param !== undefined && textIndex >= 0) {
      return mutate(backend, [
        {
          op: 'content.setText',
          params: { question: questionRef, param: paramName, index: textIndex, text: params.text },
        },
      ]);
    }

    const items =
      param !== undefined && param.kind === 'content'
        ? [...param.items.map(contentItemInput), textItem(params.text)]
        : [textItem(params.text)];
    return mutate(backend, [
      {
        op: paramName === 'answer' ? 'question.setAnswerContent' : 'question.setContent',
        params: { question: questionRef, items },
      },
    ]);
  },
});

/* --------------------------------------------------------------- content */

function parseItemsFile(source: string): ContentItemInput[] {
  let text: string;
  try {
    text = source.startsWith('@') ? readFileSync(resolve(source.slice(1)), 'utf8') : source;
  } catch (error) {
    throw new CommandError('io.ENOENT', `Cannot read items file: ${source}`, {
      hint: 'Pass an existing JSON file as `--items @file.json`.',
      see: 'siqraft help question set-content',
      cause: error,
      exitCode: 3,
    });
  }

  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    throw new CommandError('args.items', 'The items file is not valid JSON.', {
      hint: 'Expected an array of `{type, value}` objects.',
      see: 'siqraft help question set-content',
      cause: error,
    });
  }

  const parsed = z.array(ContentItemParams).safeParse(raw);
  if (!parsed.success) {
    throw new CommandError('args.items', `Invalid content items: ${parsed.error.message}`, {
      hint: 'Each item is `{type, value}` with optional placement, durationMs, waitForFinish.',
      see: 'siqraft help question set-content',
    });
  }
  return parsed.data;
}

interface ContentFlagParams {
  readonly items?: ContentItemInput[] | undefined;
  readonly itemsFile?: string | undefined;
  readonly order?: readonly OrderedFlagValue[] | undefined;
}

const TYPE_BY_FLAG: Readonly<Record<string, string>> = {
  '--text': 'text',
  '--image': 'image',
  '--audio': 'audio',
  '--video': 'video',
  '--html': 'html',
};

function contentItems(params: ContentFlagParams): ContentItemInput[] {
  const hasOrder = params.order !== undefined;

  if (params.itemsFile !== undefined) {
    if (hasOrder || params.items !== undefined) {
      throw helpFor(
        'question set-content',
        '`--items` cannot be combined with the per-type content flags or `items`.',
      );
    }
    return parseItemsFile(params.itemsFile);
  }
  if (params.items !== undefined) {
    if (hasOrder) {
      throw helpFor(
        'question set-content',
        '`items` cannot be combined with the per-type content flags.',
      );
    }
    return [...params.items];
  }

  return (params.order ?? []).map(({ flag, value }) => {
    const type = TYPE_BY_FLAG[flag];
    if (type === undefined) {
      throw helpFor('question set-content', `Unknown content flag: ${flag}.`);
    }
    return flagItem(type, value);
  });
}

const contentOptions = [
  {
    key: 'order',
    flags: '--text <text>',
    description: 'text element; repeatable, keeps argv order',
    ordered: true,
  },
  {
    key: 'order',
    flags: '--image <media|url>',
    description: 'image element; repeatable, keeps argv order',
    ordered: true,
  },
  {
    key: 'order',
    flags: '--audio <media|url>',
    description: 'audio element; repeatable, keeps argv order',
    ordered: true,
  },
  {
    key: 'order',
    flags: '--video <media|url>',
    description: 'video element; repeatable, keeps argv order',
    ordered: true,
  },
  {
    key: 'order',
    flags: '--html <media|url>',
    description: 'html element; repeatable, keeps argv order',
    ordered: true,
  },
  {
    key: 'itemsFile',
    flags: '--items <source>',
    description: 'JSON array of items, `@file.json` or inline',
  },
] as const;

const contentParams = z.strictObject({
  ref: z.string().min(1),
  order: z.array(z.strictObject({ flag: z.string(), value: z.string() })).optional(),
  items: z.array(ContentItemParams).optional(),
  itemsFile: z.string().optional(),
});

function contentCommand(name: CommandName, answerPart: boolean) {
  const op = answerPart ? 'question.setAnswerContent' : 'question.setContent';
  const body = answerPart ? 'answer' : 'question';
  const command = name.join(' ');
  return defineCommand({
    name,
    summary:
      `Replace the ${body} content. Flag order equals element order ` +
      '(`--text A --image x.png --text B` gives A, image, B); `--items` keeps an explicit ' +
      'JSON order. `http(s)` links become external items; media names must exist. ' +
      'An empty list removes the content.',
    params: contentParams,
    examples: [
      {
        cli: `siqraft ${command} r1.t1.q1 --text "Текст" --image flag.png --file fixtures/examples/example.siq`,
        description: `Replace the ${body} with a text and an external image.`,
      },
    ],
    mutates: true,
    cli: {
      positionals: [{ key: 'ref', description: 'question path or #id', required: true }],
      options: contentOptions.map((option) => ({ ...option })),
    },
    run(backendArg, params) {
      const backend = requireBackend(backendArg);
      const question = requireKind(backend, params.ref, 'question', command);
      const items = contentItems(params).map((item) =>
        item.type !== 'text' && item.external !== true && /^https?:\/\//iu.test(item.value)
          ? { ...item, external: true as const }
          : item,
      );
      for (const item of items) {
        if (item.type !== 'text' && item.external !== true) {
          requireMedia(backend.pkg, item.type, item.value);
        }
      }
      return mutate(backend, [{ op, params: { question: { id: question.node.id }, items } }]);
    },
  });
}

export const questionSetContentCommand = contentCommand(['question', 'set-content'], false);
export const questionSetAnswerContentCommand = contentCommand(
  ['question', 'set-answer-content'],
  true,
);

/* --------------------------------------------------------------- answers */

export const questionSetAnswersCommand = defineCommand({
  name: ['question', 'set-answers'],
  summary:
    'Replace the right answers and, when given, the wrong answers. Repeating ' +
    '`--right`/`--wrong` replaces the whole list; `--clear-wrong` empties the wrong list.',
  params: z.strictObject({
    ref: z.string().min(1),
    right: z.array(z.string()).min(1),
    wrong: z.array(z.string()).optional(),
    clearWrong: z.boolean().optional(),
  }),
  examples: [
    {
      cli: 'siqraft question set-answers r1.t1.q1 --right "Париж" --wrong "Лондон" --file fixtures/examples/example.siq',
      description: 'Set one right and one wrong answer.',
    },
  ],
  mutates: true,
  cli: {
    positionals: [{ key: 'ref', description: 'question path or #id', required: true }],
    options: [
      {
        key: 'right',
        flags: '--right <text>',
        description: 'right answer; repeatable',
        repeatable: true,
      },
      {
        key: 'wrong',
        flags: '--wrong <text>',
        description: 'wrong answer; repeatable',
        repeatable: true,
      },
      { key: 'clearWrong', flags: '--clear-wrong', description: 'remove all wrong answers' },
    ],
  },
  run(backendArg, params) {
    const backend = requireBackend(backendArg);
    const command = 'question set-answers';
    if (params.clearWrong === true && params.wrong !== undefined) {
      throw new CommandError(
        'args.conflict',
        '`--wrong` cannot be combined with `--clear-wrong`.',
        {
          hint: 'Pass one or the other.',
          see: `siqraft help ${command}`,
        },
      );
    }
    const wrong = params.clearWrong === true ? [] : params.wrong;
    return mutate(backend, [
      {
        op: 'question.setAnswers',
        params: {
          question: commandNodeRef(backend.pkg, params.ref, backend.idsAcrossCalls, command),
          right: params.right,
          ...(wrong === undefined ? {} : { wrong }),
        },
      },
    ]);
  },
});

const answerTypeParams = z.strictObject({
  ref: z.string().min(1),
  answerType: z.enum(ANSWER_TYPES),
  option: z.array(z.string()).optional(),
  clearOption: z.boolean().optional(),
  deviation: z.number().int().optional(),
});

export const questionSetAnswerTypeCommand = defineCommand({
  name: ['question', 'set-answer-type'],
  summary:
    'Set how the answer is entered: text, number, point or select. `select` takes ' +
    'repeatable `--option`; number/point take `--deviation`.',
  params: answerTypeParams,
  examples: [
    {
      cli: 'siqraft question set-answer-type r1.t1.q1 select --option "A" --option "B" --file fixtures/examples/example.siq',
      description: 'Make the answer a choice between two options.',
    },
    {
      cli: 'siqraft question set-answer-type r1.t1.q1 number --deviation 1 --file fixtures/examples/example.siq',
      description: 'Accept a numeric answer within a tolerance of 1.',
    },
  ],
  mutates: true,
  cli: {
    positionals: [
      { key: 'ref', description: 'question path or #id', required: true },
      { key: 'answerType', description: 'text, number, point or select', required: true },
    ],
    options: [
      {
        key: 'option',
        flags: '--option <text>',
        description: 'select choice; repeatable',
        repeatable: true,
      },
      { key: 'clearOption', flags: '--clear-option', description: 'remove all select choices' },
      { key: 'deviation', flags: '--deviation <n>', description: 'number/point tolerance' },
    ],
  },
  run(backendArg, params) {
    const backend = requireBackend(backendArg);
    const command = 'question set-answer-type';
    if (params.clearOption === true && params.option !== undefined) {
      throw new CommandError(
        'args.conflict',
        '`--option` cannot be combined with `--clear-option`.',
        { hint: 'Pass one or the other.', see: `siqraft help ${command}` },
      );
    }
    if (params.answerType !== 'select' && (params.option !== undefined || params.clearOption)) {
      throw new CommandError('args.flagNotAllowed', '`--option` is only used by "select".', {
        hint: 'Use `select` to set choices.',
        see: `siqraft help ${command}`,
      });
    }
    if (
      params.deviation !== undefined &&
      params.answerType !== 'number' &&
      params.answerType !== 'point'
    ) {
      throw new CommandError(
        'args.flagNotAllowed',
        '`--deviation` is only used by "number" and "point".',
        {
          hint: 'Pick a numeric or point answer type to set a tolerance.',
          see: `siqraft help ${command}`,
        },
      );
    }

    const options = params.clearOption === true ? [] : params.option;
    return mutate(backend, [
      {
        op: 'question.setAnswerType',
        params: {
          question: commandNodeRef(backend.pkg, params.ref, backend.idsAcrossCalls, command),
          answerType: params.answerType,
          ...(options === undefined ? {} : { options }),
          ...(params.deviation === undefined ? {} : { deviation: params.deviation }),
        },
      },
    ]);
  },
});

/* ------------------------------------------------------------------ info */

interface InfoFlagParams {
  readonly ref: string;
  readonly author?: readonly string[] | undefined;
  readonly source?: readonly string[] | undefined;
  readonly comment?: string | undefined;
  readonly showmanComment?: string | undefined;
  readonly clearAuthor?: boolean | undefined;
  readonly clearSource?: boolean | undefined;
  readonly clearComment?: boolean | undefined;
  readonly clearShowmanComment?: boolean | undefined;
}

function infoPatch(params: InfoFlagParams, command: string): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  const conflict = (flag: string, clearFlag: string): never => {
    throw new CommandError(
      'args.conflict',
      `\`--${flag}\` cannot be combined with \`--${clearFlag}\`.`,
      { hint: 'Pass one or the other.', see: `siqraft help ${command}` },
    );
  };

  if (params.clearAuthor === true) {
    if (params.author !== undefined) conflict('author', 'clear-author');
    patch.authors = [];
  } else if (params.author !== undefined) {
    patch.authors = params.author;
  }

  if (params.clearSource === true) {
    if (params.source !== undefined) conflict('source', 'clear-source');
    patch.sources = [];
  } else if (params.source !== undefined) {
    patch.sources = params.source;
  }

  if (params.clearComment === true) {
    if (params.comment !== undefined) conflict('comment', 'clear-comment');
    patch.comments = '';
  } else if (params.comment !== undefined) {
    patch.comments = params.comment;
  }

  if (params.clearShowmanComment === true) {
    if (params.showmanComment !== undefined) conflict('showman-comment', 'clear-showman-comment');
    patch.showmanComments = '';
  } else if (params.showmanComment !== undefined) {
    patch.showmanComments = params.showmanComment;
  }

  if (Object.keys(patch).length === 0) {
    throw new CommandError('args.empty', 'Nothing to change.', {
      hint: 'Pass at least one of --author, --source, --comment, --showman-comment or a --clear flag.',
      see: `siqraft help ${command}`,
    });
  }
  return patch;
}

const infoParams = z.strictObject({
  ref: z.string().min(1),
  author: z.array(z.string()).optional(),
  source: z.array(z.string()).optional(),
  comment: z.string().optional(),
  showmanComment: z.string().optional(),
  clearAuthor: z.boolean().optional(),
  clearSource: z.boolean().optional(),
  clearComment: z.boolean().optional(),
  clearShowmanComment: z.boolean().optional(),
});

const infoOptions = [
  {
    key: 'author',
    flags: '--author <name>',
    description: 'author; repeatable, replaces the list',
    repeatable: true,
  },
  {
    key: 'source',
    flags: '--source <text>',
    description: 'source; repeatable, replaces the list',
    repeatable: true,
  },
  { key: 'comment', flags: '--comment <text>', description: 'comment' },
  { key: 'showmanComment', flags: '--showman-comment <text>', description: 'showman comment' },
  { key: 'clearAuthor', flags: '--clear-author', description: 'remove all authors' },
  { key: 'clearSource', flags: '--clear-source', description: 'remove all sources' },
  { key: 'clearComment', flags: '--clear-comment', description: 'clear the comment' },
  {
    key: 'clearShowmanComment',
    flags: '--clear-showman-comment',
    description: 'clear the showman comment',
  },
] as const;

function infoCommand(name: CommandName, kind: 'question' | 'theme' | 'round', op: string) {
  const command = name.join(' ');
  const exampleRef = kind === 'round' ? 'r1' : kind === 'theme' ? 'r1.t1' : 'r1.t1.q1';
  return defineCommand({
    name,
    summary:
      `Update ${kind} info: repeating \`--author\`/\`--source\` replaces the whole list, ` +
      '`--clear-author`/`--clear-source` empties it, and `--clear-comment`/`--clear-showman-comment` clears text.',
    params: infoParams,
    examples: [
      {
        cli: `siqraft ${command} ${exampleRef} --author "Автор" --comment "Комментарий" --file fixtures/examples/example.siq`,
        description: `Set the ${kind} authors and comment.`,
      },
    ],
    mutates: true,
    cli: {
      positionals: [{ key: 'ref', description: `${kind} path or #id`, required: true }],
      options: infoOptions.map((option) => ({ ...option })),
    },
    run(backendArg, params) {
      const backend = requireBackend(backendArg);
      const resolved = requireKind(backend, params.ref, kind, command);
      return mutate(backend, [
        { op, params: { node: { id: resolved.node.id }, ...infoPatch(params, command) } },
      ]);
    },
  });
}

export const questionSetInfoCommand = infoCommand(
  ['question', 'set-info'],
  'question',
  'question.setInfo',
);
export const themeSetInfoCommand = infoCommand(['theme', 'set-info'], 'theme', 'theme.setInfo');
export const roundSetInfoCommand = infoCommand(['round', 'set-info'], 'round', 'round.setInfo');

export const questionCommandDefinitions = [
  questionSetPriceCommand,
  questionSetTypeCommand,
  questionSetTextCommand,
  questionSetContentCommand,
  questionSetAnswerContentCommand,
  questionSetAnswersCommand,
  questionSetAnswerTypeCommand,
  questionSetInfoCommand,
  themeSetInfoCommand,
  roundSetInfoCommand,
] as const;
