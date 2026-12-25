// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { SettingsView } from '@siqraft/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BackendError, type UiBackend } from '../backend/types.js';
import { I18nProvider } from '../i18n/index.js';
import { SettingsDialog } from './SettingsDialog.js';

const EMPTY: SettingsView = {
  opencode: { enabled: false, hasKey: false, persisted: true },
  custom: { models: [], imageModels: [], hasKey: false, persisted: true },
  storage: 'keyring',
  agent: {},
  websearch: { enabled: true },
  editor: { autosave: true, credit: true },
};

const CONNECTED: SettingsView = {
  opencode: { enabled: true, hasKey: true, persisted: true },
  custom: {
    baseURL: 'http://127.0.0.1:8080/v1',
    models: ['qwen-local', 'qwen-big'],
    selectedModel: 'qwen-local',
    imageModels: [],
    hasKey: false,
    persisted: true,
  },
  storage: 'keyring',
  agent: {},
  websearch: { enabled: false },
  editor: { autosave: false, credit: true },
};

function fakeBackend(overrides: Partial<UiBackend> = {}): UiBackend {
  return {
    kind: 'remote',
    'settings.get': vi.fn(() => Promise.resolve(EMPTY)),
    'settings.setOpenCode': vi.fn(() => Promise.resolve({ settings: CONNECTED })),
    'settings.setCustom': vi.fn(() =>
      Promise.resolve({ settings: CONNECTED, models: ['qwen-local', 'qwen-big'] }),
    ),
    'settings.setWebsearch': vi.fn(() => Promise.resolve({ settings: EMPTY })),
    'settings.setAutosave': vi.fn(() => Promise.resolve({ settings: EMPTY })),
    'settings.setCredit': vi.fn(() => Promise.resolve({ settings: EMPTY })),
    'settings.setDefaultModel': vi.fn(() => Promise.resolve({ settings: CONNECTED })),
    'settings.setModelImageSupport': vi.fn(() => Promise.resolve({ settings: CONNECTED })),
    'settings.refreshModels': vi.fn(() => Promise.resolve({ custom: [] })),
    on: vi.fn(() => () => {}),
    dispose: vi.fn(),
    ...overrides,
  } as unknown as UiBackend;
}

function renderDialog(backend: UiBackend): void {
  render(
    <I18nProvider>
      <SettingsDialog open backend={backend} onClose={() => {}} />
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

describe('SettingsDialog', () => {
  it('shows both provider cards and the web-search switch', async () => {
    const backend = fakeBackend();
    renderDialog(backend);

    expect(await screen.findByText('Подписка OpenCode')).toBeTruthy();
    expect(screen.getByText('Свой API (OpenAI-совместимый)')).toBeTruthy();
    expect(screen.getByText('Веб-поиск')).toBeTruthy();
    expect(screen.getByText('Поисковые запросы уходят во внешний сервис (Exa).')).toBeTruthy();
  });

  it('checks and saves a custom API, then lists its models', async () => {
    const user = userEvent.setup();
    const backend = fakeBackend();
    renderDialog(backend);

    const url = await screen.findByLabelText('Base URL');
    await user.type(url, 'http://127.0.0.1:8080/v1');
    await user.click(screen.getByRole('button', { name: 'Проверить и сохранить' }));

    await waitFor(() => {
      expect(backend['settings.setCustom']).toHaveBeenCalledWith({
        baseURL: 'http://127.0.0.1:8080/v1',
        apiKey: null,
      });
    });
    expect(await screen.findByRole('button', { name: /^Модель по умолчанию/u })).toBeTruthy();
    expect(screen.getAllByTestId('settings-key-storage')[0]?.textContent).toBe(
      'Ключ хранится в системном хранилище ключей.',
    );
  });

  it('saves the custom default model through settings.setDefaultModel', async () => {
    const user = userEvent.setup();
    const backend = fakeBackend();
    renderDialog(backend);

    await user.type(await screen.findByLabelText('Base URL'), 'http://127.0.0.1:8080/v1');
    await user.click(screen.getByRole('button', { name: 'Проверить и сохранить' }));
    const trigger = await screen.findByRole('button', { name: /^Модель по умолчанию/u });
    expect(trigger.getAttribute('aria-label')).toBe('Модель по умолчанию: Qwen Local');
    await user.click(trigger);
    await user.click(screen.getByRole('menuitem', { name: 'Qwen Big' }));
    await waitFor(() => {
      expect(backend['settings.setDefaultModel']).toHaveBeenCalledWith({ model: 'qwen-big' });
    });
  });

  it('marks the selected custom model as accepting images (X25)', async () => {
    const user = userEvent.setup();
    const backend = fakeBackend();
    renderDialog(backend);

    await user.type(await screen.findByLabelText('Base URL'), 'http://127.0.0.1:8080/v1');
    await user.click(screen.getByRole('button', { name: 'Проверить и сохранить' }));
    const checkbox = await screen.findByRole('checkbox', { name: 'Модель понимает картинки' });
    expect((checkbox as HTMLInputElement).checked).toBe(false);
    await user.click(checkbox);

    await waitFor(() => {
      expect(backend['settings.setModelImageSupport']).toHaveBeenCalledWith({
        model: 'qwen-local',
        supported: true,
      });
    });
  });

  it('shows the prepared RU text of a failed key check under the field', async () => {
    const user = userEvent.setup();
    const backend = fakeBackend({
      'settings.setCustom': vi.fn(() =>
        Promise.reject(
          new BackendError('settings.keyRejected', 'rejected', {
            ru: 'Сервис отклонил ключ.',
            en: 'The service rejected the key.',
          }),
        ),
      ),
    });
    renderDialog(backend);

    await user.type(await screen.findByLabelText('Base URL'), 'http://127.0.0.1:1/v1');
    await user.click(screen.getByRole('button', { name: 'Проверить и сохранить' }));

    expect((await screen.findByRole('alert')).textContent).toContain('Сервис отклонил ключ.');
  });

  it('toggles autosave through settings.setAutosave', async () => {
    const user = userEvent.setup();
    const backend = fakeBackend();
    renderDialog(backend);

    const checkbox = await screen.findByRole('checkbox', { name: /Автосохранение/u });
    await user.click(checkbox);

    await waitFor(() => {
      expect(backend['settings.setAutosave']).toHaveBeenCalledWith({ enabled: false });
    });
  });

  it('toggles the credit switch through settings.setCredit', async () => {
    const user = userEvent.setup();
    const backend = fakeBackend();
    renderDialog(backend);

    const checkbox = await screen.findByRole('checkbox', {
      name: /Добавлять подпись Siqraft/u,
    });
    await user.click(checkbox);

    await waitFor(() => {
      expect(backend['settings.setCredit']).toHaveBeenCalledWith({ enabled: false });
    });
  });

  it('explains that the Web mode has no agent', async () => {
    const backend = fakeBackend({
      'settings.get': vi.fn(() =>
        Promise.reject(
          new BackendError(
            'agent.unsupported',
            'Agent methods require the server; the Web mode runs without an agent.',
          ),
        ),
      ),
    });
    renderDialog(backend);

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Агент доступен в приложении и в siqraft serve.');
  });
});
