// @vitest-environment jsdom
import { useCallback, useSyncExternalStore } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { NodeRef, OpCall } from '@siqraft/core';

import { InProcessBackend } from '../backend/in-process.js';
import { I18nProvider } from '../i18n/index.js';
import { BackendDocStore } from '../store/store.js';
import { packageLabel } from './model.js';
import { TreePanel } from './TreePanel.js';

function nodeId(ref: NodeRef | undefined): string {
  if (ref === undefined || !('id' in ref)) {
    throw new Error('Expected a node id');
  }
  return ref.id;
}

function Harness({
  store,
  agentChangedIds,
}: {
  readonly store: BackendDocStore;
  readonly agentChangedIds: ReadonlySet<string>;
}) {
  const state = useSyncExternalStore(store.subscribe, store.getState);
  const select = useCallback((id: string) => store.select(id), [store]);
  const apply = useCallback((call: OpCall) => store.applyOp(call), [store]);
  const search = useCallback((text: string) => store.search(text), [store]);

  if (state.snapshot === null) {
    return null;
  }
  return (
    <TreePanel
      pkg={state.snapshot}
      tree={state.tree}
      selectedId={state.selectedId}
      issues={state.issues}
      agentChangedIds={agentChangedIds}
      onSelect={select}
      onApply={apply}
      onSearch={search}
      onVerifyAll={() => store.verifyAllAgentChanges()}
    />
  );
}

interface Fixture {
  readonly store: BackendDocStore;
  readonly backend: InProcessBackend;
  readonly round1: string;
  readonly round2: string;
  readonly theme1: string;
  readonly theme2: string;
  readonly question1: string;
  readonly question2: string;
}

async function createFixture(): Promise<Fixture> {
  const backend = new InProcessBackend();
  const store = new BackendDocStore();
  store.attach(backend);
  await store.newPackage();

  const round1 = nodeId(
    (await store.applyOp({ op: 'round.add', params: { name: 'Раунд 1' } })).created,
  );
  const round2 = nodeId(
    (await store.applyOp({ op: 'round.add', params: { name: 'Раунд 2', type: 'final' } })).created,
  );
  const theme1 = nodeId(
    (await store.applyOp({ op: 'theme.add', params: { round: { id: round1 }, name: 'Прага' } }))
      .created,
  );
  const theme2 = nodeId(
    (
      await store.applyOp({
        op: 'theme.add',
        params: { round: { id: round2 }, name: 'Финал: Прага' },
      })
    ).created,
  );
  const question1 = nodeId(
    (
      await store.applyOp({
        op: 'question.add',
        params: {
          theme: { id: theme1 },
          price: 100,
          text: 'Прага — столица Чехии?',
          answers: ['Да'],
        },
      })
    ).created,
  );
  await store.applyOp({
    op: 'question.setAnswers',
    params: { question: { id: question1 }, right: ['Да'], wrong: ['Нет'] },
  });
  const question2 = nodeId(
    (
      await store.applyOp({
        op: 'question.add',
        params: {
          theme: { id: theme1 },
          price: 200,
          text: 'На какой реке стоит Прага?',
          answers: ['Влтава'],
        },
      })
    ).created,
  );
  await store.applyOp({
    op: 'question.add',
    params: { theme: { id: theme2 }, price: 0, text: 'Финальный вопрос' },
  });

  return { store, backend, round1, round2, theme1, theme2, question1, question2 };
}

async function findItem(kind: 'round' | 'theme' | 'question', name: string): Promise<HTMLElement> {
  return waitFor(() => {
    const element = treeItem(kind, name);
    if (element === undefined) {
      throw new Error(`Tree item not found: ${name}`);
    }
    return element;
  });
}

function renderTree(
  store: BackendDocStore,
  agentChangedIds: ReadonlySet<string> = new Set(),
): void {
  render(
    <I18nProvider>
      <Harness store={store} agentChangedIds={agentChangedIds} />
    </I18nProvider>,
  );
}

function treeItem(kind: 'round' | 'theme' | 'question', name: string): HTMLElement | undefined {
  return screen
    .queryAllByRole('treeitem')
    .find(
      (element) =>
        element.getAttribute('data-kind') === kind &&
        element.querySelector('span[title]')?.getAttribute('title') === name,
    );
}

