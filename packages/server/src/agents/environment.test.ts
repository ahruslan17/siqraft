import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { buildAgentEnvironment } from './environment.js';

const dataDir = '/var/lib/siqraft';

describe('buildAgentEnvironment', () => {
  it('isolates HOME and every XDG directory under dataDir/agent', () => {
    // POSIX layout on purpose: pass the platform explicitly, and build the
    // expected paths with `join` so the assert holds on a Windows host too.
    const env = buildAgentEnvironment({
      dataDir,
      platform: 'linux',
      hostEnv: {
        HOME: '/home/user',
        XDG_CONFIG_HOME: '/home/user/.config',
        PATH: '/home/user/bin',
      },
    });

    expect(env['HOME']).toBe(join(dataDir, 'agent', 'home'));
    expect(env['XDG_CONFIG_HOME']).toBe(join(dataDir, 'agent', 'config'));
    expect(env['XDG_DATA_HOME']).toBe(join(dataDir, 'agent', 'data'));
    expect(env['XDG_CACHE_HOME']).toBe(join(dataDir, 'agent', 'cache'));
    expect(env['XDG_STATE_HOME']).toBe(join(dataDir, 'agent', 'state'));
    expect(env['OPENCODE_CONFIG_DIR']).toBe(join(dataDir, 'agent', 'config'));
    expect(env['PATH']).toBe('/usr/bin:/bin');
    expect(env['OPENCODE_DISABLE_AUTOUPDATE']).toBe('1');
    expect(env['OPENCODE_DISABLE_MODELS_FETCH']).toBe('1');
    expect(env['OPENCODE_CONFIG_PROJECT_DISABLE']).toBe('1');
    expect(env['OPENCODE_DISABLE_CLAUDE_CODE']).toBe('1');
  });

  it('passes only the two keys and no host environment', () => {
    const env = buildAgentEnvironment({
      dataDir,
      platform: 'linux',
      keys: { opencodeApiKey: 'oc_sk_test', providerApiKey: 'sk-test' },
      hostEnv: { HOME: '/home/user', SECRET_HOST_VALUE: 'nope' },
    });

    expect(env['OPENCODE_API_KEY']).toBe('oc_sk_test');
    expect(env['SIQRAFT_PROVIDER_KEY']).toBe('sk-test');
    expect(env['SECRET_HOST_VALUE']).toBeUndefined();
    expect(JSON.stringify(env)).not.toContain('/home/user');
  });

  it('uses a minimal Windows PATH and Windows home/temp variables', () => {
    const env = buildAgentEnvironment({
      dataDir: 'C:\\Siqraft',
      platform: 'win32',
      hostEnv: { SystemRoot: 'D:\\Windows' },
    });
    expect(env['PATH']).toBe('D:\\Windows\\System32;D:\\Windows');
    // Windows apps read USERPROFILE/TEMP/TMP instead of HOME/TMPDIR.
    expect(env['USERPROFILE']).toBe(join('C:\\Siqraft', 'agent', 'home'));
    expect(env['APPDATA']).toBe(join('C:\\Siqraft', 'agent', 'config'));
    expect(env['LOCALAPPDATA']).toBe(join('C:\\Siqraft', 'agent', 'data'));
    expect(env['TEMP']).toBe(join('C:\\Siqraft', 'agent', 'tmp'));
    expect(env['TMP']).toBe(join('C:\\Siqraft', 'agent', 'tmp'));
  });
});
