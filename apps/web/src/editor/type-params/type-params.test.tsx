// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { InProcessBackend } from '../../backend/in-process.js';
import { I18nProvider } from '../../i18n/index.js';
import { BackendDocStore } from '../../store/store.js';
import { EditorPane } from '../EditorPane.js';
import {
  completionModeOf,
  priceSetOf,
  selectionModeOf,
  stakeVisibilityOf,
  themeOf,
} from './params.js';

function questionOf(store: BackendDocStore) {
  const question = store.getState().snapshot?.rounds[0]?.themes[0]?.questions[0];
  if (question === undefined) {
    throw new Error('The test package has no question');
  }
  return question;
}

async function setup(): Promise<{ store: BackendDocStore }> {
  const backend = new InProcessBackend();
  const store = new BackendDocStore();
  store.attach(backend);
  await store.newPackage();
  await store.apply({ op: 'round.add', params: { name: 'Раунд 1' } });
  await store.apply({ op: 'theme.add', params: { round: { path: 'r1' }, name: 'Прага' } });
  await store.apply({
    op: 'question.add',
    params: {
      theme: { path: 'r1.t1' },
      price: 300,
      text: 'Какой пражский замок самый большой?',
      answers: ['Пражский Град'],
    },
  });
  await waitFor(() => {
    expect(store.getState().snapshot?.rounds[0]?.themes[0]?.questions[0]).toBeDefined();
  });

  store.select(questionOf(store).id);
  render(
    <I18nProvider>
      <EditorPane store={store} backend={backend} />
    </I18nProvider>,
  );
  await screen.findByTestId('question-editor');
  return { store };
}

async function commitNumber(
  user: ReturnType<typeof userEvent.setup>,
  testId: string,
  value: string,
): Promise<void> {
  const field = screen.getByTestId(testId);
  await user.clear(field);
  await user.type(field, value);
  await user.tab();
}

const TYPE_LABEL: Readonly<Record<string, string>> = {
  '': 'Обычный',
  stake: 'Ставка',
  stakeAll: 'Ставка для всех',
  secret: 'Секрет',
  secretPublicPrice: 'Секрет (цена известна)',
  secretNoQuestion: 'Секрет без вопроса',
  noRisk: 'Без риска',
  forAll: 'Для всех',
};

async function selectInline(
  user: ReturnType<typeof userEvent.setup>,
  testId: string,
  value: string,
): Promise<void> {
  await user.click(screen.getByTestId(testId));
  await user.click(await screen.findByTestId(`${testId}-option-${value}`));
}

async function selectType(user: ReturnType<typeof userEvent.setup>, type: string): Promise<void> {
  await selectInline(user, 'question-type', type);
  await waitFor(() => {
    expect(screen.getByTestId('question-type').getAttribute('aria-label')).toBe(
      `Тип вопроса: ${TYPE_LABEL[type] ?? ''}`,
    );
  });
}

afterEach(() => {
  cleanup();
});

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('siqraft.lang', 'ru');
});

