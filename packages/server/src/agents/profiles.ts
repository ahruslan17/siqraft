import type { ChildProcess, SpawnOptions } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import spawn from 'cross-spawn';

import type { AgentProfile } from './types.js';

/** Default `detect` timeout from A04; tests may shorten it. */
export const DEFAULT_DETECT_TIMEOUT_MS = 3_000;

/** Command and arguments used to look for a profile in `PATH`. */
export interface AgentDetectSpec {
  readonly command: string;
  readonly args?: string[];
}

/** Install hint shown when detection does not find the agent (data, not i18n). */
export interface AgentInstallText {
  readonly ru: string;
  readonly en: string;
}

/** One built-in profile; commands and sources come from docs/research/agents.md. */
export interface BuiltinAgentProfile extends AgentProfile {
  readonly detect: AgentDetectSpec;
  readonly install: AgentInstallText;
}

/** Detection outcome; `error` explains misses and failed version probes. */
export interface AgentDetectResult {
  readonly installed: boolean;
  readonly version?: string;
  readonly error?: string;
}

/** Built-in plus custom profile with the current detection result. */
export interface AgentProfileView extends BuiltinAgentProfile {
  readonly installed: boolean;
  readonly version?: string;
  readonly error?: string;
}

export interface DetectAgentOptions {
  readonly timeoutMs?: number;
  /** Test seam; defaults to `process.env` so detection searches the real PATH. */
  readonly env?: NodeJS.ProcessEnv;
  /** Test seam; defaults to `cross-spawn`. */
  readonly spawn?: (
    command: string,
    args: readonly string[],
    options: SpawnOptions,
  ) => ChildProcess;
}

export interface SaveCustomProfileInput {
  readonly name: string;
  readonly command: string;
  readonly args?: readonly string[];
}

const CUSTOM_AGENTS_FILE = 'agents.json';

/**
 * Built-in profiles (D-9). Versions, adapters and auth flows change at the
 * vendor; keep this list data and verify it against docs/research/agents.md.
 */
export const BUILTIN_AGENT_PROFILES: readonly BuiltinAgentProfile[] = [
  {
    id: 'claude-code',
    title: 'Claude Code',
    command: 'claude-agent-acp',
    args: [],
    detect: { command: 'claude-agent-acp', args: ['--version'] },
    install: {
      ru: 'npm install -g @agentclientprotocol/claude-agent-acp. Нужен Claude Code ≥ 2.1.328 и вход в него. Источник: https://github.com/agentclientprotocol/claude-agent-acp',
      en: 'npm install -g @agentclientprotocol/claude-agent-acp. Requires Claude Code >= 2.1.328 and a signed-in Claude Code. Source: https://github.com/agentclientprotocol/claude-agent-acp',
    },
  },
  {
    id: 'codex',
    title: 'Codex CLI',
    command: 'codex-acp',
    args: [],
    detect: { command: 'codex-acp', args: ['--version'] },
    install: {
      ru: 'npm install -g @agentclientprotocol/codex-acp. Вход — ChatGPT или ключ OPENAI_API_KEY. Источник: https://github.com/agentclientprotocol/codex-acp',
      en: 'npm install -g @agentclientprotocol/codex-acp. Sign in with ChatGPT or set OPENAI_API_KEY. Source: https://github.com/agentclientprotocol/codex-acp',
    },
  },
  {
    id: 'gemini-cli',
    title: 'Gemini CLI',
    command: 'gemini',
    args: ['--acp'],
    detect: { command: 'gemini', args: ['--version'] },
    install: {
      ru: 'npm install -g @google/gemini-cli. Запуск: gemini --acp. Источник: https://geminicli.com/docs/cli/acp-mode/',
      en: 'npm install -g @google/gemini-cli. Run: gemini --acp. Source: https://geminicli.com/docs/cli/acp-mode/',
    },
  },
  {
    id: 'opencode',
    title: 'OpenCode',
    command: 'opencode',
    args: ['acp'],
    detect: { command: 'opencode', args: ['--version'] },
    install: {
      ru: 'npm install -g opencode-ai, затем opencode auth login. Источник: https://opencode.ai/docs/cli/acp/',
      en: 'npm install -g opencode-ai, then opencode auth login. Source: https://opencode.ai/docs/cli/acp/',
    },
  },
  {
    id: 'qwen-code',
    title: 'Qwen Code',
    command: 'qwen',
    args: ['--acp'],
    detect: { command: 'qwen', args: ['--version'] },
    install: {
      ru: 'npm install -g @qwen-code/qwen-code. Запуск: qwen --acp. Источник: https://qwenlm.github.io/qwen-code-docs/en/users/integration-zed/',
      en: 'npm install -g @qwen-code/qwen-code. Run: qwen --acp. Source: https://qwenlm.github.io/qwen-code-docs/en/users/integration-zed/',
    },
  },
];

