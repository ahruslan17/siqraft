import {
  GlobalAuthorSchema,
  GlobalSourceSchema,
  type GlobalAuthor,
  type GlobalSource,
  type OpCall,
} from '@siqraft/core';
import { z } from 'zod';

import { defineCommand } from './command.js';
import { CommandError } from './errors.js';
import { mutate, requireBackend } from './structure.js';

function conflict(command: string, flag: string, clearFlag: string): never {
  throw new CommandError(
    'args.conflict',
    `\`--${flag}\` cannot be combined with \`--${clearFlag}\`.`,
    { hint: 'Pass one or the other.', see: `siqraft help ${command}` },
  );
}

function parseGlobalAuthor(value: string, index: number): GlobalAuthor {
  if (value.trim().startsWith('{')) {
    let raw: unknown;
    try {
      raw = JSON.parse(value);
    } catch (error) {
      throw new CommandError('args.globalAuthor', 'Invalid global author JSON.', {
        hint: 'Pass a JSON object or a plain name.',
        see: 'siqraft help package set',
        cause: error,
      });
    }
    const parsed = GlobalAuthorSchema.safeParse(raw);
    if (!parsed.success) {
      throw new CommandError(
        'args.globalAuthor',
        `Invalid global author: ${parsed.error.message}`,
        {
          hint: 'Expected {id, name, secondName, surname, country, city}.',
          see: 'siqraft help package set',
        },
      );
    }
    return parsed.data;
  }

  // Plain name shorthand: fill the remaining structured fields with empties.
  return {
    id: `a${String(index + 1)}`,
    name: value,
    secondName: '',
    surname: '',
    country: '',
    city: '',
  };
}

function parseGlobalSource(value: string): GlobalSource {
  let raw: unknown;
  try {
    raw = JSON.parse(value);
  } catch (error) {
    throw new CommandError('args.globalSource', 'A global source must be a JSON object.', {
      hint: 'Expected {id, author, title, year, publish, city}; use single quotes around the JSON.',
      see: 'siqraft help package set',
      cause: error,
    });
  }
  const parsed = GlobalSourceSchema.safeParse(raw);
  if (!parsed.success) {
    throw new CommandError('args.globalSource', `Invalid global source: ${parsed.error.message}`, {
      hint: 'Expected {id, author, title, year, publish, city}.',
      see: 'siqraft help package set',
    });
  }
  return parsed.data;
}

const packageSetParams = z.strictObject({
  name: z.string().optional(),
  packageId: z.string().optional(),
  restriction: z.string().optional(),
  date: z.string().optional(),
  publisher: z.string().optional(),
  contactUri: z.string().optional(),
  difficulty: z.number().int().min(0).max(10).optional(),
  language: z.string().optional(),
  tags: z.array(z.string()).optional(),
  clearTag: z.boolean().optional(),
  logo: z.string().optional(),
  clearLogo: z.boolean().optional(),
  quality: z.boolean().optional(),
  globalAuthor: z.array(z.string()).optional(),
  clearGlobalAuthor: z.boolean().optional(),
  globalSource: z.array(z.string()).optional(),
  clearGlobalSource: z.boolean().optional(),
});

