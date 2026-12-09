import { z } from 'zod';

/** Subscription groups the OpenCode key can unlock (docs/harness.md). */
export const OpenCodeGroupSchema = z.enum(['console', 'go']);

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
  | 'settings.setWebsearch'
  | 'settings.setAutosave'
  | 'settings.refreshModels';

/**
 * Settings as the UI sees them. Keys never travel through this shape: only
 * `hasKey` and `persisted` describe the secret store state (INV-A1).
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
    hasKey: z.boolean(),
    persisted: z.boolean(),
  }),
  websearch: z.strictObject({ enabled: z.boolean() }),
  /**
   * X21: editor behaviour. Autosave is on by default, so a crash of the editor
   * does not lose progress; the setting lives in the server settings file.
   */
  editor: z.strictObject({ autosave: z.boolean() }),
});

export type SettingsView = z.output<typeof SettingsViewSchema>;
