import { describe, expect, it } from 'vitest';

import { bridgeEndpoint } from './endpoint.js';

describe('bridgeEndpoint', () => {
  it('creates a random named pipe on Windows and ignores the data directory', () => {
    const first = bridgeEndpoint('C:\\Users\\me\\AppData\\Local\\Siqraft', 'win32');
    const second = bridgeEndpoint('C:\\Users\\me\\AppData\\Local\\Siqraft', 'win32');

    expect(first.namedPipe).toBe(true);
    expect(first.path).toMatch(/^\\\\\.\\pipe\\siqraft-[0-9a-f]{16}$/u);
    expect(second.path).not.toBe(first.path);
  });

  it.each(['linux', 'darwin'] as const)('creates a Unix socket under run on %s', (platform) => {
    const endpoint = bridgeEndpoint('/home/me/.local/share/siqraft', platform);

    expect(endpoint.namedPipe).toBe(false);
    expect(endpoint.path).toMatch(/[\\/]run[\\/]mcp-[0-9a-f]{16}\.sock$/u);
    expect(endpoint.path.startsWith('/home/me/.local/share/siqraft')).toBe(true);
  });

  it('uses a different suffix for every call', () => {
    const paths = new Set(Array.from({ length: 10 }, () => bridgeEndpoint('/data', 'linux').path));
    expect(paths.size).toBe(10);
  });
});