const CUSTOM_DETECT: AgentDetectSpec = { command: '', args: ['--version'] };

const CUSTOM_INSTALL: AgentInstallText = {
  ru: 'Свой агент: укажите команду, которая запускает ACP-агент по stdio. Секреты в профиль не сохраняются.',
  en: 'Custom agent: provide a command that starts an ACP agent over stdio. Secrets are never stored in the profile.',
};

function firstLine(output: string): string | undefined {
  return output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line !== '');
}

/**
 * Runs the profile's `detect` command without a shell and reports whether it
 * exists and which version it prints. A command that does not answer within
 * the timeout counts as not installed.
 */
export function detectAgent(
  spec: AgentDetectSpec,
  options: DetectAgentOptions = {},
): Promise<AgentDetectResult> {
  const spawnImpl = options.spawn ?? spawn;
  const timeoutMs = options.timeoutMs ?? DEFAULT_DETECT_TIMEOUT_MS;

  return new Promise((resolveDetect) => {
    let settled = false;
    let output = '';
    let timer: NodeJS.Timeout | null = null;

    const finish = (result: AgentDetectResult): void => {
      if (settled) {
        return;
      }
      settled = true;
      if (timer !== null) {
        clearTimeout(timer);
      }
      resolveDetect(result);
    };

    let child: ChildProcess;
    try {
      child = spawnImpl(spec.command, spec.args ?? ['--version'], {
        shell: false,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        ...(options.env === undefined ? {} : { env: options.env }),
      });
    } catch (error) {
      finish({ installed: false, error: errorMessage(error) });
      return;
    }

    child.stdout?.on('data', (chunk: Buffer) => {
      output += chunk.toString('utf8');
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      output += chunk.toString('utf8');
    });
    child.on('error', (error: NodeJS.ErrnoException) => {
      finish({
        installed: false,
        error: error.code === 'ENOENT' ? 'notFound' : error.message,
      });
    });
    child.on('close', (code) => {
      if (code === 0) {
        const version = firstLine(output);
        finish(version === undefined ? { installed: true } : { installed: true, version });
      } else {
        finish({
          installed: true,
          error: code === null ? 'terminated' : `exited with code ${code}`,
        });
      }
    });

    timer = setTimeout(() => {
      child.kill();
      finish({ installed: false, error: 'timeout' });
    }, timeoutMs);
  });
}

interface StoredCustomProfile {
  readonly name: string;
  readonly command: string;
  readonly args: string[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function errorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) {
    return undefined;
  }
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' ? code : undefined;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function parseStoredProfile(value: unknown): StoredCustomProfile | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const name = value['name'];
  const command = value['command'];
  const rawArgs = value['args'];
  if (typeof name !== 'string' || name.trim() === '') {
    return undefined;
  }
  if (typeof command !== 'string' || command.trim() === '') {
    return undefined;
  }
  if (
    rawArgs !== undefined &&
    (!Array.isArray(rawArgs) || !rawArgs.every((arg) => typeof arg === 'string'))
  ) {
    return undefined;
  }
  return { name: name.trim(), command: command.trim(), args: [...(rawArgs ?? [])] };
}

