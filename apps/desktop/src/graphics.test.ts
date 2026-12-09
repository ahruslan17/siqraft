import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import {
  DISABLE_HW_ACCEL_FLAG,
  ENABLE_HW_ACCEL_FLAG,
  isGpuStartupFailure,
  readGraphicsState,
  relaunchExecPath,
  resolveHardwareAcceleration,
  writeGraphicsState,
} from './graphics.js';

const DIRECTORIES: string[] = [];

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'siqraft-graphics-'));
  DIRECTORIES.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of DIRECTORIES.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

const GPU_CRASH = { type: 'GPU', reason: 'crashed' } as const;

describe('isGpuStartupFailure', () => {
  it('matches a GPU process failure before the first window', () => {
    expect(
      isGpuStartupFailure({
        details: GPU_CRASH,
        windowShown: false,
        hardwareAccelerationDisabled: false,
      }),
    ).toBe(true);
  });

  it('matches every failed GPU reason', () => {
    for (const reason of [
      'crashed',
      'abnormal-exit',
      'killed',
      'oom',
      'launch-failed',
      'integrity-failure',
    ]) {
      expect(
        isGpuStartupFailure({
          details: { type: 'GPU', reason },
          windowShown: false,
          hardwareAccelerationDisabled: false,
        }),
      ).toBe(true);
    }
  });

  it('ignores a GPU process that exited cleanly', () => {
    expect(
      isGpuStartupFailure({
        details: { type: 'GPU', reason: 'clean-exit' },
        windowShown: false,
        hardwareAccelerationDisabled: false,
      }),
    ).toBe(false);
  });

  it('does not relaunch once the window was shown', () => {
    expect(
      isGpuStartupFailure({
        details: GPU_CRASH,
        windowShown: true,
        hardwareAccelerationDisabled: false,
      }),
    ).toBe(false);
  });

  it('does not relaunch when hardware acceleration is already off', () => {
    expect(
      isGpuStartupFailure({
        details: GPU_CRASH,
        windowShown: false,
        hardwareAccelerationDisabled: true,
      }),
    ).toBe(false);
  });

  it('ignores failures of other process types', () => {
    expect(
      isGpuStartupFailure({
        details: { type: 'Utility', reason: 'crashed' },
        windowShown: false,
        hardwareAccelerationDisabled: false,
      }),
    ).toBe(false);
  });
});

describe('graphics state file', () => {
  it('falls back to hardware rendering when the file is missing', () => {
    expect(readGraphicsState(join(tempDir(), 'graphics.json'))).toEqual({
      hardwareAccelerationDisabled: false,
    });
  });

  it('falls back to hardware rendering when the file is not valid JSON', () => {
    const path = join(tempDir(), 'graphics.json');
    writeFileSync(path, 'not json');
    expect(readGraphicsState(path)).toEqual({ hardwareAccelerationDisabled: false });
  });

  it('round-trips the persisted fallback and creates the directory', () => {
    const path = join(tempDir(), 'nested', 'graphics.json');
    writeGraphicsState(path, { hardwareAccelerationDisabled: true });
    expect(readGraphicsState(path)).toEqual({ hardwareAccelerationDisabled: true });
  });

  it('reads an explicit `false` as hardware rendering', () => {
    const path = join(tempDir(), 'graphics.json');
    writeFileSync(path, '{"hardwareAccelerationDisabled":false}');
    expect(readGraphicsState(path)).toEqual({ hardwareAccelerationDisabled: false });
  });
});

describe('resolveHardwareAcceleration', () => {
  const hardware = { hardwareAccelerationDisabled: false };
  const software = { hardwareAccelerationDisabled: true };

  it('uses the stored decision when no flag is given', () => {
    expect(resolveHardwareAcceleration({ argv: ['electron'], state: software })).toEqual({
      mode: 'software',
      persist: null,
    });
    expect(resolveHardwareAcceleration({ argv: ['electron'], state: hardware })).toEqual({
      mode: 'hardware',
      persist: null,
    });
  });

  it('lets --disable-hardware-acceleration force and persist software rendering', () => {
    expect(
      resolveHardwareAcceleration({ argv: ['electron', DISABLE_HW_ACCEL_FLAG], state: hardware }),
    ).toEqual({ mode: 'software', persist: software });
  });

  it('lets --enable-hardware-acceleration clear the stored fallback', () => {
    expect(
      resolveHardwareAcceleration({ argv: ['electron', ENABLE_HW_ACCEL_FLAG], state: software }),
    ).toEqual({ mode: 'hardware', persist: hardware });
  });

  it('prefers the enabling flag when both are present', () => {
    expect(
      resolveHardwareAcceleration({
        argv: ['electron', DISABLE_HW_ACCEL_FLAG, ENABLE_HW_ACCEL_FLAG],
        state: software,
      }),
    ).toEqual({ mode: 'hardware', persist: hardware });
  });
});

describe('relaunchExecPath', () => {
  it('restarts through the AppImage file so a fresh mount is created', () => {
    expect(
      relaunchExecPath({ APPIMAGE: '/home/me/Siqraft-0.2.0.AppImage' }, '/tmp/.mount_x/app'),
    ).toBe('/home/me/Siqraft-0.2.0.AppImage');
  });

  it('restarts the current binary outside an AppImage', () => {
    expect(relaunchExecPath({}, '/repo/node_modules/electron/dist/electron')).toBe(
      '/repo/node_modules/electron/dist/electron',
    );
    expect(relaunchExecPath({ APPIMAGE: '' }, '/repo/app')).toBe('/repo/app');
  });
});
