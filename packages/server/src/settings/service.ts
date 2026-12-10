import type { OpenCodeModels, SecretStorage, SettingsView } from '@siqraft/protocol';

import {
  checkOpenCodeKey,
  fetchModelIds,
  normalizeBaseURL,
  type ModelCheckOptions,
} from './model-check.js';
import type { SecretName, SecretStore } from './secret-store.js';
import { SettingsStore } from './store.js';
import { SettingsError, type CustomProviderSettings, type Settings } from './types.js';

export interface SettingsServiceOptions {
  readonly dataDir: string;
  readonly secrets: SecretStore;
  /** Test seam; defaults to a store over `dataDir`. */
  readonly store?: SettingsStore;
  /** Test seam for key checks (fake HTTP server, short timeout). */
  readonly http?: ModelCheckOptions;
  /**
   * X21: called after the autosave setting is written, so the document service
   * picks the new value without re-reading the file on every operation.
   */
  readonly onAutosaveChanged?: (enabled: boolean) => void;
  /**
   * R-CREDIT-4: called after the global credit setting is written, so the
   * document service picks the new value without re-reading the file.
   */
  readonly onCreditChanged?: (enabled: boolean) => void;
}

export interface SetOpenCodeResult {
  readonly settings: SettingsView;
  readonly opencode?: OpenCodeModels;
}

export interface SetCustomResult {
  readonly settings: SettingsView;
  readonly models: string[];
}

export interface SetWebsearchResult {
  readonly settings: SettingsView;
}

export interface RefreshModelsResult {
  readonly custom: string[];
  readonly opencode?: OpenCodeModels;
}

function withOpenCode(settings: Settings, enabled: boolean): Settings {
  return { ...settings, opencode: { enabled } };
}

function buildView(
  settings: Settings,
  storage: SecretStorage,
  opencode: { readonly hasKey: boolean; readonly persisted: boolean },
  custom: { readonly hasKey: boolean; readonly persisted: boolean },
): SettingsView {
  const customSettings = settings.custom;
  return {
    opencode: {
      enabled: settings.opencode?.enabled ?? false,
      hasKey: opencode.hasKey,
      persisted: opencode.persisted,
    },
    custom: {
      ...(customSettings === undefined ? {} : { baseURL: customSettings.baseURL }),
      models: customSettings === undefined ? [] : [...customSettings.models],
      ...(customSettings?.selectedModel === undefined
        ? {}
        : { selectedModel: customSettings.selectedModel }),
      imageModels: customSettings === undefined ? [] : [...customSettings.imageModels],
      hasKey: custom.hasKey,
      persisted: custom.persisted,
    },
    storage,
    agent: {
      ...(settings.agent?.selectedModel === undefined
        ? {}
        : { selectedModel: settings.agent.selectedModel }),
    },
    websearch: { enabled: settings.websearch.enabled },
    editor: { autosave: settings.editor.autosave, credit: settings.editor.credit },
  };
}

function customSettings(
  baseURL: string,
  models: readonly string[],
  previousSelected: string | undefined,
  previousImages: readonly string[] = [],
): CustomProviderSettings {
  const selectedModel =
    previousSelected !== undefined && models.includes(previousSelected)
      ? previousSelected
      : models[0];
  return {
    baseURL,
    models: [...models],
    ...(selectedModel === undefined ? {} : { selectedModel }),
    imageModels: previousImages.filter((model) => models.includes(model)),
  };
}

function trimmedKey(apiKey: string | null): string | undefined {
  if (apiKey === null) {
    return undefined;
  }
  const value = apiKey.trim();
  return value === '' ? undefined : value;
}

/**
 * Settings and secret orchestration for the RPC layer. Validation happens
 * before anything is written; a failed check leaves both the settings file and
 * the secret store untouched.
 */
export class SettingsService {
  private readonly store: SettingsStore;
  private readonly secrets: SecretStore;
  private readonly http: ModelCheckOptions;
  private readonly onAutosaveChanged: ((enabled: boolean) => void) | undefined;
  private readonly onCreditChanged: ((enabled: boolean) => void) | undefined;

  constructor(options: SettingsServiceOptions) {
    this.store = options.store ?? new SettingsStore({ dataDir: options.dataDir });
    this.secrets = options.secrets;
    this.http = options.http ?? {};
    this.onAutosaveChanged = options.onAutosaveChanged;
    this.onCreditChanged = options.onCreditChanged;
  }

  async get(): Promise<SettingsView> {
    const settings = await this.store.load();
    const [opencodeKey, providerKey] = await Promise.all([
      this.readSecret('opencodeApiKey'),
      this.readSecret('providerApiKey'),
    ]);
    const persisted = this.secrets.isPersisted();
    return buildView(
      settings,
      this.secrets.storageKind(),
      { hasKey: opencodeKey !== undefined, persisted },
      { hasKey: providerKey !== undefined, persisted },
    );
  }

  async setOpenCode(apiKey: string | null): Promise<SetOpenCodeResult> {
    if (apiKey === null) {
      const current = await this.store.load();
      await this.replaceSecret('opencodeApiKey', undefined, () =>
        this.store.save(withOpenCode(current, false)),
      );
      return { settings: await this.get() };
    }

    const key = trimmedKey(apiKey);
    if (key === undefined) {
      throw new SettingsError('settings.keyEmpty');
    }
    const check = await checkOpenCodeKey(key, this.http);
    const current = await this.store.load();
    await this.replaceSecret('opencodeApiKey', key, () =>
      this.store.save(withOpenCode(current, true)),
    );
    return { settings: await this.get(), opencode: check };
  }

