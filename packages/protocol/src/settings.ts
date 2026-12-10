import { z } from 'zod';

/** Subscription groups the OpenCode key can unlock (docs/harness.md). */
export const OpenCodeGroupSchema = z.enum(['console', 'go']);

/**
 * X22: where the secret store keeps API keys. `keyring` is the real OS
 * keyring, `file` is the owner-only fallback file, `memory` cannot persist.
 */
export const SecretStorageSchema = z.enum(['keyring', 'file', 'memory']);

export type SecretStorage = z.output<typeof SecretStorageSchema>;

/** Models discovered for one available OpenCode group. */
export const OpenCodeGroupModelsSchema = z.strictObject({
  id: OpenCodeGroupSchema,
  modelCount: z.number().int().nonnegative(),
});

/** Result of checking an OpenCode key against the inference catalogues. */
export const OpenCodeModelsSchema = z.strictObject({
  groups: z.array(OpenCodeGroupModelsSchema),
});

export type OpenCodeModels = z.output<typeof OpenCodeModelsSchema>;

/** Methods of the settings screen; H04 adds them to the UI backend. */
export type SettingsMethodName =
  | 'settings.get'
  | 'settings.setOpenCode'
  | 'settings.setCustom'
  | 'settings.setDefaultModel'
  | 'settings.setModelImageSupport'
  | 'settings.setWebsearch'
  | 'settings.setAutosave'
  | 'settings.setCredit'
  | 'settings.refreshModels';

/**
 * Settings as the UI sees them. Keys never travel through this shape: only
 * `hasKey`, `persisted` and `storage` describe the secret store state (INV-A1).
 */
export const SettingsViewSchema = z.strictObject({
  opencode: z.strictObject({
    enabled: z.boolean(),
    hasKey: z.boolean(),
    persisted: z.boolean(),
  }),
  custom: z.strictObject({
    baseURL: z.string().optional(),
    models: z.array(z.string()),
    selectedModel: z.string().optional(),
    /**
     * X25: models the owner marked as accepting images. The agent config
     * announces `input: ["text","image"]` only for them; empty by default.
     */
    imageModels: z.array(z.string()),
    hasKey: z.boolean(),
    persisted: z.boolean(),
  }),
  /** X22: where API keys live, so the screen can say it under the key field. */
  storage: SecretStorageSchema,
  /**
   * X22: the model picked in the chat header; the next `session/new` starts
   * with it when the agent still offers that model.
   */
  agent: z.strictObject({ selectedModel: z.string().optional() }),
  websearch: z.strictObject({ enabled: z.boolean() }),
  /**
   * X21: editor behaviour. Autosave is on by default, so a crash of the editor
   * does not lose progress; the setting lives in the server settings file.
   * `R-CREDIT-4` adds the global credit switch: new packages get the Siqraft
   * block and an opened package without it receives one on the first edit.
   */
  editor: z.strictObject({ autosave: z.boolean(), credit: z.boolean() }),
});

export type SettingsView = z.output<typeof SettingsViewSchema>;
