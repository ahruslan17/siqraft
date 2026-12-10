import type { MethodParams, MethodResult, SettingsMethodName } from '@siqraft/protocol';

import type { SettingsService } from './service.js';

export type { SettingsMethodName };

/** One handler per `settings.*` method, ready for the JSON-RPC server (H02). */
export type SettingsMethodHandlers = {
  readonly [M in SettingsMethodName]: (params: MethodParams<M>) => Promise<MethodResult<M>>;
};

export function settingsMethods(service: SettingsService): SettingsMethodHandlers {
  return {
    'settings.get': () => service.get(),
    'settings.setOpenCode': (params) => service.setOpenCode(params.apiKey),
    'settings.setCustom': (params) => service.setCustom(params),
    'settings.setDefaultModel': (params) => service.setDefaultModel(params),
    'settings.setModelImageSupport': (params) => service.setModelImageSupport(params),
    'settings.setWebsearch': (params) => service.setWebsearch(params),
    'settings.setAutosave': (params) => service.setAutosave(params),
    'settings.setCredit': (params) => service.setCredit(params),
    'settings.refreshModels': () => service.refreshModels(),
  };
}