function customProfile(stored: StoredCustomProfile): AgentProfile {
  return {
    id: `custom:${stored.name}`,
    title: stored.name,
    command: stored.command,
    args: stored.args,
  };
}

/**
 * Custom agents live in `<dataDir>/agents.json` as `{name, command, args}`.
 * Environment variables are intentionally not stored (INV-A1).
 */
export class CustomProfileStore {
  private readonly file: string;

  constructor(dataDir: string) {
    this.file = join(dataDir, CUSTOM_AGENTS_FILE);
  }

  async load(): Promise<AgentProfile[]> {
    const stored = await this.readStored();
    return stored.map(customProfile);
  }

  async save(input: SaveCustomProfileInput): Promise<AgentProfile> {
    const name = input.name.trim();
    const command = input.command.trim();
    if (name === '' || command === '') {
      throw new Error('A custom agent profile requires a name and a command');
    }

    const stored: StoredCustomProfile = { name, command, args: [...(input.args ?? [])] };
    const existing = (await this.readStored()).filter((profile) => profile.name !== name);
    await this.writeStored([...existing, stored]);
    return customProfile(stored);
  }

  private async readStored(): Promise<StoredCustomProfile[]> {
    let text: string;
    try {
      text = await readFile(this.file, 'utf8');
    } catch (error) {
      if (errorCode(error) === 'ENOENT') {
        return [];
      }
      throw error;
    }

    const parsed: unknown = JSON.parse(text);
    if (!Array.isArray(parsed)) {
      throw new Error(`Invalid custom agent file: ${this.file}`);
    }
    return parsed
      .map(parseStoredProfile)
      .filter((profile): profile is StoredCustomProfile => profile !== undefined);
  }

  private async writeStored(profiles: readonly StoredCustomProfile[]): Promise<void> {
    await mkdir(dirname(this.file), { recursive: true });
    await writeFile(this.file, `${JSON.stringify(profiles, null, 2)}\n`, 'utf8');
  }
}

export interface AgentProfilesOptions {
  readonly dataDir: string;
  readonly builtins?: readonly BuiltinAgentProfile[];
}

/**
 * Built-in and custom agent profiles plus detection. `all()` feeds the
 * AgentManager registry; `describe()` feeds `agent.profiles`.
 */
export class AgentProfiles {
  private readonly builtins: readonly BuiltinAgentProfile[];
  private readonly store: CustomProfileStore;

  constructor(options: AgentProfilesOptions) {
    this.builtins = options.builtins ?? BUILTIN_AGENT_PROFILES;
    this.store = new CustomProfileStore(options.dataDir);
  }

  async all(): Promise<AgentProfile[]> {
    return [...this.builtins, ...(await this.store.load())];
  }

  async describe(): Promise<AgentProfileView[]> {
    const custom = await this.store.load();
    const views = await Promise.all([
      ...this.builtins.map(async (profile): Promise<AgentProfileView> => {
        const detected = await detectAgent(profile.detect);
        return { ...profile, ...detected };
      }),
      ...custom.map(async (profile): Promise<AgentProfileView> => {
        const detect: AgentDetectSpec = {
          ...CUSTOM_DETECT,
          command: profile.command,
        };
        const detected = await detectAgent(detect);
        return {
          id: profile.id,
          title: profile.title,
          command: profile.command,
          ...(profile.args === undefined ? {} : { args: profile.args }),
          detect,
          install: CUSTOM_INSTALL,
          ...detected,
        };
      }),
    ]);
    return views;
  }

  async saveCustom(input: SaveCustomProfileInput): Promise<AgentProfile> {
    return this.store.save(input);
  }
}
