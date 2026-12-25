// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  CREDIT_BLOCK_EN,
  CREDIT_BLOCK_RU,
  createEmptyPackage,
  createIdGenerator,
  writePackage,
} from '@siqraft/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { InProcessBackend } from '../backend/in-process.js';
import { I18nProvider } from '../i18n/index.js';
import { BackendDocStore } from '../store/store.js';
import { EditorPane } from './EditorPane.js';

async function setup(): Promise<{
  backend: InProcessBackend;
  store: BackendDocStore;
  roundId: string;
  themeId: string;
}> {
  const backend = new InProcessBackend();
  const store = new BackendDocStore();
  store.attach(backend);
  await store.newPackage();
  await store.apply({ op: 'round.add', params: { name: 'Раунд 1' } });
  await store.apply({ op: 'theme.add', params: { round: { path: 'r1' }, name: 'Прага' } });
  await waitFor(() => {
    expect(store.getState().snapshot?.rounds[0]?.themes[0]).toBeDefined();
  });

  const pkg = store.getState().snapshot;
  const round = pkg?.rounds[0];
  const theme = round?.themes[0];
  if (pkg === null || round === undefined || theme === undefined) {
    throw new Error('The test package was not built');
  }

  return { backend, store, roundId: round.id, themeId: theme.id };
}

function renderPane(store: BackendDocStore, backend: InProcessBackend): void {
  render(
    <I18nProvider>
      <EditorPane store={store} backend={backend} />
    </I18nProvider>,
  );
}

afterEach(() => {
  cleanup();
});

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('siqraft.lang', 'ru');
});

describe('PackageEditor', () => {
  it('writes package metadata, authors, difficulty and tags through ops', async () => {
    const user = userEvent.setup();
    const { backend, store } = await setup();
    const pkgId = store.getState().snapshot?.id;
    if (pkgId === undefined) {
      throw new Error('No package');
    }
    store.select(pkgId);
    renderPane(store, backend);
    await screen.findByTestId('package-editor');

    const name = screen.getByTestId('package-name');
    await user.clear(name);
    await user.type(name, 'Прага и окрестности');
    await user.tab();
    await waitFor(() => {
      expect(store.getState().snapshot?.name).toBe('Прага и окрестности');
    });

    const authors = screen.getByTestId('package-authors');
    await user.type(authors, 'Руслан, Тест');
    await user.tab();
    await waitFor(() => {
      expect(store.getState().snapshot?.info.authors).toEqual(['Руслан', 'Тест']);
    });

    const difficulty = screen.getByTestId('package-difficulty');
    await user.clear(difficulty);
    await user.type(difficulty, '8');
    await user.tab();
    await waitFor(() => {
      expect(store.getState().snapshot?.difficulty).toBe(8);
    });

    const tag = screen.getByTestId('package-tag-input');
    await user.type(tag, 'Чехия{Enter}');
    await waitFor(() => {
      expect(store.getState().snapshot?.tags).toEqual(['Чехия']);
    });

    await user.click(screen.getByTestId('package-tag-remove-0'));
    await waitFor(() => {
      expect(store.getState().snapshot?.tags).toEqual([]);
    });

    expect(store.getState().error).toBeNull();
  });

  it('picks the logo through the inline select and shows its preview', async () => {
    const user = userEvent.setup();
    const { backend, store } = await setup();
    await store.apply({
      op: 'media.add',
      params: {
        category: 'Images',
        name: 'prague.png',
        data: new Uint8Array([137, 80, 78, 71]),
      },
    });
    const pkgId = store.getState().snapshot?.id;
    if (pkgId === undefined) {
      throw new Error('No package');
    }
    store.select(pkgId);
    renderPane(store, backend);
    await screen.findByTestId('package-editor');

    await user.click(await screen.findByTestId('package-logo'));
    await user.click(await screen.findByTestId('package-logo-option-prague.png'));
    await waitFor(() => {
      expect(store.getState().snapshot?.logo).toBe('@prague.png');
    });
    expect(await screen.findByTestId('package-logo-preview')).toBeTruthy();
    expect(store.getState().error).toBeNull();
  });
});

