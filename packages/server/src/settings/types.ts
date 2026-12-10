/** Connection settings stored in `<dataDir>/agent/settings.json` (no keys). */
export interface OpenCodeSettings {
  readonly enabled: boolean;
}

export interface CustomProviderSettings {
  readonly baseURL: string;
  readonly models: readonly string[];
  readonly selectedModel?: string;
  /** X25: models the owner marked as accepting images; off by default. */
  readonly imageModels: readonly string[];
}

export interface WebsearchSettings {
  readonly enabled: boolean;
}

/** Editor behaviour stored with the agent settings (X21, R-CREDIT-4). */
export interface EditorSettings {
  /** Saves the package automatically after every operation; on by default. */
  readonly autosave: boolean;
  /**
   * `R-CREDIT-4`: seeds the Siqraft credit block in new packages and adds it to
   * an opened package on its first edit. On by default; the package checkbox
   * and its per-package opt-out work even when this is off.
   */
  readonly credit: boolean;
}

/**
 * X22: the model picked in the chat header. It lives next to the connection
 * settings so the next `session/new` can start on the same model.
 */
export interface AgentModelSettings {
  readonly selectedModel?: string;
}

export interface Settings {
  readonly opencode?: OpenCodeSettings;
  readonly custom?: CustomProviderSettings;
  readonly agent?: AgentModelSettings;
  readonly websearch: WebsearchSettings;
  readonly editor: EditorSettings;
}

/**
 * Web search is part of the product (docs/harness.md), so a fresh install has
 * it on; the user can still turn it off from the settings screen. Autosave is
 * on by default too: a crash must not lose progress (X21).
 */
export const DEFAULT_SETTINGS: Settings = {
  websearch: { enabled: true },
  editor: { autosave: true, credit: true },
};

export type SettingsErrorCode =
  | 'settings.keyEmpty'
  | 'settings.keyRejected'
  | 'settings.invalidBaseURL'
  | 'settings.modelsNotFound'
  | 'settings.modelsUnavailable'
  | 'settings.invalidModels'
  | 'settings.modelNotFound'
  | 'settings.secretStore';

/** Russian and English text the UI shows; the code stays the source of truth. */
export interface SettingsErrorMessages {
  readonly ru: string;
  readonly en: string;
}

const ERROR_MESSAGES: Record<SettingsErrorCode, SettingsErrorMessages> = {
  'settings.keyEmpty': {
    ru: 'Введите ключ: пустое значение не сохраняется.',
    en: 'Enter a key: an empty value is not saved.',
  },
  'settings.keyRejected': {
    ru: 'Сервис отклонил ключ. Проверьте, что ключ скопирован полностью и ещё действует.',
    en: 'The service rejected the key. Check that it was copied completely and is still valid.',
  },
  'settings.invalidBaseURL': {
    ru: 'Введите адрес API вида https://host/v1 — только http или https, без логина и пароля.',
    en: 'Enter an API address like https://host/v1 — http or https only, without a user name or password.',
  },
  'settings.modelsNotFound': {
    ru: 'По адресу /models ничего не найдено. Проверьте base URL: возможно, не хватает /v1.',
    en: 'Nothing was found at /models. Check the base URL: it may be missing /v1.',
  },
  'settings.modelsUnavailable': {
    ru: 'Не удалось получить список моделей. Проверьте сеть и адрес сервера.',
    en: 'Could not fetch the model list. Check the network and the server address.',
  },
  'settings.invalidModels': {
    ru: 'Сервер ответил не списком моделей. Укажите OpenAI-совместимый base URL.',
    en: 'The server did not return a model list. Use an OpenAI-compatible base URL.',
  },
  'settings.modelNotFound': {
    ru: 'Такой модели нет в списке своего API. Проверьте список моделей.',
    en: 'That model is not in your API model list. Check the model list.',
  },
  'settings.secretStore': {
    ru: 'Не удалось сохранить ключ в хранилище секретов.',
    en: 'Could not save the key to the secret store.',
  },
};

/**
 * Settings failure with a stable protocol code and prepared RU/EN text. The
 * message never contains a key or a request header (INV-A1).
 */
export class SettingsError extends Error {
  readonly code: SettingsErrorCode;
  readonly messages: SettingsErrorMessages;

  constructor(code: SettingsErrorCode) {
    const messages = ERROR_MESSAGES[code];
    super(messages.en);
    this.name = 'SettingsError';
    this.code = code;
    this.messages = messages;
  }
}
