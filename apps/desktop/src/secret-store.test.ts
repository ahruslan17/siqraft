import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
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

describe('createSafeStorageSecretStore', () => {
  it('stores ciphertext on disk and never the plain key', async () => {
    const dir = await tempDir();
    const store = createSafeStorageSecretStore({
      dir,
      platform: 'linux',
      safeStorage: fakeSafeStorage(true),
    });

    await store.set('opencodeApiKey', 'oc_sk_plain_secret');
    expect(await store.get('opencodeApiKey')).toBe('oc_sk_plain_secret');
    expect(store.isPersisted()).toBe(true);

    const files = await readdir(dir);
    expect(files).toEqual(['opencode-api-key.bin']);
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

  it('falls back to memory when the OS keyring is unavailable', async () => {
    const dir = await tempDir();
    const store = createSafeStorageSecretStore({ dir, safeStorage: fakeSafeStorage(false) });

    await store.set('providerApiKey', 'memory-only');
    expect(await store.get('providerApiKey')).toBe('memory-only');
    expect(store.isPersisted()).toBe(false);
    expect(await readdir(dir)).toEqual([]);

    await store.delete('providerApiKey');
    expect(await store.get('providerApiKey')).toBeUndefined();
  });

  it('does not persist on Linux basic_text or unknown backends', async () => {
    for (const backend of ['basic_text', 'unknown']) {
      const dir = await tempDir();
      const store = createSafeStorageSecretStore({
        dir,
        platform: 'linux',
        safeStorage: fakeSafeStorage(true, backend),
      });

      expect(store.isPersisted(), backend).toBe(false);
      await store.set('opencodeApiKey', 'plain-text-only');
      expect(await store.get('opencodeApiKey')).toBe('plain-text-only');
      expect(await readdir(dir), backend).toEqual([]);
    }
  });

  it('does not persist on Linux when the backend is not reported', async () => {
    const dir = await tempDir();
    const store = createSafeStorageSecretStore({
      dir,
      platform: 'linux',
      safeStorage: fakeSafeStorage(true, null),
    });

    await store.set('providerApiKey', 'memory-only');
    expect(store.isPersisted()).toBe(false);
    expect(await readdir(dir)).toEqual([]);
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
