import { join, win32 } from 'node:path';

/** Keys the manager passes to the child process; never written to config or logs. */
export interface AgentKeys {
  readonly opencodeApiKey?: string;
  readonly providerApiKey?: string;
}

export interface AgentEnvironmentOptions {
  /** Application data directory; the agent gets its own subtree under it. */
  readonly dataDir: string;
  readonly keys?: AgentKeys;
  readonly platform?: NodeJS.Platform;
  /** Test seam; defaults to `process.env` for a minimal Windows PATH. */
  readonly hostEnv?: NodeJS.ProcessEnv;
}

/** Directories the isolated OpenCode instance uses (docs/research/opencode-embed.md §2). */
export interface AgentDirectories {
  readonly home: string;
  readonly config: string;
  readonly data: string;
  readonly cache: string;
  readonly state: string;
  readonly tmp: string;
  readonly configDir: string;
  readonly configFile: string;
  readonly skills: string;
}

export function agentDirectories(dataDir: string): AgentDirectories {
  const agent = join(dataDir, 'agent');
  const config = join(agent, 'config');
  return {
    home: join(agent, 'home'),
    config,
    data: join(agent, 'data'),
    cache: join(agent, 'cache'),
    state: join(agent, 'state'),
    tmp: join(agent, 'tmp'),
    configDir: config,
    configFile: join(config, 'opencode.jsonc'),
    skills: join(config, 'skills'),
  };
}

function minimalPath(platform: NodeJS.Platform, hostEnv: NodeJS.ProcessEnv): string {
  if (platform === 'win32') {
    const systemRoot = hostEnv['SystemRoot'] ?? hostEnv['windir'] ?? 'C:\\Windows';
    return `${win32.join(systemRoot, 'System32')};${systemRoot}`;
  }
  return '/usr/bin:/bin';
}

/**
 * Builds the child environment from scratch. No `HOME`, `XDG_*` or OpenCode
 * variable of the user is inherited (INV-H2); keys travel only here (INV-A1).
 */
export function buildAgentEnvironment(options: AgentEnvironmentOptions): NodeJS.ProcessEnv {
  const platform = options.platform ?? process.platform;
  const dirs = agentDirectories(options.dataDir);
  const keys = options.keys ?? {};
  return {
    PATH: minimalPath(platform, options.hostEnv ?? process.env),
    HOME: dirs.home,
    // Windows tools resolve the home and temp directories from these variables,
    // not from HOME/XDG/TMPDIR. Without them OpenCode falls back to the real
    // user profile and writes outside <dataDir>/agent (INV-H2).
    ...(platform === 'win32'
      ? {
          USERPROFILE: dirs.home,
          APPDATA: dirs.config,
          LOCALAPPDATA: dirs.data,
          TEMP: dirs.tmp,
          TMP: dirs.tmp,
        }
      : {}),
    XDG_CONFIG_HOME: dirs.config,
    XDG_DATA_HOME: dirs.data,
    XDG_CACHE_HOME: dirs.cache,
    XDG_STATE_HOME: dirs.state,
    TMPDIR: dirs.tmp,
    OPENCODE_CONFIG_DIR: dirs.configDir,
    OPENCODE_CONFIG_PROJECT_DISABLE: '1',
    OPENCODE_DISABLE_AUTOUPDATE: '1',
    OPENCODE_DISABLE_MODELS_FETCH: '1',
    OPENCODE_DISABLE_CLAUDE_CODE: '1',
    OPENCODE_DISABLE_CLAUDE_CODE_SKILLS: '1',
    OPENCODE_DISABLE_FILEWATCHER: '1',
    ...(keys.opencodeApiKey === undefined ? {} : { OPENCODE_API_KEY: keys.opencodeApiKey }),
    ...(keys.providerApiKey === undefined ? {} : { SIQRAFT_PROVIDER_KEY: keys.providerApiKey }),
  };
}
