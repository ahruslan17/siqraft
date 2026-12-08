import type { Author, JournalEntry, NodeRef } from '@siqraft/core';
import type { PackageJson } from '@siqraft/protocol';

export type HistoryAuthorKind = 'user' | 'agent' | 'cli';

/** One journal group as shown in the history panel. */
export interface HistoryGroup {
  readonly id: string;
  readonly author: Author;
  readonly kind: HistoryAuthorKind;
  readonly entries: readonly JournalEntry[];
  readonly firstSeq: number;
  readonly lastSeq: number;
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
      return [
        {
          id,
          author: last.author,
          kind: authorKind(last.author),
          entries: groupEntries,
          firstSeq: first.seq,
          lastSeq: last.seq,
        },
      ];
    })
    .reverse();
}

/** Canonical path of a node id in the mirrored package. */
export function pathOfNode(pkg: PackageJson, id: string): string | undefined {
  if (pkg.id === id) {
    return '';
  }
  for (const [roundIndex, round] of pkg.rounds.entries()) {
    const roundPath = `r${roundIndex + 1}`;
    if (round.id === id) {
      return roundPath;
    }
    for (const [themeIndex, theme] of round.themes.entries()) {
      const themePath = `${roundPath}.t${themeIndex + 1}`;
      if (theme.id === id) {
        return themePath;
      }
      for (const [questionIndex, question] of theme.questions.entries()) {
        if (question.id === id) {
          return `${themePath}.q${questionIndex + 1}`;
        }
      }
    }
  }
  return undefined;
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

/** Short node label for a journal reference: a canonical path, else a node id. */
export function refLabel(pkg: PackageJson, ref: NodeRef): string {
  if ('path' in ref) {
    return ref.path === '' || ref.path === 'pkg' ? 'pkg' : ref.path;
  }
  return pathOfNode(pkg, ref.id) ?? ref.id;
}

/** Node paths touched by one journal entry, without duplicates. */
export function changedLabels(pkg: PackageJson, entry: JournalEntry): string[] {
  return [...new Set(entry.changed.map((ref) => refLabel(pkg, ref)))];
}