describe('TypeParams', () => {
  it('writes theme, price range and selection mode for a secret question', async () => {
    const user = userEvent.setup();
    const { store } = await setup();

    await selectType(user, 'secret');
    await screen.findByTestId('type-param-theme');
    expect(screen.queryByTestId('type-param-stake-visibility')).toBeNull();
    expect(screen.queryByTestId('type-param-completion-mode')).toBeNull();

    const theme = screen.getByTestId('type-param-theme');
    await user.type(theme, 'Прага');
    await user.tab();
    await waitFor(() => {
      expect(themeOf(questionOf(store))).toBe('Прага');
    });

    await selectInline(user, 'type-param-selection-mode', 'exceptCurrent');
    await waitFor(() => {
      expect(selectionModeOf(questionOf(store))).toBe('exceptCurrent');
    });

    await commitNumber(user, 'type-param-price-min', '100');
    await commitNumber(user, 'type-param-price-max', '500');
    await commitNumber(user, 'type-param-price-step', '100');
    await waitFor(() => {
      expect(priceSetOf(questionOf(store))).toEqual({ minimum: 100, maximum: 500, step: 100 });
    });
    expect(store.getState().error).toBeNull();
  });

  it('shows the theme only for the secret types that keep a question', async () => {
    const user = userEvent.setup();
    await setup();

    await selectType(user, 'secretPublicPrice');
    expect(await screen.findByTestId('type-param-theme')).toBeTruthy();

    await selectType(user, 'secretNoQuestion');
    await waitFor(() => {
      expect(screen.queryByTestId('type-param-theme')).toBeNull();
    });
    expect(screen.getByTestId('type-param-selection-mode')).toBeTruthy();
    expect(screen.getByTestId('type-param-price-min')).toBeTruthy();
  });

  it('writes stake visibility and keeps it across the stake types', async () => {
    const user = userEvent.setup();
    const { store } = await setup();

    await selectType(user, 'stake');
    expect(await screen.findByTestId('type-param-stake-visibility')).toBeTruthy();
    expect(screen.queryByTestId('type-param-theme')).toBeNull();

    await selectInline(user, 'type-param-stake-visibility', 'hidden');
    await waitFor(() => {
      expect(stakeVisibilityOf(questionOf(store))).toBe('hidden');
    });

    await selectType(user, 'stakeAll');
    await waitFor(() => {
      expect(stakeVisibilityOf(questionOf(store))).toBe('hidden');
    });
  });

  it('writes and removes the forAll completion mode', async () => {
    const user = userEvent.setup();
    const { store } = await setup();

    await selectType(user, 'forAll');
    await screen.findByTestId('type-param-completion-mode');
    expect(screen.queryByTestId('type-param-stake-visibility')).toBeNull();

    await selectInline(user, 'type-param-completion-mode', 'firstCorrect');
    await waitFor(() => {
      expect(completionModeOf(questionOf(store))).toBe('firstCorrect');
    });

    await selectInline(user, 'type-param-completion-mode', '');
    await waitFor(() => {
      expect(completionModeOf(questionOf(store))).toBeUndefined();
    });
  });

  it('drops parameters the new type does not use when the type changes', async () => {
    const user = userEvent.setup();
    const { store } = await setup();

    await selectType(user, 'secret');
    await screen.findByTestId('type-param-theme');
    const theme = screen.getByTestId('type-param-theme');
    await user.type(theme, 'Прага');
    await user.tab();
    await selectInline(user, 'type-param-selection-mode', 'any');
    await commitNumber(user, 'type-param-price-min', '100');
    await waitFor(() => {
      expect(themeOf(questionOf(store))).toBe('Прага');
      expect(priceSetOf(questionOf(store))).toBeDefined();
    });

    await selectType(user, 'stake');
    await waitFor(() => {
      expect(themeOf(questionOf(store))).toBe('');
      expect(selectionModeOf(questionOf(store))).toBeUndefined();
      expect(priceSetOf(questionOf(store))).toBeUndefined();
      expect(stakeVisibilityOf(questionOf(store))).toBeUndefined();
    });
    expect(await screen.findByTestId('type-param-stake-visibility')).toBeTruthy();
  });

  it('shows no parameter fields for the default and no-risk types', async () => {
    const user = userEvent.setup();
    const { store } = await setup();

    await selectType(user, 'noRisk');
    await waitFor(() => {
      expect(screen.queryByTestId('type-params')).toBeNull();
      expect(screen.queryByTestId('type-param-theme')).toBeNull();
      expect(screen.queryByTestId('type-param-selection-mode')).toBeNull();
      expect(screen.queryByTestId('type-param-price-min')).toBeNull();
      expect(screen.queryByTestId('type-param-stake-visibility')).toBeNull();
      expect(screen.queryByTestId('type-param-completion-mode')).toBeNull();
    });
    expect(store.getState().error).toBeNull();
  });

  it('marks an invalid price range value at its field and does not write it', async () => {
    const user = userEvent.setup();
    const { store } = await setup();

    await selectType(user, 'secret');
    await screen.findByTestId('type-param-price-min');
    const min = screen.getByTestId('type-param-price-min');
    await user.clear(min);
    await user.tab();
    expect(await screen.findByTestId('type-params-price-error')).toBeTruthy();
    expect(priceSetOf(questionOf(store))).toBeUndefined();

    await commitNumber(user, 'type-param-price-min', '-5');

    expect(await screen.findByTestId('type-params-price-error')).toBeTruthy();
    expect(priceSetOf(questionOf(store))).toBeUndefined();

    await commitNumber(user, 'type-param-price-min', '100');
    await waitFor(() => {
      expect(screen.queryByTestId('type-params-price-error')).toBeNull();
    });
    expect(priceSetOf(questionOf(store))?.minimum).toBe(100);
  });
});