export const packageSetCommand = defineCommand({
  name: ['package', 'set'],
  summary:
    'Update package metadata, quality and global authors/sources in one batch. ' +
    '`--tag`, `--global-author` and `--global-source` replace their whole lists; ' +
    '`--clear-tag`, `--clear-global-author` and `--clear-global-source` empty them. ' +
    'A global author is a plain name or a JSON object; a global source is JSON.',
  params: packageSetParams,
  examples: [
    {
      cli: 'siqraft package set --name "Новый пакет" --difficulty 5 --language ru-RU --tag "тег" --file fixtures/examples/example.siq',
      description: 'Set the package name, difficulty, language and a tag.',
    },
    {
      cli: 'siqraft package set --clear-tag --quality true --file fixtures/examples/example.siq',
      description: 'Remove every tag and mark the package as high quality.',
    },
  ],
  mutates: true,
  cli: {
    positionals: [],
    options: [
      { key: 'name', flags: '--name <text>', description: 'package name' },
      { key: 'packageId', flags: '--id <text>', description: 'XML package id' },
      { key: 'restriction', flags: '--restriction <text>', description: 'restriction text' },
      { key: 'date', flags: '--date <text>', description: 'date text' },
      { key: 'publisher', flags: '--publisher <text>', description: 'publisher' },
      { key: 'contactUri', flags: '--contact <text>', description: 'contact URI' },
      { key: 'difficulty', flags: '--difficulty <n>', description: 'difficulty 0..10' },
      { key: 'language', flags: '--language <text>', description: 'language code' },
      {
        key: 'tags',
        flags: '--tag <text>',
        description: 'tag; repeatable, replaces the list',
        repeatable: true,
      },
      { key: 'clearTag', flags: '--clear-tag', description: 'remove every tag' },
      { key: 'logo', flags: '--logo <media>', description: 'Images media name or URL' },
      { key: 'clearLogo', flags: '--clear-logo', description: 'clear the logo' },
      { key: 'quality', flags: '--quality <true|false>', description: 'quality flag' },
      {
        key: 'globalAuthor',
        flags: '--global-author <name|json>',
        description: 'global author; repeatable',
        repeatable: true,
      },
      {
        key: 'clearGlobalAuthor',
        flags: '--clear-global-author',
        description: 'remove all global authors',
      },
      {
        key: 'globalSource',
        flags: '--global-source <json>',
        description: 'global source JSON; repeatable',
        repeatable: true,
      },
      {
        key: 'clearGlobalSource',
        flags: '--clear-global-source',
        description: 'remove all global sources',
      },
    ],
  },
  run(backendArg, params) {
    const backend = requireBackend(backendArg);
    const command = 'package set';
    const calls: OpCall[] = [];
    const meta: Record<string, unknown> = {};

    const scalars = [
      'name',
      'packageId',
      'restriction',
      'date',
      'publisher',
      'contactUri',
      'difficulty',
      'language',
    ] as const;
    for (const key of scalars) {
      const value = params[key];
      if (value !== undefined) {
        meta[key] = value;
      }
    }

    if (params.clearTag === true) {
      if (params.tags !== undefined) conflict(command, 'tag', 'clear-tag');
      meta.tags = [];
    } else if (params.tags !== undefined) {
      meta.tags = params.tags;
    }

    if (params.clearLogo === true) {
      if (params.logo !== undefined) conflict(command, 'logo', 'clear-logo');
      meta.logo = null;
    } else if (params.logo !== undefined) {
      meta.logo = params.logo;
    }

    if (Object.keys(meta).length > 0) {
      calls.push({ op: 'package.setMeta', params: meta });
    }
    if (params.quality !== undefined) {
      calls.push({ op: 'package.setQuality', params: { quality: params.quality } });
    }

    const global: Record<string, unknown> = {};
    if (params.clearGlobalAuthor === true) {
      if (params.globalAuthor !== undefined) {
        conflict(command, 'global-author', 'clear-global-author');
      }
      global.authors = [];
    } else if (params.globalAuthor !== undefined) {
      global.authors = params.globalAuthor.map(parseGlobalAuthor);
    }
    if (params.clearGlobalSource === true) {
      if (params.globalSource !== undefined) {
        conflict(command, 'global-source', 'clear-global-source');
      }
      global.sources = [];
    } else if (params.globalSource !== undefined) {
      global.sources = params.globalSource.map(parseGlobalSource);
    }
    if (Object.keys(global).length > 0) {
      calls.push({ op: 'package.setGlobal', params: global });
    }

    if (calls.length === 0) {
      throw new CommandError('args.empty', 'Nothing to change.', {
        hint: 'Pass at least one package field or a --clear flag.',
        see: `siqraft help ${command}`,
      });
    }
    return mutate(backend, calls);
  },
});

