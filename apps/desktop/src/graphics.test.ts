import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import {
  DISABLE_HW_ACCEL_FLAG,
  ENABLE_HW_ACCEL_FLAG,
  WAYLAND_ENV,
  isGpuStartupFailure,
  readGraphicsState,
  relaunchExecPath,
  resolveHardwareAcceleration,
  shouldRestartOnX11Platform,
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
      version: '',
    });
  });

  it('falls back to hardware rendering when the file is not valid JSON', () => {
    const path = join(tempDir(), 'graphics.json');
    writeFileSync(path, 'not json');
    expect(readGraphicsState(path)).toEqual({
      hardwareAccelerationDisabled: false,
      version: '',
    });
  });

  it('round-trips the persisted fallback and creates the directory', () => {
    const path = join(tempDir(), 'nested', 'graphics.json');
    writeGraphicsState(path, { hardwareAccelerationDisabled: true, version: '0.2.0' });
    expect(readGraphicsState(path)).toEqual({
      hardwareAccelerationDisabled: true,
      version: '0.2.0',
    });
  });

  it('ignores a non-string version left by an older build', () => {
    const path = join(tempDir(), 'graphics.json');
    writeFileSync(path, '{"hardwareAccelerationDisabled":true,"version":2}');
    expect(readGraphicsState(path)).toEqual({
      hardwareAccelerationDisabled: true,
      version: '',
    });
  });
});

describe('resolveHardwareAcceleration', () => {
  const hardware = { hardwareAccelerationDisabled: false, version: '0.2.0' };
  const software = { hardwareAccelerationDisabled: true, version: '0.2.0' };

  it('uses the stored decision when no flag is given', () => {
    expect(
      resolveHardwareAcceleration({ argv: ['electron'], state: software, version: '0.2.0' }),
    ).toEqual({ mode: 'software', persist: null });
    expect(
      resolveHardwareAcceleration({ argv: ['electron'], state: hardware, version: '0.2.0' }),
    ).toEqual({ mode: 'hardware', persist: null });
  });

  it('drops a fallback recorded by another app version', () => {
    expect(
      resolveHardwareAcceleration({
        argv: ['electron'],
        state: { hardwareAccelerationDisabled: true, version: '0.1.0' },
        version: '0.2.0',
      }),
    ).toEqual({ mode: 'hardware', persist: hardware });
  });

  it('drops a fallback with no recorded version', () => {
    expect(
      resolveHardwareAcceleration({
        argv: ['electron'],
        state: { hardwareAccelerationDisabled: true, version: '' },
        version: '0.2.0',
      }),
    ).toEqual({ mode: 'hardware', persist: hardware });
  });

  it('lets --disable-hardware-acceleration force and persist software rendering', () => {
    expect(
      resolveHardwareAcceleration({
        argv: ['electron', DISABLE_HW_ACCEL_FLAG],
        state: hardware,
        version: '0.2.0',
      }),
    ).toEqual({ mode: 'software', persist: software });
  });

  it('lets --enable-hardware-acceleration clear the stored fallback', () => {
    expect(
      resolveHardwareAcceleration({
        argv: ['electron', ENABLE_HW_ACCEL_FLAG],
        state: software,
        version: '0.2.0',
      }),
    ).toEqual({ mode: 'hardware', persist: hardware });
  });

  it('prefers the enabling flag when both are present', () => {
    expect(
      resolveHardwareAcceleration({
        argv: ['electron', DISABLE_HW_ACCEL_FLAG, ENABLE_HW_ACCEL_FLAG],
        state: software,
        version: '0.2.0',
      }),
    ).toEqual({ mode: 'hardware', persist: hardware });
  });
});

describe('shouldRestartOnX11Platform', () => {
  const waylandSession = { DISPLAY: ':0', WAYLAND_DISPLAY: 'wayland-0' };

  it('restarts a Linux Wayland start on X11 by default', () => {
    expect(
      shouldRestartOnX11Platform({
        platform: 'linux',
        ozonePlatform: 'wayland',
        argv: ['/AppImage'],
        env: waylandSession,
      }),
    ).toBe(true);
  });

  it('keeps Wayland when SIQRAFT_WAYLAND=1 is set', () => {
    expect(
      shouldRestartOnX11Platform({
        platform: 'linux',
        ozonePlatform: 'wayland',
        argv: ['/AppImage'],
        env: { ...waylandSession, [WAYLAND_ENV]: '1' },
      }),
    ).toBe(false);
  });

  it('keeps an explicit --ozone-platform or --ozone-platform-hint choice', () => {
    for (const arg of [
      '--ozone-platform=wayland',
      '--ozone-platform-hint=auto',
      '--ozone-platform',
    ]) {
      expect(
        shouldRestartOnX11Platform({
          platform: 'linux',
          ozonePlatform: 'wayland',
          argv: ['/AppImage', arg],
          env: waylandSession,
        }),
      ).toBe(false);
    }
  });

  it('keeps an already selected X11 platform without restarting again', () => {
    expect(
      shouldRestartOnX11Platform({
        platform: 'linux',
        ozonePlatform: 'x11',
        argv: ['/AppImage', '--ozone-platform=x11'],
        env: waylandSession,
      }),
    ).toBe(false);
  });

  it('does nothing without an X server to fall back to', () => {
    expect(
      shouldRestartOnX11Platform({
        platform: 'linux',
        ozonePlatform: 'wayland',
        argv: ['/AppImage'],
        env: { WAYLAND_DISPLAY: 'wayland-0' },
      }),
    ).toBe(false);
  });

  it('is Linux-only', () => {
    expect(
      shouldRestartOnX11Platform({
        platform: 'darwin',
        ozonePlatform: 'wayland',
        argv: ['/App'],
        env: waylandSession,
      }),
    ).toBe(false);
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
