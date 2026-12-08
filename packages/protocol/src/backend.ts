import type { MethodName, MethodParams, MethodResult } from './methods.js';

/**
 * Client-facing backend contract, derived from `METHODS` one method at a time.
 * `RemoteBackend` forwards a call over WebSocket JSON-RPC; `InProcessBackend`
 * calls `core` directly. Both return the schema-validated result.
 */
export type Backend = {
  readonly [M in MethodName]: (params: MethodParams<M>) => Promise<MethodResult<M>>;
};
