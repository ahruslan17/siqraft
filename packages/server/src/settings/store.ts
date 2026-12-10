import { randomBytes } from 'node:crypto';
import { basename, dirname, join } from 'node:path';

import { renameWithRetry } from '../documents/atomic-write.js';
import { nodeFsAdapter, type FsAdapter } from '../documents/fs-adapter.js';
import {
  DEFAULT_SETTINGS,
  type AgentModelSettings,
  type CustomProviderSettings,
  type Settings,
} from './types.js';

/** Settings live next to agent state, separated from package data. */
export const SETTINGS_DIR = 'agent';
export const SETTINGS_FILE = 'settings.json';

export interface SettingsStoreOptions {
  /** Application data directory (`defaultDataDir()` in production). */
  readonly dataDir: string;
  /** Test seam; defaults to the real filesystem. */
  readonly fs?: FsAdapter;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function errorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('code' in error)) {
    return undefined;
  }
  const code: unknown = error.code;
  return typeof code === 'string' ? code : undefined;
}

function parseCustom(value: unknown): CustomProviderSettings | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const baseURL = value['baseURL'];
  if (typeof baseURL !== 'string' || baseURL.trim() === '') {
    return undefined;
  }
  const rawModels = value['models'];
  if (!Array.isArray(rawModels)) {
    return undefined;
  }
  const models: string[] = [];
  for (const item of rawModels) {
    if (typeof item !== 'string') {
      return undefined;
    }
    if (!models.includes(item)) {
      models.push(item);
    }
  }
  const rawSelected = value['selectedModel'];
  const rawImages = value['imageModels'];
  const imageModels: string[] = [];
  if (Array.isArray(rawImages)) {
    for (const item of rawImages) {
      if (typeof item === 'string' && models.includes(item) && !imageModels.includes(item)) {
        imageModels.push(item);
      }
    }
  }
  return {
    baseURL: baseURL.trim(),
    models,
    ...(typeof rawSelected === 'string' && rawSelected !== ''
      ? { selectedModel: rawSelected }
      : {}),
    imageModels,
  };
}

function defaultSettings(): Settings {
  return {
    ...DEFAULT_SETTINGS,
    websearch: { ...DEFAULT_SETTINGS.websearch },
    editor: { ...DEFAULT_SETTINGS.editor },
  };
}

function parseAgent(value: unknown): AgentModelSettings | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const selectedModel = value['selectedModel'];
  if (typeof selectedModel !== 'string' || selectedModel === '') {
    return undefined;
  }
  return { selectedModel };
}

function parseSettings(value: unknown): Settings {
  if (!isRecord(value)) {
    return defaultSettings();
  }

  const rawWebsearch = value['websearch'];
  const websearch =
    isRecord(rawWebsearch) && typeof rawWebsearch['enabled'] === 'boolean'
      ? { enabled: rawWebsearch['enabled'] }
      : { ...DEFAULT_SETTINGS.websearch };

  const rawEditor = value['editor'];
  const editor =
    isRecord(rawEditor) && typeof rawEditor['autosave'] === 'boolean'
      ? {
          autosave: rawEditor['autosave'],
          // R-CREDIT-4: settings written before this release have no `credit`,
          // and the owner decision is that the credit is on by default.
          credit:
            typeof rawEditor['credit'] === 'boolean'
              ? rawEditor['credit']
              : DEFAULT_SETTINGS.editor.credit,
        }
      : { ...DEFAULT_SETTINGS.editor };

  const rawOpenCode = value['opencode'];
  const opencode =
    isRecord(rawOpenCode) && typeof rawOpenCode['enabled'] === 'boolean'
      ? { enabled: rawOpenCode['enabled'] }
      : undefined;

  const custom = parseCustom(value['custom']);
  const agent = parseAgent(value['agent']);

  return {
    ...(opencode === undefined ? {} : { opencode }),
    ...(custom === undefined ? {} : { custom }),
    ...(agent === undefined ? {} : { agent }),
    websearch,
    editor,
  };
}

function serialize(settings: Settings): string {
  const document = {
    ...(settings.opencode === undefined
      ? {}
      : { opencode: { enabled: settings.opencode.enabled } }),
    ...(settings.custom === undefined
      ? {}
      : {
          custom: {
            baseURL: settings.custom.baseURL,
            models: [...settings.custom.models],
            ...(settings.custom.selectedModel === undefined
              ? {}
              : { selectedModel: settings.custom.selectedModel }),
            imageModels: [...settings.custom.imageModels],
          },
        }),
    ...(settings.agent?.selectedModel === undefined
      ? {}
      : { agent: { selectedModel: settings.agent.selectedModel } }),
    websearch: { enabled: settings.websearch.enabled },
    editor: { autosave: settings.editor.autosave, credit: settings.editor.credit },
  };
  return `${JSON.stringify(document, null, 2)}\n`;
}

/**
 * JSON settings with an atomic replace on write. The file never holds secret
 * values; keys live in the `SecretStore` (INV-A1).
 */
export class SettingsStore {
  private readonly fs: FsAdapter;
  readonly file: string;

  constructor(options: SettingsStoreOptions) {
    this.fs = options.fs ?? nodeFsAdapter;
    this.file = join(options.dataDir, SETTINGS_DIR, SETTINGS_FILE);
  }

  async load(): Promise<Settings> {
    let text: string;
    try {
      text = new TextDecoder().decode(await this.fs.readFile(this.file));
    } catch (error) {
      if (errorCode(error) === 'ENOENT') {
        return defaultSettings();
      }
      throw error;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(text) as unknown;
    } catch {
      // A damaged settings file must not block startup; defaults are safe and
      // the next save overwrites the file.
      return defaultSettings();
    }
    return parseSettings(parsed);
  }

  async save(settings: Settings): Promise<void> {
    const text = serialize(settings);
    await this.writeAtomically(new TextEncoder().encode(text));
  }

  private async writeAtomically(bytes: Uint8Array): Promise<void> {
    const directory = dirname(this.file);
    await this.fs.mkdir(directory);
    const temp = join(
      directory,
      `.${basename(this.file)}.siqraft-tmp-${randomBytes(6).toString('hex')}`,
    );

    try {
      await this.fs.writeFile(temp, bytes);
      await this.fs.fsync(temp);
      await renameWithRetry(this.fs, temp, this.file);
    } catch (error) {
      try {
        await this.fs.unlink(temp);
      } catch {
        // The temp file may not exist; the original error is what matters.
      }
      throw error;
    }

    await this.fs.fsyncDirectory(directory);
  }
}