beforeEach(() => {
  window.localStorage.setItem('siqraft.lang', 'ru');
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe('TreePanel', () => {
  it('labels the package root with the file name without .siq or the untitled fallback', async () => {
    const fixture = await createFixture();
    renderTree(fixture.store);

    const root = await waitFor(() => screen.getByTestId('tree-package'));
    expect(root.textContent).toContain('Без названия');
    expect(screen.queryByRole('treeitem', { name: /Без названия/ })).toBeNull();
    expect(fixture.store.getState().snapshot?.name).toBe('');

    expect(packageLabel('Мой пакет.siq', 'Без названия')).toBe('Мой пакет');
    expect(packageLabel('  ', 'Без названия')).toBe('Без названия');

    fixture.backend.dispose();
  });

  it('renders rounds with their question counts and collapses branches', async () => {
    const fixture = await createFixture();
    renderTree(fixture.store);

    fireEvent.click(screen.getByTestId('tree-package'));
    expect(fixture.store.getState().selectedId).toBe(fixture.store.getState().snapshot?.id);

    const round = await findItem('round', 'Раунд 1');
    expect(round.textContent).toContain('Раунд 1');
    expect(round.textContent).toContain('2');

    await findItem('theme', 'Прага');
    await findItem('question', 'Прага — столица Чехии?');

    fireEvent.click(within(round).getByText('Раунд 1'));
    const tree = screen.getByRole('tree');
    fireEvent.keyDown(tree, { key: 'ArrowLeft' });
    await waitFor(() => {
      expect(treeItem('theme', 'Прага')).toBeUndefined();
    });
    fireEvent.keyDown(tree, { key: 'ArrowRight' });
    await findItem('theme', 'Прага');

    fireEvent.keyDown(tree, { key: 'ArrowDown' });
    await waitFor(() => {
      expect(treeItem('theme', 'Прага')?.getAttribute('aria-selected')).toBe('true');
    });

    fixture.backend.dispose();
  });

  it('adds a round, a theme and a question through the + menu', async () => {
    const fixture = await createFixture();
    renderTree(fixture.store);
    await findItem('round', 'Раунд 1');

    fireEvent.click(screen.getByTestId('tree-add'));
    expect(screen.getByTestId<HTMLButtonElement>('tree-add-theme').disabled).toBe(true);
    expect(screen.getByTestId('tree-add-theme').getAttribute('title')).toBe(
      'Сначала выберите раунд',
    );
    expect(screen.getByTestId<HTMLButtonElement>('tree-add-question').disabled).toBe(true);
    expect(screen.getByTestId('tree-add-question').getAttribute('title')).toBe(
      'Сначала выберите тему',
    );
    fireEvent.click(screen.getByTestId('tree-add-round'));
    await waitFor(() => {
      expect(fixture.store.getState().snapshot?.rounds).toHaveLength(3);
    });
    await findItem('round', 'Раунд 3');

    fireEvent.click(within(await findItem('round', 'Раунд 1')).getByText('Раунд 1'));
    fireEvent.click(screen.getByTestId('tree-add'));
    expect(screen.getByTestId<HTMLButtonElement>('tree-add-theme').disabled).toBe(false);
    fireEvent.click(screen.getByTestId('tree-add-theme'));
    await findItem('theme', 'Тема 2');

    fireEvent.click(within(await findItem('theme', 'Прага')).getByText('Прага'));
    fireEvent.click(screen.getByTestId('tree-add'));
    expect(screen.getByTestId<HTMLButtonElement>('tree-add-question').disabled).toBe(false);
    fireEvent.click(screen.getByTestId('tree-add-question'));
    await waitFor(() => {
      const themes = fixture.store.getState().snapshot?.rounds[0]?.themes ?? [];
      expect(themes.find((theme) => theme.id === fixture.theme1)?.questions).toHaveLength(3);
    });

    fixture.backend.dispose();
  });

  it('renames and moves nodes with the keyboard and the context menu', async () => {
    const fixture = await createFixture();
    renderTree(fixture.store);
    const theme = await findItem('theme', 'Прага');

    fireEvent.click(within(theme).getByText('Прага'));
    fireEvent.keyDown(screen.getByRole('tree'), { key: 'Enter' });
    const input = await screen.findByDisplayValue('Прага');
    fireEvent.change(input, { target: { value: 'Столица' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => {
      expect(fixture.store.getState().snapshot?.rounds[0]?.themes[0]?.name).toBe('Столица');
    });

    fireEvent.contextMenu(await findItem('question', 'На какой реке стоит Прага?'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Вверх' }));
    await waitFor(() => {
      expect(fixture.store.getState().snapshot?.rounds[0]?.themes[0]?.questions[0]?.id).toBe(
        fixture.question2,
      );
    });

    fixture.backend.dispose();
  });

  it('deletes a theme with confirmation and a question without it', async () => {
    const fixture = await createFixture();
    renderTree(fixture.store);
    const theme = await findItem('theme', 'Финал: Прага');

    fireEvent.contextMenu(theme);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Удалить' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/Тема «Финал: Прага»/)).toBeDefined();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Удалить' }));
    await waitFor(() => {
      expect(fixture.store.getState().snapshot?.rounds[1]?.themes).toHaveLength(0);
    });

    fireEvent.click(
      within(await findItem('question', 'На какой реке стоит Прага?')).getByText(/На какой/u),
    );
    fireEvent.keyDown(screen.getByRole('tree'), { key: 'Delete' });
    await waitFor(() => {
      expect(fixture.store.getState().snapshot?.rounds[0]?.themes[0]?.questions).toHaveLength(1);
    });

    fixture.backend.dispose();
  });

  it('duplicates a question by composing public operations', async () => {
    const fixture = await createFixture();
    renderTree(fixture.store);
    await findItem('question', 'Прага — столица Чехии?');

    fireEvent.contextMenu(await findItem('question', 'Прага — столица Чехии?'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Дублировать' }));

    await waitFor(() => {
      expect(fixture.store.getState().snapshot?.rounds[0]?.themes[0]?.questions).toHaveLength(3);
    });
    const questions = fixture.store.getState().snapshot?.rounds[0]?.themes[0]?.questions ?? [];
    const copy = questions.find(
      (question) => question.id !== fixture.question1 && question.id !== fixture.question2,
    );
    expect(copy?.price).toBe(100);
    expect(copy?.right).toEqual(['Да']);
    expect(copy?.wrong).toEqual(['Нет']);
    expect(copy?.params).toEqual(
      questions.find((question) => question.id === fixture.question1)?.params,
    );

    fixture.backend.dispose();
  });

  it('labels a question without text and offers child actions in the menu', async () => {
    const backend = new InProcessBackend();
    const store = new BackendDocStore();
    store.attach(backend);
    await store.newPackage();
    const round = nodeId(
      (await store.applyOp({ op: 'round.add', params: { name: 'Раунд 1' } })).created,
    );
    const theme = nodeId(
      (await store.applyOp({ op: 'theme.add', params: { round: { id: round }, name: 'Прага' } }))
        .created,
    );
    await store.applyOp({ op: 'question.add', params: { theme: { id: theme } } });

    renderTree(store);
    await findItem('question', 'Без текста');

    fireEvent.contextMenu(await findItem('round', 'Раунд 1'));
    expect(screen.getByRole('menuitem', { name: 'Тема' })).toBeDefined();
    fireEvent.keyDown(document, { key: 'Escape' });

    fireEvent.contextMenu(await findItem('theme', 'Прага'));
    expect(screen.getByRole('menuitem', { name: 'Вопрос' })).toBeDefined();
    fireEvent.keyDown(document, { key: 'Escape' });

    fireEvent.contextMenu(await findItem('question', 'Без текста'));
    expect(screen.getByRole('menuitem', { name: 'Дублировать' })).toBeDefined();

    backend.dispose();
  });

  it('filters the tree with the search query and highlights matches', async () => {
    const fixture = await createFixture();
    renderTree(fixture.store);
    await findItem('question', 'На какой реке стоит Прага?');

    expect(screen.queryByRole('searchbox', { name: 'Поиск по дереву' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Поиск по дереву' }));
    const searchbox = screen.getByRole('searchbox', { name: 'Поиск по дереву' });
    expect(document.activeElement).toBe(searchbox);

    fireEvent.change(searchbox, {
      target: { value: 'Влтава' },
    });

    await waitFor(() => {
      expect(screen.queryByText('Прага — столица Чехии?')).toBeNull();
    });
    await waitFor(() => {
      expect(screen.getByText('На какой реке стоит Прага?')).toBeDefined();
    });

    fireEvent.change(searchbox, {
      target: { value: 'Прага' },
    });
    await findItem('question', 'Прага — столица Чехии?');
    expect(document.querySelector('mark')).not.toBeNull();
    expect(screen.getByText('Совпадений: 4')).toBeDefined();

    fireEvent.keyDown(searchbox, {
      key: 'Enter',
    });
    await waitFor(() => {
      const selected = fixture.store.getState().selectedId;
      expect([fixture.theme1, fixture.theme2, fixture.question1, fixture.question2]).toContain(
        selected,
      );
    });

    fireEvent.keyDown(searchbox, { key: 'Escape' });
    expect(screen.queryByRole('searchbox', { name: 'Поиск по дереву' })).toBeNull();
    expect(screen.getByTestId('tree-package')).toBeDefined();
    await findItem('question', 'Прага — столица Чехии?');

    fixture.backend.dispose();
  });

  it('opens search with Ctrl/Cmd+F outside a text field', async () => {
    const fixture = await createFixture();
    renderTree(fixture.store);
    await findItem('round', 'Раунд 1');

    fireEvent.keyDown(window, { key: 'f', ctrlKey: true });
    const searchbox = await screen.findByRole('searchbox', { name: 'Поиск по дереву' });
    expect(document.activeElement).toBe(searchbox);

    fireEvent.keyDown(screen.getByTestId('tree-panel'), { key: 'Escape' });
    fireEvent.keyDown(searchbox, { key: 'Escape' });
    expect(screen.queryByRole('searchbox', { name: 'Поиск по дереву' })).toBeNull();
    fireEvent.keyDown(window, { key: 'f', metaKey: true });
    expect(screen.getByRole('searchbox', { name: 'Поиск по дереву' })).toBeDefined();

    fixture.backend.dispose();
  });

  it('shows the agent badge on nodes changed by an agent turn', async () => {
    const fixture = await createFixture();
    renderTree(fixture.store, new Set([fixture.question1]));

    const marked = await findItem('question', 'Прага — столица Чехии?');
    expect(within(marked).getByText('агент')).toBeTruthy();
    expect(screen.queryByTestId('agent-badge-r1.t1.q2')).toBeNull();

    fixture.backend.dispose();
  });
});
