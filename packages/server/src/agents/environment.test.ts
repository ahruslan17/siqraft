import { describe, expect, it } from 'vitest';

import { buildAgentEnvironment } from './environment.js';

const dataDir = '/var/lib/siqraft';

describe('buildAgentEnvironment', () => {
  it('isolates HOME and every XDG directory under dataDir/agent', () => {
    const env = buildAgentEnvironment({
      dataDir,
      hostEnv: {
        HOME: '/home/user',
        XDG_CONFIG_HOME: '/home/user/.config',
        PATH: '/home/user/bin',
      },
    });

    expect(env['HOME']).toBe('/var/lib/siqraft/agent/home');
    expect(env['XDG_CONFIG_HOME']).toBe('/var/lib/siqraft/agent/config');
    expect(env['XDG_DATA_HOME']).toBe('/var/lib/siqraft/agent/data');
    expect(env['XDG_CACHE_HOME']).toBe('/var/lib/siqraft/agent/cache');
    expect(env['XDG_STATE_HOME']).toBe('/var/lib/siqraft/agent/state');
    expect(env['OPENCODE_CONFIG_DIR']).toBe('/var/lib/siqraft/agent/config');
    expect(env['PATH']).toBe('/usr/bin:/bin');
    expect(env['OPENCODE_DISABLE_AUTOUPDATE']).toBe('1');
    expect(env['OPENCODE_DISABLE_MODELS_FETCH']).toBe('1');
    expect(env['OPENCODE_CONFIG_PROJECT_DISABLE']).toBe('1');
    expect(env['OPENCODE_DISABLE_CLAUDE_CODE']).toBe('1');
  });

  it('passes only the two keys and no host environment', () => {
    const env = buildAgentEnvironment({
      dataDir,
      keys: { opencodeApiKey: 'oc_sk_test', providerApiKey: 'sk-test' },
      hostEnv: { HOME: '/home/user', SECRET_HOST_VALUE: 'nope' },
    });

    expect(env['OPENCODE_API_KEY']).toBe('oc_sk_test');
    expect(env['SIQRAFT_PROVIDER_KEY']).toBe('sk-test');
    expect(env['SECRET_HOST_VALUE']).toBeUndefined();
    expect(JSON.stringify(env)).not.toContain('/home/user');
  });

  it('uses a minimal Windows PATH', () => {
    const env = buildAgentEnvironment({
      dataDir: 'C:\\Siqraft',
      platform: 'win32',
      hostEnv: { SystemRoot: 'D:\\Windows' },
    });
    expect(env['PATH']).toBe('D:\\Windows\\System32;D:\\Windows');
  });
});
