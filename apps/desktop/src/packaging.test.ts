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

  it('runs the Windows .cmd shim through cmd.exe /c', () => {
    const resources = 'C:\\Users\\user\\AppData\\Local\\Programs\\Siqraft\\resources';

    expect(packagedCli(resources, 'win32')).toEqual({
      cliMain: join(resources, 'bin', 'siqraft.cmd'),
      nodeCommand: 'cmd.exe',
      cliArgs: ['/c'],
    });
  });
});
