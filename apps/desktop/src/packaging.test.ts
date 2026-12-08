import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { packagedCli } from './packaging.js';

describe('packagedCli', () => {
  it('points AgentManager at the packaged wrapper on Linux', () => {
    expect(packagedCli('/opt/Siqraft/resources', 'linux')).toEqual({
      cliMain: '/opt/Siqraft/resources/bin/siqraft',
      nodeCommand: '/bin/sh',
      cliArgs: [],
    });
  });

  it('uses a POSIX shell on macOS AppImages and other POSIX systems', () => {
    expect(packagedCli('/tmp/.mount/resources', 'darwin')?.nodeCommand).toBe('/bin/sh');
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
