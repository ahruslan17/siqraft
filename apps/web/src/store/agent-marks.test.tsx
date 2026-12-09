/* eslint-disable @typescript-eslint/require-await -- the fake backend mirrors the async
   UiBackend contract over synchronous core calls, exactly like InProcessBackend. */
// @vitest-environment jsdom
import { useSyncExternalStore } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import {
  Doc,
  coreRegistry,
  createEmptyPackage,
  createIdGenerator,
  type Author,
  type CreatedRef,
  type NodeRef,
} from '@siqraft/core';
import type { EventHandlers, EventName, EventParams, MethodParams } from '@siqraft/protocol';
import { OpCallSchema } from '@siqraft/protocol';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { toPackageJson } from '../backend/package-json.js';
import type { UiBackend } from '../backend/types.js';
import { I18nProvider } from '../i18n/index.js';
import { TreePanel } from '../tree/TreePanel.js';
import { BackendDocStore } from './store.js';

function createdId(ref: CreatedRef | undefined): string {
  if (ref === undefined || !('id' in ref)) {
    throw new Error('Expected a created node');
  }
  return ref.id;
}

function questionIdAt(ids: readonly string[], index: number): string {
  const id = ids[index];
  if (id === undefined) {
    throw new Error(`Expected question ${index}`);
  }
  return id;
}

/**
 * The in-process backend records every UI call as one agent turn, so this test
 * drives a real `Doc` and marks its writes with a configurable agent author.
 * Refreshes still go through the same `doc.changed` events the real backend
 * emits.
 */
class JournalBackend {
  readonly kind = 'inprocess' as const;
  author: Author = 'agent:test';
  private readonly handlers = new Map<EventName, Set<(params: never) => void>>();

  constructor(readonly doc: Doc) {}

  on<E extends EventName>(event: E, handler: EventHandlers[E]): () => void {
    let set = this.handlers.get(event);
    if (set === undefined) {
      set = new Set();
      this.handlers.set(event, set);
    }
    set.add(handler);
    return () => {
      set.delete(handler);
    };
  }

  dispose(): void {
    this.handlers.clear();
  }

  async 'doc.list'(): Promise<{ docs: { docId: string; name: string; dirty: boolean }[] }> {
    return { docs: [{ docId: 'doc-1', name: 'Метки', dirty: this.doc.seq > 0 }] };
  }

  async 'doc.snapshot'(): Promise<{ seq: number; package: ReturnType<typeof toPackageJson> }> {
    return { seq: this.doc.seq, package: toPackageJson(this.doc.pkg) };
  }

  async 'doc.history'(): Promise<ReturnType<Doc['entries']>> {
    return [...this.doc.entries()];
  }

  async 'doc.query'(): Promise<unknown> {
    throw new Error('Queries are not used by the marks test');
  }

  async 'doc.apply'(params: MethodParams<'doc.apply'>): Promise<{
    seq: number;
    changed: readonly NodeRef[];
    created?: NodeRef;
  }> {
    const meta = {
      author: this.author,
      group: params.group ?? 'turn-1',
      label: 'Сделай тему про Прагу',
    };
    const result = this.doc.apply(OpCallSchema.parse(params.call), meta);
    const created = result.created;
    this.emitChanged(meta.author);
    return {
      seq: this.doc.seq,
      changed: result.changed,
      ...(created !== undefined && !('category' in created) ? { created } : {}),
    };
  }

  async 'doc.undo'(): Promise<{ seq: number } | null> {
    const undone = this.doc.undo();
    this.emitChanged('user');
    return undone === undefined ? null : { seq: this.doc.seq };
  }

  async 'doc.redo'(): Promise<{ seq: number } | null> {
    const redone = this.doc.redo();
    this.emitChanged('user');
    return redone === undefined ? null : { seq: this.doc.seq };
  }

  async 'doc.revertGroup'(params: MethodParams<'doc.revertGroup'>): Promise<{ seq: number }> {
    this.doc.revertGroup(params.group, { author: 'user' });
    this.emitChanged('user');
    return { seq: this.doc.seq };
  }

  private emitChanged(author: Author): void {
    this.emit('doc.changed', { docId: 'doc-1', seq: this.doc.seq, changed: [], author });
  }

