import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { SecretName, SecretStore } from '@siqraft/server';

/**
 * The part of Electron `safeStorage` this adapter needs. Keeping it narrow
 * lets the adapter be unit-tested with a fake, without loading Electron.
 */
export interface SafeStorageApi {
  isEncryptionAvailable(): boolean;
  encryptString(plainText: string): Buffer;
  decryptString(encrypted: Buffer): string;
  /**
   * Linux only: the selected keyring backend (`gnome_libsecret`, `kwallet`, …),
   * or `basic_text`/`unknown`. Optional so tests and older mocks stay simple.
   */
  getSelectedStorageBackend?(): string;
}

export interface SafeStorageSecretStoreOptions {
  /** `<appData>/secrets` in production. */
  readonly dir: string;
  readonly safeStorage: SafeStorageApi;
  /** Test seam; defaults to the running platform. */
  readonly platform?: NodeJS.Platform;
}

/**
 * On Linux Electron reports `isEncryptionAvailable() === true` even when no
 * keyring is present; it then uses the fixed `basic_text` key, which is
 * effectively plain text. Only a real keyring backend counts as persisted.
 */
const LINUX_PLAINTEXT_BACKENDS = new Set(['basic_text', 'unknown']);

function isPersistedStore(safeStorage: SafeStorageApi, platform: NodeJS.Platform): boolean {
  if (!safeStorage.isEncryptionAvailable()) {
    return false;
  }
  if (platform !== 'linux') {
    return true;
  }
  const backend = safeStorage.getSelectedStorageBackend?.();
  return backend !== undefined && !LINUX_PLAINTEXT_BACKENDS.has(backend);
}

const FILE_NAMES: Record<SecretName, string> = {
  opencodeApiKey: 'opencode-api-key.bin',
  providerApiKey: 'provider-api-key.bin',
};

function errorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('code' in error)) {
    return undefined;
  }
  const code: unknown = error.code;
  return typeof code === 'string' ? code : undefined;
}

/**
 * Desktop secret storage. Ciphertext goes to `<dir>/<name>.bin` through
 * `safeStorage` (Linux keyring / Windows DPAPI). When the platform has no real
 * keyring (including Linux `basic_text`), keys stay in memory until exit and
 * `isPersisted()` stays false so the UI can explain that the key must be
 * re-entered next time.
 *
 * Electron's `safeStorage` reports availability only after the app is ready;
 * `main.ts` constructs this store inside `app.whenReady()`.
 */
class SafeStorageSecretStore implements SecretStore {
  private readonly dir: string;
  private readonly safeStorage: SafeStorageApi;
  private readonly persisted: boolean;
  private readonly memory = new Map<SecretName, string>();

  constructor(options: SafeStorageSecretStoreOptions) {
    this.dir = options.dir;
    this.safeStorage = options.safeStorage;
    this.persisted = isPersistedStore(options.safeStorage, options.platform ?? process.platform);
  }

  async get(name: SecretName): Promise<string | undefined> {
    if (!this.persisted) {
      return this.memory.get(name);
    }

    let encrypted: Buffer;
    try {
      encrypted = await readFile(this.path(name));
    } catch (error) {
      if (errorCode(error) === 'ENOENT') {
        return undefined;
      }
      throw error;
    }

    try {
      return this.safeStorage.decryptString(encrypted);
    } catch {
      // A corrupt or foreign-key ciphertext is treated as missing; it must not
      // leak into logs.
      return undefined;
    }
  }

  async set(name: SecretName, value: string): Promise<void> {
    if (!this.persisted) {
      this.memory.set(name, value);
      return;
    }

    await mkdir(this.dir, { recursive: true, mode: 0o700 });
    const encrypted = this.safeStorage.encryptString(value);
    const target = this.path(name);
    const temp = join(this.dir, `.${FILE_NAMES[name]}.tmp-${randomBytes(6).toString('hex')}`);
    try {
      await writeFile(temp, encrypted, { mode: 0o600 });
      await rename(temp, target);
    } catch (error) {
      await rm(temp, { force: true }).catch(() => {});
      throw error;
    }
  }

  async delete(name: SecretName): Promise<void> {
    if (!this.persisted) {
      this.memory.delete(name);
      return;
    }
    await rm(this.path(name), { force: true });
  }

  isPersisted(): boolean {
    return this.persisted;
  }

  private path(name: SecretName): string {
    return join(this.dir, FILE_NAMES[name]);
  }
}

export function createSafeStorageSecretStore(options: SafeStorageSecretStoreOptions): SecretStore {
  return new SafeStorageSecretStore(options);
}
