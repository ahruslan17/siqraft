import { describe, expect, it } from 'vitest';

import { packagedCli } from './packaging.js';

describe('packagedCli', () => {
  it('points AgentManager at the packaged wrapper on Linux', () => {
    expect(packagedCli('/opt/Siqraft/resources', 'linux')).toEqual({
      cliMain: '/opt/Siqraft/resources/bin/siqraft',
      nodeCommand: '/bin/sh',
    });
  });

  it('uses a POSIX shell on macOS AppImages and other POSIX systems', () => {
    expect(packagedCli('/tmp/.mount/resources', 'darwin')?.nodeCommand).toBe('/bin/sh');
  });

  it('has no packaged wrapper for Windows yet (P07)', () => {
    expect(packagedCli('C:\\Siqraft\\resources', 'win32')).toBeUndefined();
  });
});