  private emit<E extends EventName>(event: E, params: EventParams<E>): void {
    for (const handler of this.handlers.get(event) ?? []) {
      handler(params as never);
    }
  }
}

interface Fixture {
  readonly store: BackendDocStore;
  readonly backend: JournalBackend;
  readonly questionIds: readonly string[];
}

function Harness({
  store,
  questionIds,
}: {
  readonly store: BackendDocStore;
  readonly questionIds: readonly string[];
}) {
  const state = useSyncExternalStore(store.subscribe, store.getState);
  return (
    <div>
      <span data-testid="mark">
        {questionIds.map((id) => (state.agentMarks.has(id) ? 'агент' : '')).join(',')}
      </span>
      {questionIds.map((id, index) => (
        <button key={id} type="button" onClick={() => store.verifyAgentChanges(id)}>
          Проверено {index + 1}
        </button>
      ))}
      <button type="button" onClick={() => void store.revertGroup('turn-1')}>
        Откатить ход
      </button>
    </div>
  );
}

/** Exercises the real tree header against the store's agent marks. */
function TreeHarness({ store }: { readonly store: BackendDocStore }) {
  const state = useSyncExternalStore(store.subscribe, store.getState);
  if (state.snapshot === null) {
    return null;
  }
  return (
    <TreePanel
      pkg={state.snapshot}
      tree={state.tree}
      selectedId={state.selectedId}
      issues={state.issues}
      agentChangedIds={state.agentChangedIds}
      onSelect={(id) => store.select(id)}
      onApply={(call) => store.applyOp(call)}
      onSearch={(text) => store.search(text)}
      onVerifyAll={() => store.verifyAllAgentChanges()}
    />
  );
}

async function setup(questionCount = 1): Promise<Fixture> {
  const newId = createIdGenerator();
  const doc = new Doc(createEmptyPackage(newId, 'Метки'), coreRegistry, { newId });
  const round = doc.apply({ op: 'round.add', params: { name: 'Раунд 1' } }, { author: 'user' });
  const theme = doc.apply(
    { op: 'theme.add', params: { round: { id: createdId(round.created) }, name: 'Прага' } },
    { author: 'user' },
  );
  const themeId = createdId(theme.created);

  const questionIds: string[] = [];
  for (let index = 0; index < questionCount; index += 1) {
    const question = doc.apply(
      {
        op: 'question.add',
        params: {
          theme: { id: themeId },
          price: (index + 1) * 100,
          text: `Вопрос ${index + 1}`,
          answers: [`Ответ ${index + 1}`],
        },
      },
      { author: 'user' },
    );
    questionIds.push(createdId(question.created));
  }

  const backend = new JournalBackend(doc);
  const store = new BackendDocStore();
  store.attach(backend as unknown as UiBackend);
  await store.openListed();
  render(
    <I18nProvider>
      <Harness store={store} questionIds={questionIds} />
    </I18nProvider>,
  );
  return { store, backend, questionIds };
}

afterEach(() => {
  cleanup();
});

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('siqraft.lang', 'ru');
});

