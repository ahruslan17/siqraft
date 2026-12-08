// @vitest-environment jsdom
import { useSyncExternalStore } from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { InProcessBackend } from '../backend/in-process.js';
import { I18nProvider } from '../i18n/index.js';
import { BackendDocStore } from '../store/store.js';
import { nodeIdAtPath } from './path.js';
import { ValidationPanel } from './ValidationPanel.js';

interface Fixture {
  readonly store: BackendDocStore;
  readonly backend: InProcessBackend;
  readonly questionId: string;
}

function Harness({ store }: { readonly store: BackendDocStore }) {
  const state = useSyncExternalStore(store.subscribe, store.getState);
  const pkg = state.snapshot;
  if (pkg === null) {
    return null;
  }
  return (
    <ValidationPanel
      pkg={pkg}
      issues={state.issues}
      validatedAt={state.validatedAt}
      onRevalidate={() => void store.validate()}
      onSelectPath={(path) => {
        const id = nodeIdAtPath(pkg, path);
        if (id !== null) {
          store.select(id);
        }
      }}
      onSaveAnyway={() => undefined}
      onClose={() => undefined}
    />
  );
}

async function createFixture(): Promise<Fixture> {
  const backend = new InProcessBackend();
  const store = new BackendDocStore();
  store.attach(backend);
  await store.newPackage();

  await store.apply({ op: 'round.add', params: { name: 'Раунд 1' } });
  await store.apply({ op: 'theme.add', params: { round: { path: 'r1' }, name: 'Прага' } });
  const added = await store.applyOp({
    op: 'question.add',
    params: {
      theme: { path: 'r1.t1' },
      price: 300,
      text: 'Какой пражский замок самый большой?',
      answers: ['Пражский град'],
    },
  });
  if (added.created === undefined || !('id' in added.created)) {
    throw new Error('The question was not created');
  }
  const questionId = added.created.id;
  await store.apply({
    op: 'media.add',
    params: { category: 'Images', name: 'missing.jpg', data: new Uint8Array([1, 2, 3]) },
  });
  await store.apply({
    op: 'question.setContent',
    params: {
      question: { id: questionId },
      items: [
        { type: 'text', value: 'Какой пражский замок самый большой?' },
        { type: 'image', value: 'missing.jpg' },
      ],
    },
  });
  await store.apply({
    op: 'media.remove',
    params: { category: 'Images', name: 'missing.jpg', force: true },
  });
  await store.validate();

  return { store, backend, questionId };
}

function renderPanel(store: BackendDocStore): void {
  render(
    <I18nProvider>
      <Harness store={store} />
    </I18nProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('siqraft.lang', 'ru');
});

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe('ValidationPanel', () => {
  it('shows a validator error and selects the node on click', async () => {
    const user = userEvent.setup();
    const fixture = await createFixture();
    renderPanel(fixture.store);

    expect(screen.getByTestId('validation-panel')).toBeDefined();
    expect(screen.getByText(/missing\.jpg/u)).toBeDefined();

    await user.click(screen.getByRole('button', { name: /missing\.jpg/u }));
    await waitFor(() => {
      expect(fixture.store.getState().selectedId).toBe(fixture.questionId);
    });

    fixture.backend.dispose();
  });

  it('groups findings by severity and counts them', async () => {
    const fixture = await createFixture();
    renderPanel(fixture.store);

    expect(screen.getByRole('region', { name: 'Ошибки' })).toBeDefined();
    expect(screen.queryByRole('region', { name: 'Предупреждения' })).toBeNull();
    expect(screen.getByText('Ошибки · 1')).toBeDefined();

    fixture.backend.dispose();
  });
});
