import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { opencodeBinaryPath, packagedCli, windowIconPath } from './packaging.js';

describe('packagedCli', () => {
  it('points AgentManager at the packaged wrapper on Linux', () => {
    expect(packagedCli('/opt/Siqraft/resources', 'linux')).toEqual({
      // Build the expected path with the host separator: the implementation uses
      // `join`, which yields `\` on Windows even for POSIX-style inputs.
      cliMain: join('/opt/Siqraft/resources', 'bin', 'siqraft'),
      nodeCommand: '/bin/sh',
      cliArgs: [],
    });
  });

  it('points AgentManager at the wrapper inside the macOS app bundle', () => {
    expect(packagedCli('/Applications/Siqraft.app/Contents/Resources', 'darwin')).toEqual({
      cliMain: join('/Applications/Siqraft.app/Contents/Resources', 'bin', 'siqraft'),
      nodeCommand: '/bin/sh',
      cliArgs: [],
    });
  });

  it('runs the Windows .cmd shim through the command shell named by ComSpec', () => {
    const resources = 'C:\\Users\\user\\AppData\\Local\\Programs\\Siqraft\\resources';

    expect(packagedCli(resources, 'win32', { ComSpec: 'D:\\Windows\\System32\\cmd.exe' })).toEqual({
      cliMain: join(resources, 'bin', 'siqraft.cmd'),
      nodeCommand: 'D:\\Windows\\System32\\cmd.exe',
      cliArgs: ['/c'],
    });
  });

  it('falls back to cmd.exe when ComSpec is unset or empty', () => {
    const resources = 'C:\\Siqraft\\resources';

    expect(packagedCli(resources, 'win32', {})?.nodeCommand).toBe('cmd.exe');
    expect(packagedCli(resources, 'win32', { ComSpec: '' })?.nodeCommand).toBe('cmd.exe');
  });
});

describe('opencodeBinaryPath', () => {
  it('points at the extraResource on packaged Linux', () => {
    expect(
      opencodeBinaryPath({
        resourcesPath: '/opt/Siqraft/resources',
        platform: 'linux',
        arch: 'x64',
        isPackaged: true,
      }),
    ).toBe(join('/opt/Siqraft/resources', 'opencode', 'opencode'));
  });

  it('keeps the .exe name for packaged Windows', () => {
    expect(
      opencodeBinaryPath({
        resourcesPath: 'C:\\Users\\user\\AppData\\Local\\Programs\\Siqraft\\resources',
        platform: 'win32',
        arch: 'x64',
        isPackaged: true,
      }),
    ).toBe(
      join(
        'C:\\Users\\user\\AppData\\Local\\Programs\\Siqraft\\resources',
        'opencode',
        'opencode.exe',
      ),
    );
  });

  it('uses the fetched staging directory in a checkout', () => {
    expect(
      opencodeBinaryPath({
        resourcesPath: '/unused',
        platform: 'linux',
        arch: 'x64',
        isPackaged: false,
        appRoot: '/repo/apps/desktop',
      }),
    ).toBe(join('/repo/apps/desktop', 'build', 'opencode', 'linux-x64', 'opencode'));
  });

  it('uses the darwin architecture in the staging directory', () => {
    expect(
      opencodeBinaryPath({
        resourcesPath: '/unused',
        platform: 'darwin',
        arch: 'arm64',
        isPackaged: false,
        appRoot: '/repo/apps/desktop',
      }),
    ).toBe(join('/repo/apps/desktop', 'build', 'opencode', 'darwin-arm64', 'opencode'));
  });

  it('points at the extraResource on packaged macOS', () => {
    expect(
      opencodeBinaryPath({
        resourcesPath: '/Applications/Siqraft.app/Contents/Resources',
        platform: 'darwin',
        arch: 'arm64',
        isPackaged: true,
      }),
    ).toBe(join('/Applications/Siqraft.app/Contents/Resources', 'opencode', 'opencode'));
  });

  it('defaults the dev app root to the directory above the compiled module', () => {
    const binary = opencodeBinaryPath({
      resourcesPath: '/unused',
      platform: 'win32',
      arch: 'x64',
      isPackaged: false,
    });

    expect(binary.endsWith(join('build', 'opencode', 'win32-x64', 'opencode.exe'))).toBe(true);
    expect(binary.includes(join('apps', 'desktop'))).toBe(true);
  });
});

describe('windowIconPath', () => {
  it('uses the extraResource copied next to the packaged app', () => {
    expect(
      windowIconPath({
        resourcesPath: '/opt/Siqraft/resources',
        isPackaged: true,
      }),
    ).toBe(join('/opt/Siqraft/resources', 'icon.png'));
  });

  it('uses the icon rendered by `npm run icons` in a checkout', () => {
    expect(
      windowIconPath({
        resourcesPath: '/unused',
        isPackaged: false,
        appRoot: '/repo/apps/desktop',
      }),
    ).toBe(join('/repo/apps/desktop', 'build', 'icons', '128x128.png'));
  });

  it('defaults the dev app root to the directory above the compiled module', () => {
    const icon = windowIconPath({
      resourcesPath: '/unused',
      isPackaged: false,
    });

    expect(icon.endsWith(join('build', 'icons', '128x128.png'))).toBe(true);
    expect(icon.includes(join('apps', 'desktop'))).toBe(true);
  });
});
