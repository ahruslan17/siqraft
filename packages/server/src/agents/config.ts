import { mkdir, writeFile } from 'node:fs/promises';

import { agentDirectories } from './environment.js';
import type { AgentLaunchSettings } from './types.js';

/** Agent id used in the generated config and `default_agent`. */
export const SIQRAFT_AGENT_ID = 'siqraft';

/** Provider id for the user's OpenAI-compatible API. */
export const SIQRAFT_PROVIDER_ID = 'siqraft';

/** Environment variable that carries the custom provider key (INV-A1). */
export const SIQRAFT_PROVIDER_KEY_ENV = 'SIQRAFT_PROVIDER_KEY';

/** Role and workflow live in code until H05 moves them to skills. */
export const SIQRAFT_AGENT_SYSTEM = [
  'Ты — редактор пакетов SIGame в Siqraft.',
  'Работай только через инструменты MCP-сервера siqraft. Файловых и shell-инструментов у тебя нет.',
  'Рабочий процесс: сначала вызови get_guide и прочитай правила; затем get_tree, чтобы увидеть структуру пакета;',
  'выполняй изменения командами CLI v2 через op_*; в конце обязательно вызови validate и исправь найденные ошибки.',
  'Не выдумывай операции: если команда неизвестна, вернись к get_guide.',
  'Отвечай по-русски, кратко описывая, что изменил.',
].join('\n');

export interface OpencodeConfig {
  readonly [key: string]: unknown;
}

/**
 * Three independent tool layers (INV-H1):
 * `plugins` removes tool plugins, `permissions` blocks calls, `policies` is a
 * hard policy deny. The order of the permission and policy rules matters: the
 * last matching rule wins.
 *
 * `opencode.command` registers the built-in `init`/`review` slash commands
 * (`packages/core/src/plugin/command.ts` v2.4.6, lines 13 and 31); `opencode.goal`
 * registers `goal` (`packages/core/src/plugin/goal.ts`, lines 42 and 350).
 * Config `commands` entries have no `hidden`/`disabled` field
 * (`packages/schema/src/config/command.ts`), so removing those plugins is the
 * only config-level way to hide the built-in commands. Neither plugin is in the
 * supervisor's guarded set (`packages/core/src/plugin/internal.ts`, line 285).
 */
const PLUGINS = [
  '-opencode.tool.*',
  '-opencode.command',
  '-opencode.goal',
  'opencode.tool.webfetch',
  'opencode.tool.websearch',
  'opencode.tool.skill',
];

const ALLOWED_ACTIONS = ['siqraft_*', 'webfetch', 'websearch', 'skill'];

function permissions(): unknown[] {
  return [
    { action: '*', resource: '*', effect: 'deny' },
    ...ALLOWED_ACTIONS.map((action) => ({ action, resource: '*', effect: 'allow' })),
  ];
}

function policies(): unknown[] {
  return [
    { action: 'tool.use', resource: '*', effect: 'deny' },
    ...ALLOWED_ACTIONS.map((action) => ({
      action: 'tool.use',
      resource: action,
      effect: 'allow',
    })),
  ];
}

function modelsBlock(models: readonly string[]): Record<string, unknown> {
  return Object.fromEntries(
    models.map((model) => [
      model,
      { capabilities: { tools: true, input: ['text'], output: ['text'] } },
    ]),
  );
}

function customProvider(settings: AgentLaunchSettings): Record<string, unknown> | undefined {
  const custom = settings.custom;
  if (custom === undefined) {
    return undefined;
  }
  return {
    [SIQRAFT_PROVIDER_ID]: {
      name: 'Свой API',
      package: '@opencode/ai/providers/openai-compatible',
      env: [SIQRAFT_PROVIDER_KEY_ENV],
      settings: { baseURL: custom.baseURL },
      models: modelsBlock(custom.models),
    },
  };
}

function defaultModel(settings: AgentLaunchSettings): string | undefined {
  const custom = settings.custom;
  if (custom === undefined) {
    return undefined;
  }
  const model = custom.selectedModel ?? custom.models[0];
  return model === undefined ? undefined : `${SIQRAFT_PROVIDER_ID}/${model}`;
}

/**
 * Builds the generated `opencode.jsonc` document. It never contains keys: the
 * custom provider reads one env variable (INV-A1).
 */
export function buildOpencodeConfig(settings: AgentLaunchSettings): OpencodeConfig {
  const providers = customProvider(settings);
  const model = defaultModel(settings);
  return {
    $schema: 'https://opencode.ai/config.json',
    default_agent: SIQRAFT_AGENT_ID,
    agents: {
      [SIQRAFT_AGENT_ID]: {
        mode: 'primary',
        description: 'Siqraft package editor',
        system: SIQRAFT_AGENT_SYSTEM,
      },
    },
    plugins: [...PLUGINS],
    permissions: permissions(),
    policies: policies(),
    websearch: settings.websearch.enabled ? { provider: 'exa' } : { enabled: false },
    share: 'disabled',
    update: 'disable',
    ...(providers === undefined ? {} : { providers }),
    ...(model === undefined ? {} : { model }),
  };
}

/** Writes the config and creates the empty skills directory for H05. */
export async function writeOpencodeConfig(
  dataDir: string,
  settings: AgentLaunchSettings,
): Promise<string> {
  const dirs = agentDirectories(dataDir);
  await mkdir(dirs.skills, { recursive: true });
  await writeFile(
    dirs.configFile,
    `${JSON.stringify(buildOpencodeConfig(settings), null, 2)}\n`,
    'utf8',
  );
  return dirs.configFile;
}
