import { randomBytes } from 'node:crypto';
import { chmod, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';

import type { SecretName, SecretStorageKind, SecretStore } from '@siqraft/server';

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
  opencodeApiKey: 'opencode-api-key',
  providerApiKey: 'provider-api-key',
};

/** Keyring ciphertext (`<name>.bin`). */
const CIPHER_SUFFIX = '.bin';

/**
 * X22: no-keyring fallback (`<name>.key`). The value is stored as-is, so the
 * containing directory stays 0700 and the file 0600.
 */
const PLAIN_SUFFIX = '.key';

function errorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('code' in error)) {
    return undefined;
  }
  const code: unknown = error.code;
  return typeof code === 'string' ? code : undefined;
}

/**
 * Desktop secret storage (INV-A1). A real OS keyring (Linux keyring, Windows
 * DPAPI, macOS Keychain) keeps ciphertext in `<dir>/<name>.bin`.
 *
 * When the platform has no real keyring (Linux `basic_text`/`unknown`, no
 * DBus or gnome-keyring, an AppImage started outside a session), X22 falls back
 * to a plain `<dir>/<name>.key` file with mode 0600 and a 0700 directory that
 * only the owner can read; the UI says so. The plaintext never leaves that
 * directory and never reaches the agent config, logs or `.siq` (INV-A1).
 *
 * If a keyring shows up later, the next `set()` writes the ciphertext and
 * removes the plaintext file; `get()` still reads the old file until then, so
 * the value is not lost. Values are cached in memory too, so a value written
 * before the store gained persistence is not dropped on the next read.
 *
 * Electron's `safeStorage` reports availability only after the app is ready;
 * `main.ts` constructs this store inside `app.whenReady()`.
 */
class SafeStorageSecretStore implements SecretStore {
  private readonly dir: string;
  private readonly safeStorage: SafeStorageApi;
  private readonly kind: Exclude<SecretStorageKind, 'memory'>;
  private readonly memory = new Map<SecretName, string>();
  private readonly keyring: boolean;

  constructor(options: SafeStorageSecretStoreOptions) {
    this.dir = options.dir;
    this.safeStorage = options.safeStorage;
    this.keyring = isPersistedStore(options.safeStorage, options.platform ?? process.platform);
    this.kind = this.keyring ? 'keyring' : 'file';
  }

  async get(name: SecretName): Promise<string | undefined> {
    const cached = this.memory.get(name);
    if (cached !== undefined) {
      return cached;
    }

    if (this.keyring) {
      const encrypted = await this.readOptional(this.cipherPath(name));
      if (encrypted !== undefined) {
        try {
          const value = this.safeStorage.decryptString(encrypted);
          this.memory.set(name, value);
          return value;
        } catch {
          // A corrupt or foreign-key ciphertext is treated as missing; it must
          // not leak into logs. Fall through to a leftover fallback file.
        }
      }
    }

    const plain = await this.readOptional(this.plainPath(name));
    if (plain === undefined) {
      return undefined;
    }
    const value = plain.toString('utf8');
    this.memory.set(name, value);
    return value;
  }

  async set(name: SecretName, value: string): Promise<void> {
    this.memory.set(name, value);
    if (this.keyring) {
      await this.writeAtomically(this.cipherPath(name), this.safeStorage.encryptString(value));
      // X22 migration: the value used to live in the no-keyring fallback file.
      await rm(this.plainPath(name), { force: true });
      return;
    }

    await this.writeAtomically(this.plainPath(name), Buffer.from(value, 'utf8'));
    // A ciphertext left by an earlier keyring is unreadable now; drop it so the
    // directory never keeps two copies of the same secret.
    await rm(this.cipherPath(name), { force: true }).catch(() => {});
  }

  async delete(name: SecretName): Promise<void> {
    this.memory.delete(name);
    await rm(this.cipherPath(name), { force: true });
    await rm(this.plainPath(name), { force: true });
  }

  isPersisted(): boolean {
    return true;
  }

  storageKind(): SecretStorageKind {
    return this.kind;
  }

  private cipherPath(name: SecretName): string {
    return join(this.dir, `${FILE_NAMES[name]}${CIPHER_SUFFIX}`);
  }

  private plainPath(name: SecretName): string {
    return join(this.dir, `${FILE_NAMES[name]}${PLAIN_SUFFIX}`);
  }

  private async readOptional(path: string): Promise<Buffer | undefined> {
    try {
      return await readFile(path);
    } catch (error) {
      if (errorCode(error) === 'ENOENT') {
        return undefined;
      }
      throw error;
    }
  }

  /**
   * Writes through a uniquely named temp file and renames it, so a crash never
   * leaves a partial secret behind.
   */
  private async writeAtomically(target: string, bytes: Buffer): Promise<void> {
    await mkdir(this.dir, { recursive: true, mode: 0o700 });
    await chmod(this.dir, 0o700).catch(() => {});
    const temp = join(this.dir, `.${basename(target)}.tmp-${randomBytes(6).toString('hex')}`);
    try {
      await writeFile(temp, bytes, { mode: 0o600 });
      await chmod(temp, 0o600).catch(() => {});
      await rename(temp, target);
    } catch (error) {
      await rm(temp, { force: true }).catch(() => {});
      throw error;
    }
  }
}

export function createSafeStorageSecretStore(options: SafeStorageSecretStoreOptions): SecretStore {
  return new SafeStorageSecretStore(options);
}
