import { describe, expect, it } from 'vitest';

import { MemorySecretStore } from './secret-store.js';

describe('MemorySecretStore', () => {
  it('keeps keys for the process and never claims persistence', async () => {
    const store = new MemorySecretStore();
    await store.set('opencodeApiKey', 'oc_sk_test');
    expect(await store.get('opencodeApiKey')).toBe('oc_sk_test');
    expect(store.isPersisted()).toBe(false);

    await store.delete('opencodeApiKey');
    expect(await store.get('opencodeApiKey')).toBeUndefined();
  });

  it('keeps separate slots per secret name', async () => {
    const store = new MemorySecretStore();
    await store.set('opencodeApiKey', 'a');
    await store.set('providerApiKey', 'b');
    expect(await store.get('opencodeApiKey')).toBe('a');
    expect(await store.get('providerApiKey')).toBe('b');
  });

  it('seeds initial values and ignores empty environment values', async () => {
    const store = new MemorySecretStore({ opencodeApiKey: 'from-env', providerApiKey: '' });
    expect(await store.get('opencodeApiKey')).toBe('from-env');
    expect(await store.get('providerApiKey')).toBeUndefined();
  });
});
