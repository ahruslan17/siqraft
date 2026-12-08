/** Secret names the harness needs; nothing else is stored (INV-A1). */
export const SECRET_NAMES = ['opencodeApiKey', 'providerApiKey'] as const;

export type SecretName = (typeof SECRET_NAMES)[number];

/**
 * Storage for API keys. The server only sees this interface; the desktop
 * supplies an Electron `safeStorage` implementation and `siqraft serve` uses
 * the in-memory one. Implementations must never log values.
 */
export interface SecretStore {
  get(name: SecretName): Promise<string | undefined>;
  set(name: SecretName, value: string): Promise<void>;
  delete(name: SecretName): Promise<void>;
  /** Whether values survive the process; `false` means memory only. */
  isPersisted(): boolean;
}

/**
 * Process-local store used by `siqraft serve` and by tests. Initial values come
 * from the environment so a headless run can inject keys without a keyring.
 */
export class MemorySecretStore implements SecretStore {
  private readonly values = new Map<SecretName, string>();

  constructor(initial: Partial<Record<SecretName, string>> = {}) {
    for (const name of SECRET_NAMES) {
      const value = initial[name];
      if (value !== undefined && value !== '') {
        this.values.set(name, value);
      }
    }
  }

  get(name: SecretName): Promise<string | undefined> {
    return Promise.resolve(this.values.get(name));
  }

  set(name: SecretName, value: string): Promise<void> {
    this.values.set(name, value);
    return Promise.resolve();
  }

  delete(name: SecretName): Promise<void> {
    this.values.delete(name);
    return Promise.resolve();
  }

  isPersisted(): boolean {
    return false;
  }
}