describe('agent change marks', () => {
  it('marks nodes changed by an agent turn and clears them with Verified', async () => {
    const { store, backend, questionIds } = await setup();
    const questionId = questionIdAt(questionIds, 0);
    expect(screen.getByTestId('mark').textContent).toBe('');

    await store.applyOp(
      { op: 'question.setPrice', params: { question: { id: questionId }, price: 450 } },
      'turn-1',
    );
    await waitFor(() => {
      expect(screen.getByTestId('mark').textContent).toBe('агент');
    });
    expect(store.getState().agentMarks.get(questionId)?.by).toBe('agent:test');

    fireEvent.click(screen.getByRole('button', { name: 'Проверено 1' }));
    await waitFor(() => {
      expect(screen.getByTestId('mark').textContent).toBe('');
    });
    expect(store.getState().agentMarks.size).toBe(0);

    backend.dispose();
  });

  it('removes the marks when the agent turn is reverted', async () => {
    const { store, backend, questionIds } = await setup();
    const questionId = questionIdAt(questionIds, 0);
    await store.applyOp(
      { op: 'question.setPrice', params: { question: { id: questionId }, price: 450 } },
      'turn-1',
    );
    await waitFor(() => {
      expect(screen.getByTestId('mark').textContent).toBe('агент');
    });

    fireEvent.click(screen.getByRole('button', { name: 'Откатить ход' }));
    await waitFor(() => {
      expect(screen.getByTestId('mark').textContent).toBe('');
    });
    expect(store.getState().snapshot?.rounds[0]?.themes[0]?.questions[0]?.price).toBe(100);

    backend.dispose();
  });

  it('verifies only the selected node and re-marks it on a new agent edit', async () => {
    const { store, backend, questionIds } = await setup(3);
    const first = questionIdAt(questionIds, 0);
    const second = questionIdAt(questionIds, 1);
    const third = questionIdAt(questionIds, 2);

    for (const id of questionIds) {
      await store.applyOp(
        { op: 'question.setPrice', params: { question: { id }, price: 450 } },
        'turn-1',
      );
    }
    await waitFor(() => {
      expect(store.getState().agentChangedIds.size).toBe(3);
    });

    const firstAt = store.getState().agentMarks.get(first)?.at;
    const secondAt = store.getState().agentMarks.get(second)?.at;
    expect(firstAt).toBeInstanceOf(Date);
    expect(secondAt).toBeInstanceOf(Date);
    expect(secondAt).not.toBe(firstAt);

    fireEvent.click(screen.getByRole('button', { name: 'Проверено 2' }));
    await waitFor(() => {
      expect(store.getState().agentMarks.has(second)).toBe(false);
    });
    expect(store.getState().agentMarks.has(first)).toBe(true);
    expect(store.getState().agentMarks.has(third)).toBe(true);
    expect(store.getState().agentChangedIds.size).toBe(2);
    expect(store.getState().agentMarks.get(first)?.at).toBe(firstAt);

    backend.author = 'agent:other';
    await store.applyOp(
      { op: 'question.setPrice', params: { question: { id: second }, price: 700 } },
      'turn-2',
    );
    await waitFor(() => {
      expect(store.getState().agentMarks.has(second)).toBe(true);
    });
    expect(store.getState().agentMarks.get(second)?.by).toBe('agent:other');
    expect(store.getState().agentMarks.get(second)?.at).not.toBe(secondAt);
    expect(store.getState().agentMarks.get(first)?.at).toBe(firstAt);

    backend.dispose();
  });

  it('shows Mark all only with marks and clears every node through the tree header', async () => {
    const { store, backend, questionIds } = await setup(2);
    render(
      <I18nProvider>
        <TreeHarness store={store} />
      </I18nProvider>,
    );
    expect(screen.queryByTestId('agent-verify-all')).toBeNull();

    for (const id of questionIds) {
      await store.applyOp(
        { op: 'question.setPrice', params: { question: { id }, price: 450 } },
        'turn-1',
      );
    }
    const verifyAll = await screen.findByRole('button', {
      name: 'Отметить все проверенными (2)',
    });
    expect(verifyAll.textContent).toContain('Отметить все проверенными (2)');
    expect(verifyAll.getAttribute('title')).toBe('Снять отметки агента со всех узлов');

    fireEvent.click(verifyAll);
    await waitFor(() => {
      expect(screen.queryByTestId('agent-verify-all')).toBeNull();
    });
    expect(store.getState().agentChangedIds.size).toBe(0);
    expect(store.getState().agentMarks.size).toBe(0);

    backend.dispose();
  });

  it('verifyAllAgentChanges clears every node mark', async () => {
    const { store, backend, questionIds } = await setup(2);
    for (const id of questionIds) {
      await store.applyOp(
        { op: 'question.setPrice', params: { question: { id }, price: 450 } },
        'turn-1',
      );
    }
    await waitFor(() => {
      expect(store.getState().agentChangedIds.size).toBe(2);
    });

    act(() => {
      store.verifyAllAgentChanges();
    });
    expect(store.getState().agentChangedIds.size).toBe(0);
    expect(store.getState().agentMarks.size).toBe(0);

    backend.dispose();
  });
});
