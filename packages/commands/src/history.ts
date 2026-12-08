import type { Issue } from '@siqraft/core';
import { z } from 'zod';

import type { CommandBackend, HistoryReport, SaveReport } from './backend.js';
import { defineCommand } from './command.js';
import { CommandError } from './errors.js';

function requireBackend(backend: CommandBackend | undefined): CommandBackend {
  if (backend === undefined) {
    throw new CommandError('internal', 'This command needs a document target.');
  }
  return backend;
}

function historyResult(
  report: HistoryReport | undefined,
  nothingHint: string,
): {
  kind: 'mutation';
  changed: readonly { id: string; path: string }[];
  issues: readonly Issue[];
  hint: string;
} {
  if (report === undefined) {
    return { kind: 'mutation', changed: [], issues: [], hint: nothingHint };
  }
  return {
    kind: 'mutation',
    changed: report.changed,
    issues: report.issues,
    hint: `Journal step ${String(report.seq)}.`,
  };
}

const historyParams = z.strictObject({
  limit: z.number().int().positive().optional(),
  author: z.string().min(1).optional(),
});

export const historyCommand = defineCommand({
  name: ['history'],
  summary: 'Print the document journal: sequence, author, group and changed nodes.',
  params: historyParams,
  examples: [
    {
      cli: 'siqraft history --limit 10',
      description: 'Show the ten latest journal entries of the open document.',
      expectError: 'history.fileMode',
    },
    {
      cli: 'siqraft history --author agent:session --json',
      description: 'Filter one agent session’s entries as JSON.',
      expectError: 'history.fileMode',
    },
  ],
  mutates: false,
  cli: {
    positionals: [],
    options: [
      { key: 'limit', flags: '--limit <count>', description: 'show at most N latest entries' },
      { key: 'author', flags: '--author <author>', description: 'filter by journal author' },
    ],
  },
  async run(backendArg, params) {
    const backend = requireBackend(backendArg);
    const entries = await backend.history({
      ...(params.limit === undefined ? {} : { limit: params.limit }),
      ...(params.author === undefined ? {} : { author: params.author }),
    });
    return { kind: 'read', data: entries };
  },
});

export const undoCommand = defineCommand({
  name: ['undo'],
  summary: 'Undo the newest journal group of the open document.',
  params: z.strictObject({}),
  examples: [
    {
      cli: 'siqraft undo',
      description: 'Undo the most recent change group, like the app’s Undo button.',
      expectError: 'history.fileMode',
    },
  ],
  mutates: true,
  cli: { positionals: [] },
  async run(backendArg) {
    return historyResult(await requireBackend(backendArg).undo(), 'Nothing to undo.');
  },
});

export const redoCommand = defineCommand({
  name: ['redo'],
  summary: 'Redo the most recently undone journal group.',
  params: z.strictObject({}),
  examples: [
    {
      cli: 'siqraft redo',
      description: 'Redo the group the last undo stepped over.',
      expectError: 'history.fileMode',
    },
  ],
  mutates: true,
  cli: { positionals: [] },
  async run(backendArg) {
    return historyResult(await requireBackend(backendArg).redo(), 'Nothing to redo.');
  },
});

const revertParams = z.strictObject({ group: z.string().min(1) });

export const revertCommand = defineCommand({
  name: ['revert'],
  summary: 'Revert one journal group (an agent turn) as a whole.',
  params: revertParams,
  examples: [
    {
      cli: 'siqraft revert turn-3-ab12cd34',
      description: 'Roll back every change of that turn as one new journal group.',
      expectError: 'history.fileMode',
    },
  ],
  mutates: true,
  cli: {
    positionals: [{ key: 'group', description: 'journal group id from `history`', required: true }],
  },
  async run(backendArg, params) {
    return historyResult(
      await requireBackend(backendArg).revert(params.group),
      `No group to revert: ${params.group}.`,
    );
  },
});

const saveParams = z.strictObject({
  as: z.string().min(1).optional(),
  allowErrors: z.boolean().optional(),
});

export const saveCommand = defineCommand({
  name: ['save'],
  summary: 'Write the open document after the user confirms the save in the app.',
  params: saveParams,
  examples: [
    {
      cli: 'siqraft save',
      description: 'Ask the user to save the document to its current file.',
    },
  ],
  mutates: false,
  cli: {
    positionals: [],
    options: [
      { key: 'as', flags: '--as <path>', description: 'target path chosen by the user' },
      {
        key: 'allowErrors',
        flags: '--allow-errors',
        description: 'write despite validation errors',
      },
    ],
  },
  async run(backendArg, params) {
    const backend = requireBackend(backendArg);
    const report: SaveReport = await backend.save({
      ...(params.as === undefined ? {} : { path: params.as }),
      ...(params.allowErrors === true ? { allowErrors: true } : {}),
    });
    return { kind: 'issues', issues: report.issues, data: report };
  },
});

export const historyCommandDefinitions = [
  historyCommand,
  undoCommand,
  redoCommand,
  revertCommand,
  saveCommand,
] as const;
