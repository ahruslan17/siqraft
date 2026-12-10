import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { createSafeStorageSecretStore, type SafeStorageApi } from './secret-store.js';

const roots: string[] = [];

afterEach(async () => {
  while (roots.length > 0) {
    await rm(roots.pop() ?? '', { recursive: true, force: true });
  }
});

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'siqraft-secrets-'));
  roots.push(dir);
  return dir;
}

/**
 * Fake encryption: reversible and the ciphertext never contains the plain text.
 * `backend: null` mimics a `safeStorage` without the Linux helper.
 */
function fakeSafeStorage(
  available: boolean,
  backend: string | null = 'gnome_libsecret',
): SafeStorageApi {
  return {
    isEncryptionAvailable: () => available,
    encryptString: (plain) => Buffer.from(`enc:${Buffer.from(plain).toString('base64')}`),
    decryptString: (encrypted) => {
      const text = encrypted.toString('utf8');
      if (!text.startsWith('enc:')) {
        throw new Error('undecryptable');
      }
      return Buffer.from(text.slice(4), 'base64').toString('utf8');
    },
    ...(backend === null ? {} : { getSelectedStorageBackend: () => backend }),
  };
}

function mode(stats: { mode: number }): number {
  return stats.mode & 0o777;
}

describe('createSafeStorageSecretStore', () => {
  it('stores ciphertext on disk and never the plain key when a keyring exists', async () => {
    const dir = await tempDir();
    const store = createSafeStorageSecretStore({
      dir,
      platform: 'linux',
      safeStorage: fakeSafeStorage(true),
    });

    await store.set('opencodeApiKey', 'oc_sk_plain_secret');
    expect(await store.get('opencodeApiKey')).toBe('oc_sk_plain_secret');
    expect(store.isPersisted()).toBe(true);
    expect(store.storageKind()).toBe('keyring');

    expect(await readdir(dir)).toEqual(['opencode-api-key.bin']);
    const bytes = await readFile(join(dir, 'opencode-api-key.bin'), 'utf8');
    expect(bytes).not.toContain('oc_sk_plain_secret');
  });

  it('keeps the two secret names in separate files', async () => {
    const dir = await tempDir();
    const store = createSafeStorageSecretStore({
      dir,
      platform: 'linux',
      safeStorage: fakeSafeStorage(true),
    });

    await store.set('opencodeApiKey', 'a');
    await store.set('providerApiKey', 'b');
    expect(await store.get('opencodeApiKey')).toBe('a');
    expect(await store.get('providerApiKey')).toBe('b');

    await store.delete('opencodeApiKey');
    expect(await store.get('opencodeApiKey')).toBeUndefined();
    expect(await store.get('providerApiKey')).toBe('b');
  });

  it('falls back to an owner-only file without a keyring and survives a new store', async () => {
    const dir = await tempDir();
    const store = createSafeStorageSecretStore({ dir, safeStorage: fakeSafeStorage(false) });

    await store.set('providerApiKey', 'file-only');
    expect(await store.get('providerApiKey')).toBe('file-only');
    expect(store.isPersisted()).toBe(true);
    expect(store.storageKind()).toBe('file');

    expect(await readdir(dir)).toEqual(['provider-api-key.key']);
    // Windows ignores POSIX modes; there the fallback is still an owner-only
    // file by location and must survive a new store.
    if (process.platform !== 'win32') {
      expect(mode(await stat(dir))).toBe(0o700);
      expect(mode(await stat(join(dir, 'provider-api-key.key')))).toBe(0o600);
    } else {
      expect((await stat(join(dir, 'provider-api-key.key'))).isFile()).toBe(true);
    }
    expect(await readFile(join(dir, 'provider-api-key.key'), 'utf8')).toBe('file-only');

    const restarted = createSafeStorageSecretStore({ dir, safeStorage: fakeSafeStorage(false) });
    expect(await restarted.get('providerApiKey')).toBe('file-only');
  });

  it('does not persist on Linux basic_text or unknown backends', async () => {
    for (const backend of ['basic_text', 'unknown']) {
      const dir = await tempDir();
      const store = createSafeStorageSecretStore({
        dir,
        platform: 'linux',
        safeStorage: fakeSafeStorage(true, backend),
      });

      expect(store.storageKind(), backend).toBe('file');
      await store.set('opencodeApiKey', 'plain-text-only');
      expect(await store.get('opencodeApiKey')).toBe('plain-text-only');
      expect(await readdir(dir), backend).toEqual(['opencode-api-key.key']);
    }
  });

  it('does not persist on Linux when the backend is not reported', async () => {
    const dir = await tempDir();
    const store = createSafeStorageSecretStore({
      dir,
      platform: 'linux',
      safeStorage: fakeSafeStorage(true, null),
    });

    await store.set('providerApiKey', 'file-only');
    expect(store.storageKind()).toBe('file');
    expect(await readdir(dir)).toEqual(['provider-api-key.key']);
  });

  it('migrates a file-fallback key into the keyring on the next write', async () => {
    const dir = await tempDir();
    const withoutKeyring = createSafeStorageSecretStore({
      dir,
      safeStorage: fakeSafeStorage(false),
    });
    await withoutKeyring.set('opencodeApiKey', 'migrate-me');
    expect(await readdir(dir)).toEqual(['opencode-api-key.key']);

    // The keyring appeared later: the old value is still readable.
    const withKeyring = createSafeStorageSecretStore({
      dir,
      platform: 'linux',
      safeStorage: fakeSafeStorage(true),
    });
    expect(withKeyring.storageKind()).toBe('keyring');
    expect(await withKeyring.get('opencodeApiKey')).toBe('migrate-me');

    await withKeyring.set('opencodeApiKey', 'migrate-me');
    expect(await readdir(dir)).toEqual(['opencode-api-key.bin']);
    expect(withKeyring.isPersisted()).toBe(true);
  });

  it('treats missing and corrupt ciphertext as a missing key', async () => {
    const dir = await tempDir();
    const store = createSafeStorageSecretStore({
      dir,
      platform: 'linux',
      safeStorage: fakeSafeStorage(true),
    });
    expect(await store.get('opencodeApiKey')).toBeUndefined();

    await writeFile(join(dir, 'opencode-api-key.bin'), 'garbage', 'utf8');
    expect(await store.get('opencodeApiKey')).toBeUndefined();
  });
});
