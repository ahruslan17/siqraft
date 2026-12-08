import type { MethodName, MethodParams, MethodResult } from './methods.js';
import type { SettingsMethodName } from './settings.js';

/**
 * Client-facing backend contract, derived from `METHODS` one method at a time.
 * `RemoteBackend` forwards a call over WebSocket JSON-RPC; `InProcessBackend`
 * calls `core` directly. Both return the schema-validated result.
 *
 * The settings screen is H04; until it lands the UI backends carry the document
 * and agent methods only, so `settings.*` stays out of this contract.
 */
export type Backend = {
  readonly [M in Exclude<MethodName, SettingsMethodName>]: (
    params: MethodParams<M>,
  ) => Promise<MethodResult<M>>;
};
