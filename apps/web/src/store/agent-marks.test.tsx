/* eslint-disable @typescript-eslint/require-await -- the fake backend mirrors the async
   UiBackend contract over synchronous core calls, exactly like InProcessBackend. */
// @vitest-environment jsdom
import { useSyncExternalStore } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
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
import { BackendDocStore } from './store.js';

function createdId(ref: CreatedRef | undefined): string {
  if (ref === undefined || !('id' in ref)) {
    throw new Error('Expected a created node');
  }
  return ref.id;
}

/**
 * The in-process backend records every UI call as `user`, so this test drives a
 * real `Doc` and marks its writes as one agent turn. Refreshes still go through
 * the same `doc.changed` events the real backend emits.
 */
class JournalBackend {
  readonly kind = 'inprocess' as const;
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
      author: 'agent:test' as Author,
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
  readonly questionId: string;
}

function Harness({
  store,
  questionId,
}: {
  readonly store: BackendDocStore;
  readonly questionId: string;
}) {
  const state = useSyncExternalStore(store.subscribe, store.getState);
  const marked = state.agentChangedIds.has(questionId);
  return (
    <div>
      <span data-testid="mark">{marked ? 'агент' : ''}</span>
      <button type="button" onClick={() => store.verifyAgentChanges()}>
        Проверено
      </button>
      <button type="button" onClick={() => void store.revertGroup('turn-1')}>
        Откатить ход
      </button>
    </div>
  );
}

async function setup(): Promise<Fixture> {
  const newId = createIdGenerator();
  const doc = new Doc(createEmptyPackage(newId, 'Метки'), coreRegistry, { newId });
  const round = doc.apply({ op: 'round.add', params: { name: 'Раунд 1' } }, { author: 'user' });
  const theme = doc.apply(
    { op: 'theme.add', params: { round: { id: createdId(round.created) }, name: 'Прага' } },
    { author: 'user' },
  );
  const question = doc.apply(
    {
      op: 'question.add',
      params: {
        theme: { id: createdId(theme.created) },
        price: 300,
        text: 'Какой пражский замок самый большой?',
        answers: ['Пражский Град'],
      },
    },
    { author: 'user' },
  );
  const questionId = createdId(question.created);

  const backend = new JournalBackend(doc);
  const store = new BackendDocStore();
  store.attach(backend as unknown as UiBackend);
  await store.openListed();
  render(
    <I18nProvider>
      <Harness store={store} questionId={questionId} />
    </I18nProvider>,
  );
  return { store, backend, questionId };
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
    const { store, backend, questionId } = await setup();
    expect(screen.getByTestId('mark').textContent).toBe('');

    await store.applyOp(
      { op: 'question.setPrice', params: { question: { id: questionId }, price: 450 } },
      'turn-1',
    );
    await waitFor(() => {
      expect(screen.getByTestId('mark').textContent).toBe('агент');
    });
    expect(store.getState().agentChangedAt).not.toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Проверено' }));
    await waitFor(() => {
      expect(screen.getByTestId('mark').textContent).toBe('');
    });
    expect(store.getState().agentChangedAt).toBeNull();

    backend.dispose();
  });

  it('removes the marks when the agent turn is reverted', async () => {
    const { store, backend, questionId } = await setup();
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
    expect(store.getState().snapshot?.rounds[0]?.themes[0]?.questions[0]?.price).toBe(300);

    backend.dispose();
  });
});
