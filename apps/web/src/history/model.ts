import type { Author, JournalEntry, NodeRef, OpCall } from '@siqraft/core';
import type { PackageJson } from '@siqraft/protocol';

import { nodeBreadcrumb } from '../lib/breadcrumb.js';
import type { MessageKey } from '../i18n/ru.js';

export type HistoryAuthorKind = 'user' | 'agent' | 'cli';

/** One journal group as shown in the history panel. */
export interface HistoryGroup {
  readonly id: string;
  readonly author: Author;
  readonly kind: HistoryAuthorKind;
  readonly entries: readonly JournalEntry[];
  readonly firstSeq: number;
  readonly lastSeq: number;
  /** Title of the group, for example the prompt of an agent turn. */
  readonly label?: string;
}

export function authorKind(author: Author): HistoryAuthorKind {
  if (author === 'user') {
    return 'user';
  }
  if (author === 'cli') {
    return 'cli';
  }
  return 'agent';
}

const AGENT_PROFILE_TITLES: Readonly<Record<string, string>> = {
  'claude-code': 'Claude Code',
  codex: 'Codex CLI',
  'gemini-cli': 'Gemini CLI',
  opencode: 'OpenCode',
  'qwen-code': 'Qwen Code',
};

/** Short agent name for badges and filters; sessions fall back to their id. */
export function agentName(author: string): string {
  const name = author.startsWith('agent:') ? author.slice('agent:'.length) : author;
  return AGENT_PROFILE_TITLES[name] ?? (name === '' ? author : name);
}

/**
 * Groups journal entries by their `group` id, keeping the order inside each
 * group and returning the newest group first (the mockup order).
 */
export function groupHistory(entries: readonly JournalEntry[]): HistoryGroup[] {
  const grouped = new Map<string, JournalEntry[]>();
  for (const entry of entries) {
    const list = grouped.get(entry.group);
    if (list === undefined) {
      grouped.set(entry.group, [entry]);
    } else {
      list.push(entry);
    }
  }

  return [...grouped.entries()]
    .flatMap(([id, groupEntries]): HistoryGroup[] => {
      const first = groupEntries[0];
      const last = groupEntries[groupEntries.length - 1];
      if (first === undefined || last === undefined) {
        return [];
      }
      const label = groupEntries.find((entry) => entry.label !== undefined)?.label;
      return [
        {
          id,
          author: last.author,
          kind: authorKind(last.author),
          entries: groupEntries,
          firstSeq: first.seq,
          lastSeq: last.seq,
          ...(label === undefined ? {} : { label }),
        },
      ];
    })
    .reverse();
}

/** Resolves a history node reference to the current in-memory id. */
export function refNodeId(pkg: PackageJson, ref: NodeRef): string | undefined {
  if ('id' in ref) {
    return ref.id;
  }
  if (ref.path === '' || ref.path === 'pkg') {
    return pkg.id;
  }

  const parts = ref.path.split('.');
  const round = pkg.rounds[Number(parts[0]?.slice(1)) - 1];
  if (parts.length === 1) {
    return round?.id;
  }
  const theme = round?.themes[Number(parts[1]?.slice(1)) - 1];
  if (parts.length === 2) {
    return theme?.id;
  }
  return theme?.questions[Number(parts[2]?.slice(1)) - 1]?.id;
}

/** Short node label for a journal reference: a mockup breadcrumb, else a path. */
export function refLabel(pkg: PackageJson, ref: NodeRef): string {
  if ('path' in ref) {
    return ref.path === '' || ref.path === 'pkg' ? pkg.name : ref.path;
  }
  return nodeBreadcrumb(pkg, ref.id) ?? ref.id;
}

/** Node paths touched by one journal entry, without duplicates. */
export function changedLabels(pkg: PackageJson, entry: JournalEntry): string[] {
  return [...new Set(entry.changed.map((ref) => refLabel(pkg, ref)))];
}

const OP_TITLE_KEYS: Readonly<Record<string, MessageKey>> = {
  batch: 'opBatch',
  'content.setText': 'opContentSetText',
  'media.add': 'opMediaAdd',
  'media.remove': 'opMediaRemove',
  'media.rename': 'opMediaRename',
  'package.setGlobal': 'opPackageSetGlobal',
  'package.setInfo': 'opPackageSetInfo',
  'package.setMeta': 'opPackageSetMeta',
  'package.setQuality': 'opPackageSetQuality',
  'question.add': 'opQuestionAdd',
  'question.move': 'opQuestionMove',
  'question.remove': 'opQuestionRemove',
  'question.setAnswers': 'opQuestionSetAnswers',
  'question.setAnswerType': 'opQuestionSetAnswerType',
  'question.setInfo': 'opQuestionSetInfo',
  'question.setPrice': 'opQuestionSetPrice',
  'question.setType': 'opQuestionSetType',
  'question.setTypeParams': 'opQuestionSetTypeParams',
  'round.add': 'opRoundAdd',
  'round.move': 'opRoundMove',
  'round.remove': 'opRoundRemove',
  'round.rename': 'opRoundRename',
  'round.setInfo': 'opRoundSetInfo',
  'round.setType': 'opRoundSetType',
  'theme.add': 'opThemeAdd',
  'theme.move': 'opThemeMove',
  'theme.remove': 'opThemeRemove',
  'theme.rename': 'opThemeRename',
  'theme.setInfo': 'opThemeSetInfo',
  _package: 'opPackageSetMeta',
  _question: 'historyChangeQuestion',
  _round: 'historyChangeRound',
  _theme: 'historyChangeTheme',
  _media: 'historyChangeMedia',
};

/**
 * i18n key for the human title of an operation. Internal `_...` ops are shown
 * as a generic change of their node kind: the journal does not keep the public
 * operation that produced them after an undo/redo.
 */
export function opTitleKey(op: string): MessageKey | null {
  const exact = OP_TITLE_KEYS[op];
  if (exact !== undefined) {
    return exact;
  }
  const prefix = op.split('.')[0];
  return prefix === undefined ? null : (OP_TITLE_KEYS[prefix] ?? null);
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return value !== null && typeof value === 'object';
}

/** Reads a top-level param, or the same key inside an internal `value` payload. */
function paramValue(call: OpCall, key: string): unknown {
  if (!isRecord(call.params)) {
    return undefined;
  }
  if (key in call.params) {
    return call.params[key];
  }
  const value = call.params['value'];
  return isRecord(value) ? value[key] : undefined;
}

/**
 * Cheap before/after summary for the fields that read well in the mockup:
 * question price and node name. Anything else falls back to a change count.
 */
export function changeSummary(entry: JournalEntry): string | null {
  for (const key of ['price', 'name']) {
    const before = paramValue(entry.inverse, key);
    const after = paramValue(entry.call, key);
    if (
      (typeof before === 'number' || typeof before === 'string') &&
      (typeof after === 'number' || typeof after === 'string') &&
      before !== after
    ) {
      return `${String(before)} → ${String(after)}`;
    }
  }
  return null;
}
