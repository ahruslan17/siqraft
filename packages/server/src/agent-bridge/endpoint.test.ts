import { dirname, join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { bridgeEndpoint } from './endpoint.js';

const UID = 501;
/** Longer than the real macOS application-support path, to force the fallback. */
const LONG_DATA_DIR = `/Users/${'n'.repeat(40)}/Library/Application Support/siqraft`;

describe('bridgeEndpoint', () => {
  it('creates a random named pipe on Windows and ignores the data directory', () => {
    const first = bridgeEndpoint('C:\\Users\\me\\AppData\\Local\\Siqraft', { platform: 'win32' });
    const second = bridgeEndpoint('C:\\Users\\me\\AppData\\Local\\Siqraft', { platform: 'win32' });

    expect(first.namedPipe).toBe(true);
    expect(first.path).toMatch(/^\\\\\.\\pipe\\siqraft-[0-9a-f]{16}$/u);
    expect(second.path).not.toBe(first.path);
    expect(first.dir).toBeUndefined();
  });

  it.each(['linux', 'darwin'] as const)('creates a Unix socket under run on %s', (platform) => {
    const dataDir = '/home/me/.local/share/siqraft';
    const endpoint = bridgeEndpoint(dataDir, { platform, uid: UID });

    expect(endpoint.namedPipe).toBe(false);
    expect(endpoint.path).toMatch(/[\\/]run[\\/]mcp-[0-9a-f]{16}\.sock$/u);
    // `join` keeps the host separator, so the prefix check holds on Windows too.
    expect(endpoint.path.startsWith(join(dataDir, 'run'))).toBe(true);
    expect(endpoint.dir).toBe(join(dataDir, 'run'));
    expect(endpoint.sharedDir).toBeUndefined();
  });

  it('moves a long socket into a short fallback directory', () => {
    const temporary = '/var/folders/ab/T';
    const endpoint = bridgeEndpoint(LONG_DATA_DIR, {
      platform: 'darwin',
      tmpdir: temporary,
      uid: UID,
    });

    expect(endpoint.namedPipe).toBe(false);
    expect(endpoint.sharedDir).toBe(true);
    expect(endpoint.dir).toBe(join(temporary, `siqraft-${UID}`));
    expect(dirname(endpoint.path)).toBe(endpoint.dir);
    expect(Buffer.byteLength(endpoint.path)).toBeLessThanOrEqual(103);
  });

  it('falls back to /tmp when the OS temp directory is also too long', () => {
    const endpoint = bridgeEndpoint(LONG_DATA_DIR, {
      platform: 'darwin',
      tmpdir: `/${'a'.repeat(60)}`,
      uid: UID,
      limit: 60,
    });

    expect(endpoint.sharedDir).toBe(true);
    expect(endpoint.dir).toBe(`/tmp/siqraft-${UID}`);
    expect(Buffer.byteLength(endpoint.path)).toBeLessThanOrEqual(60);
  });

  it('reports a clear error when no fallback fits', () => {
    expect(() =>
      bridgeEndpoint(LONG_DATA_DIR, {
        platform: 'darwin',
        tmpdir: `/${'a'.repeat(60)}`,
        uid: UID,
        limit: 20,
      }),
    ).toThrow(/sun_path limit/u);
  });

  it('uses a different suffix for every call', () => {
    const paths = new Set(
      Array.from({ length: 10 }, () => bridgeEndpoint('/data', { platform: 'linux' }).path),
    );
    expect(paths.size).toBe(10);
  });
});
