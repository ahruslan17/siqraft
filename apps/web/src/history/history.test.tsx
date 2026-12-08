// @vitest-environment jsdom
import { useSyncExternalStore } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CreatedRef, JournalEntry } from '@siqraft/core';

import { InProcessBackend } from '../backend/in-process.js';
import { I18nProvider } from '../i18n/index.js';
import { BackendDocStore } from '../store/store.js';
import { HistoryPanel } from './HistoryPanel.js';
import { useHistoryHotkeys } from './hotkeys.js';
import { groupHistory } from './model.js';

interface Fixture {
  readonly backend: InProcessBackend;
  readonly store: BackendDocStore;
  readonly roundId: string;
}

function createdId(ref: CreatedRef | undefined): string {
  if (ref === undefined || !('id' in ref)) {
    throw new Error('Expected a created node');
  }
  return ref.id;
}

async function setup(): Promise<Fixture> {
  const backend = new InProcessBackend();
  const store = new BackendDocStore();
  store.attach(backend);
  await store.newPackage();
  const roundId = createdId(
    (await store.applyOp({ op: 'round.add', params: { name: 'Раунд' } })).created,
  );
  await store.applyOp({
    op: 'theme.add',
    params: { round: { id: roundId }, name: 'Тема' },
  });
  await store.applyOp({
    op: 'question.add',
    params: {
      theme: { path: 'r1.t1' },
      price: 100,
      text: 'Вопрос',
      answers: ['Ответ'],
    },
  });

  render(
    <I18nProvider>
      <Harness store={store} />
    </I18nProvider>,
  );
  return { backend, store, roundId };
}

function Harness({ store }: { readonly store: BackendDocStore }) {
  const state = useSyncExternalStore(store.subscribe, store.getState);
  useHistoryHotkeys(
    () => {
      void store.undo();
    },
    () => {
      void store.redo();
    },
    state.docId !== null,
  );

  if (state.snapshot === null) {
    return null;
  }
  return (
    <HistoryPanel
      pkg={state.snapshot}
      history={state.history}
      selectedId={state.selectedId}
      onSelect={(id) => store.select(id)}
      onRevertGroup={(group) => store.revertGroup(group)}
    />
  );
}

async function renameRound(store: BackendDocStore, roundId: string, name: string): Promise<void> {
  await store.apply({ op: 'round.rename', params: { round: { id: roundId }, name } });
  await waitFor(() => {
    expect(store.getState().snapshot?.rounds[0]?.name).toBe(name);
  });
}

function roundName(store: BackendDocStore): string | undefined {
  return store.getState().snapshot?.rounds[0]?.name;
}

afterEach(() => {
  cleanup();
});

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('siqraft.lang', 'ru');
});

describe('HistoryPanel', () => {
  it('undoes two of three edits and redoes one with hotkeys', async () => {
    const { store, roundId } = await setup();
    await renameRound(store, roundId, 'Первый');
    await renameRound(store, roundId, 'Второй');
    await renameRound(store, roundId, 'Третий');

    expect(screen.getAllByTestId(/history-group-/u).length).toBeGreaterThanOrEqual(6);

    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    await waitFor(() => expect(roundName(store)).toBe('Второй'));
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    await waitFor(() => expect(roundName(store)).toBe('Первый'));

    fireEvent.keyDown(window, { key: 'z', ctrlKey: true, shiftKey: true });
    await waitFor(() => expect(roundName(store)).toBe('Второй'));
  });

  it('does not take undo from a focused text field', async () => {
    const { store, roundId } = await setup();
    await renameRound(store, roundId, 'Новый');

    render(<input data-testid="draft" />);
    const draft = screen.getByTestId('draft');
    draft.focus();
    fireEvent.keyDown(draft, { key: 'z', ctrlKey: true });

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(roundName(store)).toBe('Новый');
  });

  it('reverts a middle journal group as one new group', async () => {
    const { store, roundId } = await setup();
    await renameRound(store, roundId, 'Первый');
    await renameRound(store, roundId, 'Второй');
    await renameRound(store, roundId, 'Третий');

    const groups = groupHistory(store.getState().history);
    const middle = groups[1];
    if (middle === undefined) {
      throw new Error('Expected three history groups');
    }
    const before = store.getState().history.length;

    const ok = await store.revertGroup(middle.id);
    expect(ok).toBe(true);
    await waitFor(() => {
      expect(store.getState().history.length).toBeGreaterThan(before);
    });
    expect(roundName(store)).toBe('Первый');
  });

  it('reverts a group from the panel button', async () => {
    const { store, roundId } = await setup();
    await renameRound(store, roundId, 'Первый');
    await renameRound(store, roundId, 'Второй');

    const state = store.getState();
    if (state.snapshot === null) {
      throw new Error('Expected an open document');
    }
    const target = groupHistory(state.history)[0];
    if (target === undefined) {
      throw new Error('Expected a history group');
    }
    const revert = vi.fn(() => Promise.resolve(true));

    cleanup();
    render(
      <I18nProvider>
        <HistoryPanel
          pkg={state.snapshot}
          history={state.history}
          selectedId={null}
          onSelect={() => undefined}
          onRevertGroup={revert}
        />
      </I18nProvider>,
    );

    fireEvent.click(screen.getByTestId(`history-revert-${target.id}`));
    await waitFor(() => expect(revert).toHaveBeenCalledWith(target.id));
    await waitFor(() =>
      expect(screen.getByTestId<HTMLButtonElement>(`history-revert-${target.id}`).disabled).toBe(
        true,
      ),
    );
  });

  it('shows user and agent authors with node labels', async () => {
    const { store, roundId } = await setup();
    await renameRound(store, roundId, 'Первый');
    await renameRound(store, roundId, 'Второй');

    const state = store.getState();
    if (state.snapshot === null) {
      throw new Error('Expected an open document');
    }
    const history: JournalEntry[] = state.history.map((entry, index) => ({
      ...entry,
      ...(index === state.history.length - 1
        ? { author: 'agent:test' as const, group: 'agent-turn', label: 'Сделай тему про Прагу' }
        : { author: entry.author }),
    }));

    cleanup();
    render(
      <I18nProvider>
        <HistoryPanel
          pkg={state.snapshot}
          history={history}
          selectedId={null}
          onSelect={() => undefined}
          onRevertGroup={() => Promise.resolve(true)}
        />
      </I18nProvider>,
    );

    expect(screen.getAllByText('test').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Пользователь').length).toBeGreaterThan(0);
    expect(screen.getByText('Все авторы')).toBeTruthy();
    expect(screen.getAllByText(/Переименован раунд/u).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Раунд/u).length).toBeGreaterThan(0);
    expect(screen.getByText('Ход агента «Сделай тему про Прагу»')).toBeTruthy();
  });
});