const packageSetInfoParams = z.strictObject({
  author: z.array(z.string()).optional(),
  source: z.array(z.string()).optional(),
  comment: z.string().optional(),
  showmanComment: z.string().optional(),
  clearAuthor: z.boolean().optional(),
  clearSource: z.boolean().optional(),
  clearComment: z.boolean().optional(),
  clearShowmanComment: z.boolean().optional(),
});

export const packageSetInfoCommand = defineCommand({
  name: ['package', 'set-info'],
  summary:
    'Update package info. Repeating `--author`/`--source` replaces the whole list; ' +
    '`--clear-author`/`--clear-source` empties it; `--clear-comment` clears text.',
  params: packageSetInfoParams,
  examples: [
    {
      cli: 'siqraft package set-info --author "Автор" --comment "Комментарий" --file fixtures/examples/example.siq',
      description: 'Set the package authors and comment.',
    },
    {
      cli: 'siqraft package set-info --clear-source --file fixtures/examples/example.siq',
      description: 'Remove every package source.',
    },
  ],
  mutates: true,
  cli: {
    positionals: [],
    options: [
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
    ],
  },
  run(backendArg, params) {
    const backend = requireBackend(backendArg);
    const command = 'package set-info';
    const patch: Record<string, unknown> = {};

    if (params.clearAuthor === true) {
      if (params.author !== undefined) conflict(command, 'author', 'clear-author');
      patch.authors = [];
    } else if (params.author !== undefined) {
      patch.authors = params.author;
    }

    if (params.clearSource === true) {
      if (params.source !== undefined) conflict(command, 'source', 'clear-source');
      patch.sources = [];
    } else if (params.source !== undefined) {
      patch.sources = params.source;
    }

    if (params.clearComment === true) {
      if (params.comment !== undefined) conflict(command, 'comment', 'clear-comment');
      patch.comments = '';
    } else if (params.comment !== undefined) {
      patch.comments = params.comment;
    }

    if (params.clearShowmanComment === true) {
      if (params.showmanComment !== undefined) {
        conflict(command, 'showman-comment', 'clear-showman-comment');
      }
      patch.showmanComments = '';
    } else if (params.showmanComment !== undefined) {
      patch.showmanComments = params.showmanComment;
    }

    if (Object.keys(patch).length === 0) {
      throw new CommandError('args.empty', 'Nothing to change.', {
        hint: 'Pass at least one info field or a --clear flag.',
        see: `siqraft help ${command}`,
      });
    }
    return mutate(backend, [{ op: 'package.setInfo', params: patch }]);
  },
});

const packageSetCreditParams = z.strictObject({ enabled: z.boolean() });

export const packageSetCreditCommand = defineCommand({
  name: ['package', 'set-credit'],
  summary:
    'Add or remove the Siqraft credit block in package comments. ' +
    'Adding is idempotent, keeps user text and leaves a hand-edited block untouched.',
  params: packageSetCreditParams,
  examples: [
    {
      cli: 'siqraft package set-credit --enabled true --file fixtures/examples/example.siq',
      description: 'Add the credit block to the package comment.',
    },
    {
      cli: 'siqraft package set-credit --enabled false --file fixtures/examples/example.siq',
      description: 'Remove only the exact credit block.',
    },
  ],
  mutates: true,
  cli: {
    positionals: [],
    options: [
      {
        key: 'enabled',
        flags: '--enabled <true|false>',
        description: 'add (true) or remove (false) the credit block',
      },
    ],
  },
  run(backendArg, params) {
    const backend = requireBackend(backendArg);
    return mutate(backend, [{ op: 'package.setCredit', params: { enabled: params.enabled } }]);
  },
});

export const packageCommandDefinitions = [
  packageSetCommand,
  packageSetInfoCommand,
  packageSetCreditCommand,
] as const;
