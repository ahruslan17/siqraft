import { describe, expect, it } from 'vitest';
import {
  coreRegistry,
  createEmptyPackage,
  createIdGenerator,
  Doc,
  type CreatedRef,
  type JournalEntry,
} from '@siqraft/core';

import { toPackageJson } from '../backend/package-json.js';
import {
  agentName,
  authorKind,
  changeSummary,
  groupHistory,
  opTitleKey,
  refLabel,
  refNodeId,
} from './model.js';

function createdId(ref: CreatedRef | undefined): string {
  if (ref === undefined || !('id' in ref)) {
    throw new Error('Expected a created node');
  }
  return ref.id;
}

const nextId = createIdGenerator();
const doc = new Doc(createEmptyPackage(nextId, 'Test'), coreRegistry, { newId: nextId });
const roundId = createdId(
  doc.apply({ op: 'round.add', params: { name: 'Round' } }, { author: 'user' }).created,
);
const themeId = createdId(
  doc.apply(
    { op: 'theme.add', params: { round: { id: roundId }, name: 'Theme' } },
    { author: 'user' },
  ).created,
);
const questionId = createdId(
  doc.apply(
    {
      op: 'question.add',
      params: { theme: { id: themeId }, price: 100, text: 'Question', answers: ['Yes'] },
    },
    { author: 'user' },
  ).created,
);
const pkg = toPackageJson(doc.pkg);

function entry(seq: number, group: string, op: string, changedId: string): JournalEntry {
  return {
    seq,
    call: { op, params: {} },
    inverse: { op, params: {} },
    author: 'user',
    group,
    changed: [{ id: changedId }],
  };
}

describe('history model', () => {
  it('groups entries by journal group and returns newest groups first', () => {
    const groups = groupHistory([
      entry(1, 'g1', 'first', roundId),
      entry(2, 'g2', 'second', themeId),
      entry(3, 'g2', 'third', questionId),
      entry(4, 'g3', 'fourth', roundId),
    ]);

    expect(groups.map((group) => group.id)).toEqual(['g3', 'g2', 'g1']);
    expect(groups[1]?.entries).toHaveLength(2);
    expect(groups[1]?.firstSeq).toBe(2);
    expect(groups[1]?.lastSeq).toBe(3);
  });

  it('splits authors into user, agent and cli kinds', () => {
    expect(authorKind('user')).toBe('user');
    expect(authorKind('cli')).toBe('cli');
    expect(authorKind('agent:test')).toBe('agent');
    expect(agentName('agent:claude-code')).toBe('Claude Code');
    expect(agentName('agent:test')).toBe('test');
  });

  it('resolves node ids and paths to display labels', () => {
    expect(refLabel(pkg, { id: questionId })).toBe('Round / Theme / 100');
    expect(refLabel(pkg, { path: 'r1.t1' })).toBe('r1.t1');
    expect(refNodeId(pkg, { path: 'r1.t1.q1' })).toBe(questionId);
    expect(refNodeId(pkg, { path: 'r1' })).toBe(roundId);
    expect(refNodeId(pkg, { path: 'pkg' })).toBe(pkg.id);
  });

  it('has a human title for every internal operation in the core registry', () => {
    const internal = coreRegistry
      .list({ includeInternal: true })
      .filter((def) => def.internal === true);

    expect(internal.length).toBeGreaterThan(0);
    for (const def of internal) {
      expect(opTitleKey(def.name), `Missing history title for ${def.name}`).not.toBeNull();
    }
  });

  it('maps operations to human titles and cheap before/after summaries', () => {
    expect(opTitleKey('question.setPrice')).toBe('opQuestionSetPrice');
    expect(opTitleKey('round.rename')).toBe('opRoundRename');
    expect(opTitleKey('_question.set')).toBe('historyChangeQuestion');
    expect(opTitleKey('_package.setLogo')).toBe('opPackageSetMeta');
    expect(opTitleKey('custom.op')).toBeNull();

    const price: JournalEntry = {
      seq: 1,
      group: 'g1',
      author: 'user',
      changed: [{ id: questionId }],
      call: { op: 'question.setPrice', params: { question: { id: questionId }, price: 300 } },
      inverse: {
        op: '_question.set',
        params: { question: { id: questionId }, value: { price: 200 } },
      },
    };
    expect(changeSummary(price)).toBe('200 → 300');

    const rename: JournalEntry = {
      seq: 2,
      group: 'g2',
      author: 'user',
      changed: [{ id: themeId }],
      call: { op: 'theme.rename', params: { theme: { id: themeId }, name: 'Новая' } },
      inverse: { op: 'theme.rename', params: { theme: { id: themeId }, name: 'Старая' } },
    };
    expect(changeSummary(rename)).toBe('Старая → Новая');
  });
});