describe('PackageEditor credit checkbox', () => {
  it('toggles the exact block, keeps user text and shows the edited hint', async () => {
    const user = userEvent.setup();
    const { backend, store } = await setup();
    const pkgId = store.getState().snapshot?.id;
    if (pkgId === undefined) {
      throw new Error('No package');
    }
    // R-CREDIT-2: a package created in the Web app already carries the block.
    expect(store.getState().snapshot?.info.comments).toBe(CREDIT_BLOCK_EN);
    store.select(pkgId);
    renderPane(store, backend);
    await screen.findByTestId('package-editor');

    const comments = (): string => store.getState().snapshot?.info.comments ?? '';
    const credit = screen.getByTestId<HTMLInputElement>('package-credit');
    const comment = screen.getByTestId('package-comment');

    expect(credit.checked).toBe(true);

    // Off removes the exact block.
    await user.click(credit);
    await waitFor(() => expect(comments()).toBe(''));
    expect(credit.checked).toBe(false);

    // User text stays; on appends the block after one blank line.
    await user.clear(comment);
    await user.type(comment, 'Пакет для вечерней игры.');
    await user.tab();
    await waitFor(() => expect(comments()).toBe('Пакет для вечерней игры.'));

    await user.click(credit);
    await waitFor(() => expect(comments()).toBe(`Пакет для вечерней игры.\n\n${CREDIT_BLOCK_EN}`));

    // Toggling off and on again never duplicates the block.
    await user.click(credit);
    await waitFor(() => expect(comments()).toBe('Пакет для вечерней игры.'));
    await user.click(credit);
    await waitFor(() => expect(comments()).toBe(`Пакет для вечерней игры.\n\n${CREDIT_BLOCK_EN}`));

    // A hand-edited block is user text: the checkbox notes it and keeps it.
    const edited = 'Сделано в Siqraft — мой вариант для игры';
    await user.clear(comment);
    await user.type(comment, edited);
    await user.tab();
    await waitFor(() => expect(comments()).toBe(edited));
    expect(credit.checked).toBe(true);
    expect(screen.queryByTestId('package-credit-edited')).not.toBeNull();

    await user.click(credit);
    await waitFor(() => expect(screen.queryByTestId('package-credit-edited')).not.toBeNull());
    expect(comments()).toBe(edited);

    expect(store.getState().error).toBeNull();
  });

  it('keeps typed comment text when a refresh adds the block mid-typing', async () => {
    const backend = new InProcessBackend();
    const store = new BackendDocStore();
    store.attach(backend);
    // An imported package has no block; the first edit adds it (R-CREDIT-4).
    const imported = createEmptyPackage(createIdGenerator(), 'Импорт');
    await store.openBytes(writePackage(imported), 'imported.siq');
    const pkgId = store.getState().snapshot?.id;
    if (pkgId === undefined) {
      throw new Error('No package');
    }
    expect(store.getState().snapshot?.info.comments).toBe('');
    store.select(pkgId);
    renderPane(store, backend);
    await screen.findByTestId('package-editor');

    const comment = screen.getByTestId<HTMLTextAreaElement>('package-comment');
    fireEvent.change(comment, { target: { value: 'Мой комментарий' } });

    // The automatic block arrives as its own op and the refreshed snapshot
    // reaches the field before the user commits the comment.
    await store.apply({ op: 'package.setCredit', params: { enabled: true } });
    await waitFor(() => expect(store.getState().snapshot?.info.comments).toBe(CREDIT_BLOCK_EN));
    expect(comment.value).toBe('Мой комментарий');

    fireEvent.blur(comment);
    await waitFor(() => expect(store.getState().snapshot?.info.comments).toBe('Мой комментарий'));
    expect(store.getState().error).toBeNull();
  });

  it('uses the package language for a new block', async () => {
    const user = userEvent.setup();
    const { backend, store } = await setup();
    const pkgId = store.getState().snapshot?.id;
    if (pkgId === undefined) {
      throw new Error('No package');
    }
    store.select(pkgId);
    renderPane(store, backend);
    await screen.findByTestId('package-editor');

    const comments = (): string => store.getState().snapshot?.info.comments ?? '';
    const credit = screen.getByTestId('package-credit');
    const language = screen.getByTestId('package-language');

    await user.click(credit);
    await waitFor(() => expect(comments()).toBe(''));

    await user.clear(language);
    await user.type(language, 'ru');
    await user.tab();
    await waitFor(() => expect(store.getState().snapshot?.language).toBe('ru'));

    await user.click(credit);
    await waitFor(() => expect(comments()).toBe(CREDIT_BLOCK_RU));

    expect(store.getState().error).toBeNull();
  });
});

