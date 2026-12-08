// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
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

    await user.selectOptions(screen.getByTestId('round-type'), 'final');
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
});
