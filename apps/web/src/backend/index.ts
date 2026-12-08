import { InProcessBackend } from './in-process.js';
import { RemoteBackend, tokenFromHash } from './remote.js';
import type { UiBackend } from './types.js';

/**
 * A `#token=` fragment means the page was opened by the server, so the UI talks
 * to it over WebSocket. Without a token the build is the standalone Web mode.
 */
export function createBackend(): UiBackend {
  const token = tokenFromHash(window.location.hash);
  return token === null ? new InProcessBackend() : new RemoteBackend(token);
}
