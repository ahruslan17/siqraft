// @vitest-environment jsdom
import { useSyncExternalStore } from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { InProcessBackend } from '../backend/in-process.js';
import type { BackendKind } from '../backend/types.js';
import { I18nProvider } from '../i18n/index.js';
import { BackendDocStore } from '../store/store.js';
import { SaveDialogs } from './SaveDialogs.js';
import { useSaveFlow } from './useSaveFlow.js';

function Harness({ store, kind }: { readonly store: BackendDocStore; readonly kind: BackendKind }) {
  const state = useSyncExternalStore(store.subscribe, store.getState);
  const flow = useSaveFlow(store, kind, state);
  return (
    <>
      <button type="button" onClick={() => flow.requestSave()}>
        save
      </button>
      <SaveDialogs flow={flow} />
    </>
  );
}

async function packageWithError(): Promise<{
  readonly store: BackendDocStore;
  readonly backend: InProcessBackend;
}> {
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
  await store.apply({
    op: 'media.add',
    params: { category: 'Images', name: 'missing.jpg', data: new Uint8Array([1, 2, 3]) },
  });
  await store.apply({
    op: 'question.setContent',
    params: {
      question: { id: added.created.id },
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
  return { store, backend };
}

function renderFlow(store: BackendDocStore, kind: BackendKind): void {
  render(
    <I18nProvider>
      <Harness store={store} kind={kind} />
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

describe('save flow', () => {
  it('asks for confirmation when the package has validation errors', async () => {
    const user = userEvent.setup();
    const { store, backend } = await packageWithError();
    renderFlow(store, 'inprocess');

    await user.click(screen.getByRole('button', { name: 'save' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('В пакете есть ошибки');
    expect(dialog.textContent).toContain('missing.jpg');
    expect(screen.getByRole('button', { name: 'Сохранить всё равно' })).toBeDefined();

    backend.dispose();
  });

  it('asks for an absolute path on the first remote save', async () => {
    const user = userEvent.setup();
    const { store, backend } = await packageWithError();
    renderFlow(store, 'remote');

    await user.click(screen.getByRole('button', { name: 'save' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('Куда сохранить пакет?');
    const path = screen.getByLabelText('Абсолютный путь');
    expect((path as HTMLInputElement).value).toBe('/package.siq');

    await user.clear(path);
    await user.click(screen.getByRole('button', { name: 'Сохранить' }));
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('Нужен абсолютный путь');
    });

    backend.dispose();
  });
});