  async setCustom(input: {
    readonly baseURL: string;
    readonly apiKey: string | null;
  }): Promise<SetCustomResult> {
    const normalized = normalizeBaseURL(input.baseURL);
    const key = trimmedKey(input.apiKey);
    const models = await fetchModelIds(normalized.modelsURL, key ?? '', this.http);
    const current = await this.store.load();
    const custom = customSettings(
      normalized.baseURL,
      models,
      current.custom?.selectedModel,
      current.custom?.imageModels,
    );
    await this.replaceSecret('providerApiKey', key, () => this.store.save({ ...current, custom }));
    return { settings: await this.get(), models };
  }

  async setWebsearch(input: { readonly enabled: boolean }): Promise<SetWebsearchResult> {
    const current = await this.store.load();
    await this.store.save({ ...current, websearch: { enabled: input.enabled } });
    return { settings: await this.get() };
  }

  /** X21: writes the autosave switch and tells the document service about it. */
  async setAutosave(input: { readonly enabled: boolean }): Promise<SetWebsearchResult> {
    const current = await this.store.load();
    await this.store.save({
      ...current,
      editor: { ...current.editor, autosave: input.enabled },
    });
    this.onAutosaveChanged?.(input.enabled);
    return { settings: await this.get() };
  }

  /**
   * R-CREDIT-4: the global credit switch. Off means nothing is added
   * automatically, including to new packages; the package checkbox still works.
   */
  async setCredit(input: { readonly enabled: boolean }): Promise<SetWebsearchResult> {
    const current = await this.store.load();
    await this.store.save({ ...current, editor: { ...current.editor, credit: input.enabled } });
    this.onCreditChanged?.(input.enabled);
    return { settings: await this.get() };
  }

  /** Sets the custom provider default model; it feeds `model` in the agent config. */
  async setDefaultModel(input: { readonly model: string }): Promise<SetWebsearchResult> {
    const current = await this.store.load();
    const custom = current.custom;
    if (custom === undefined || !custom.models.includes(input.model)) {
      throw new SettingsError('settings.modelNotFound');
    }
    await this.store.save({
      ...current,
      custom: { ...custom, selectedModel: input.model },
    });
    return { settings: await this.get() };
  }

  /**
   * X25: marks one model of the custom API as accepting images. The flag is
   * saved as a list, so models keep their state when the list is refreshed.
   */
  async setModelImageSupport(input: {
    readonly model: string;
    readonly supported: boolean;
  }): Promise<SetWebsearchResult> {
    const current = await this.store.load();
    const custom = current.custom;
    if (custom === undefined || !custom.models.includes(input.model)) {
      throw new SettingsError('settings.modelNotFound');
    }
    const others = custom.imageModels.filter((model) => model !== input.model);
    const imageModels = input.supported ? [...others, input.model] : others;
    await this.store.save({ ...current, custom: { ...custom, imageModels } });
    return { settings: await this.get() };
  }

  /**
   * X22: remembers the model picked in the chat header. The agent applies it on
   * the next `session/new` when it still offers that model; membership is
   * checked there because the model list comes from the running agent.
   */
  async setSelectedModel(model: string): Promise<void> {
    const value = model.trim();
    if (value === '') {
      return;
    }
    const current = await this.store.load();
    await this.store.save({ ...current, agent: { selectedModel: value } });
  }

  async refreshModels(): Promise<RefreshModelsResult> {
    const current = await this.store.load();
    const [opencodeKey, providerKey] = await Promise.all([
      this.readSecret('opencodeApiKey'),
      this.readSecret('providerApiKey'),
    ]);

    const opencode =
      opencodeKey === undefined ? undefined : await checkOpenCodeKey(opencodeKey, this.http);

    let customModels: string[] = [];
    if (current.custom !== undefined) {
      const normalized = normalizeBaseURL(current.custom.baseURL);
      const models = await fetchModelIds(normalized.modelsURL, providerKey ?? '', this.http);
      const custom = customSettings(
        normalized.baseURL,
        models,
        current.custom.selectedModel,
        current.custom.imageModels,
      );
      await this.store.save({ ...current, custom });
      customModels = models;
    }

    return opencode === undefined ? { custom: customModels } : { custom: customModels, opencode };
  }

  private async readSecret(name: SecretName): Promise<string | undefined> {
    try {
      return await this.secrets.get(name);
    } catch {
      throw new SettingsError('settings.secretStore');
    }
  }

  private async writeSecret(name: SecretName, value: string | undefined): Promise<void> {
    try {
      if (value === undefined) {
        await this.secrets.delete(name);
      } else {
        await this.secrets.set(name, value);
      }
    } catch {
      throw new SettingsError('settings.secretStore');
    }
  }

  /**
   * Writes the secret, then the settings. If the settings write fails, the
   * previous secret value is restored so the two stay consistent.
   */
  private async replaceSecret(
    name: SecretName,
    value: string | undefined,
    apply: () => Promise<void>,
  ): Promise<void> {
    let previous: string | undefined;
    try {
      previous = await this.secrets.get(name);
    } catch {
      throw new SettingsError('settings.secretStore');
    }
    await this.writeSecret(name, value);
    try {
      await apply();
    } catch (error) {
      try {
        await this.writeSecret(name, previous);
      } catch {
        // The original failure is the useful one.
      }
      throw error;
    }
  }
}