describe('RoundEditor', () => {
  it('changes validator issues when the round becomes final', async () => {
    const user = userEvent.setup();
    const { backend, store, roundId } = await setup();
    store.select(roundId);
    renderPane(store, backend);
    await screen.findByTestId('round-editor');

    await store.validate();
    await waitFor(() => {
      expect(store.getState().issues.map((issue) => issue.code)).toContain('theme.empty');
    });

    await user.click(screen.getByTestId('round-type'));
    await user.click(await screen.findByTestId('round-type-option-final'));
    await waitFor(() => {
      expect(store.getState().snapshot?.rounds[0]?.type).toBe('final');
    });
    await screen.findByTestId('round-final-hint');

    await store.validate();
    await waitFor(() => {
      const codes = store.getState().issues.map((issue) => issue.code);
      expect(codes).toContain('final.themeUnplayable');
      expect(codes).not.toContain('theme.empty');
    });
    const issue = store.getState().issues.find((item) => item.code === 'final.themeUnplayable');
    expect(issue?.severity).toBe('error');
    expect(store.getState().error).toBeNull();
  });

  it('adds a theme from the footer of the theme list', async () => {
    const user = userEvent.setup();
    const { backend, store, roundId } = await setup();
    store.select(roundId);
    renderPane(store, backend);
    await screen.findByTestId('round-editor');

    await user.click(screen.getByTestId('add-round-theme'));
    await waitFor(() => {
      expect(store.getState().snapshot?.rounds[0]?.themes).toHaveLength(2);
    });
    expect(store.getState().error).toBeNull();
  });
});

describe('ThemeEditor', () => {
  it('renames the theme and edits its info', async () => {
    const user = userEvent.setup();
    const { backend, store, themeId } = await setup();
    store.select(themeId);
    renderPane(store, backend);
    await screen.findByTestId('theme-editor');

    const name = screen.getByTestId('theme-name');
    await user.clear(name);
    await user.type(name, 'Столица');
    await user.tab();
    await waitFor(() => {
      expect(store.getState().snapshot?.rounds[0]?.themes[0]?.name).toBe('Столица');
    });

    const comment = screen.getByTestId('theme-comment');
    await user.type(comment, 'Столица и её окрестности.');
    await user.tab();
    await waitFor(() => {
      expect(store.getState().snapshot?.rounds[0]?.themes[0]?.info.comments).toBe(
        'Столица и её окрестности.',
      );
    });

    expect(store.getState().error).toBeNull();
  });

  it('moves the theme to another round through the inline select', async () => {
    const user = userEvent.setup();
    const { backend, store, themeId } = await setup();
    await store.apply({ op: 'round.add', params: { name: 'Раунд 2' } });
    await waitFor(() => {
      expect(store.getState().snapshot?.rounds[1]).toBeDefined();
    });
    const secondRound = store.getState().snapshot?.rounds[1];
    if (secondRound === undefined) {
      throw new Error('The second round was not created');
    }
    store.select(themeId);
    renderPane(store, backend);
    await screen.findByTestId('theme-editor');

    await user.click(screen.getByTestId('theme-round'));
    await user.click(await screen.findByTestId(`theme-round-option-${secondRound.id}`));
    await waitFor(() => {
      expect(store.getState().snapshot?.rounds[1]?.themes[0]?.id).toBe(themeId);
    });
    expect(store.getState().error).toBeNull();
  });
});
