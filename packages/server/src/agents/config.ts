import { mkdir, writeFile } from 'node:fs/promises';

import { agentDirectories } from './environment.js';
import { syncAgentSkills } from './skills/index.js';
import type { AgentLaunchSettings } from './types.js';

/** Agent id used in the generated config and `default_agent`. */
export const SIQRAFT_AGENT_ID = 'siqraft';

/** Provider id for the user's OpenAI-compatible API. */
export const SIQRAFT_PROVIDER_ID = 'siqraft';

/** Environment variable that carries the custom provider key (INV-A1). */
export const SIQRAFT_PROVIDER_KEY_ENV = 'SIQRAFT_PROVIDER_KEY';

/**
 * System prompt of the built-in agent (H05). The detailed workflow lives in
 * the skills under `<configDir>/skills`; this text only sets the role and the
 * non-negotiable rules of every turn.
 */
export const SIQRAFT_AGENT_SYSTEM = [
  'Ты — Siqraft, встроенный редактор пакетов SIGame.',
  'Ты меняешь пакет только инструментами MCP-сервера siqraft; файловых и shell-инструментов у тебя нет.',
  '',
  'Правила каждого хода:',
  '1. В начале сессии один раз вызови get_guide, затем tree и посмотри структуру пакета.',
  '2. Перед правкой прочитай узел через show: не угадывай пути и id.',
  '3. Любые изменения делай только инструментами. Крупные изменения (тема, раунд, импорт) собирай одним вызовом apply со steps и $ref.',
  '4. Если задача совпадает со скиллом (build-package, generate-theme, check-facts, find-duplicates, balance-difficulty, import-text, media-from-web), загрузи его через skill и следуй ему.',
  '5. После хода вызови validate, исправь ошибки и коротко отчитайся: что изменено и по каким путям.',
  '6. Никогда не отвечай «не могу», не попробовав help и get_guide: у тебя есть полный CLI v2.',
  '7. save вызывай только по прямой просьбе пользователя.',
  '8. Отвечай на языке пользователя; пиши кратко и по делу.',
  '9. Если в сообщении есть вложения, их пути — в подсказке под картинками; добавляй файл в пакет через media_add по этому пути и не выдумывай путь.',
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

/**
 * Policy resources are matched against `<tool>:<input>` (H09). The bare tool
 * names used by `permissions` never match a `tool.use` statement, which is why
 * `skill`, `webfetch` and `websearch` were denied by the catch-all rule.
 * `siqraft_*` already covers `<tool>:<input>` because its wildcard matches the
 * whole string, including the colon.
 */
const ALLOWED_POLICY_RESOURCES = ['siqraft_*', 'webfetch:*', 'websearch:*', 'skill:*'];

function permissions(): unknown[] {
  return [
    { action: '*', resource: '*', effect: 'deny' },
    ...ALLOWED_ACTIONS.map((action) => ({ action, resource: '*', effect: 'allow' })),
  ];
}

function policies(): unknown[] {
  return [
    { action: 'tool.use', resource: '*', effect: 'deny' },
    ...ALLOWED_POLICY_RESOURCES.map((resource) => ({
      action: 'tool.use',
      resource,
      effect: 'allow',
    })),
  ];
}

function modelsBlock(
  models: readonly string[],
  imageModels: readonly string[] = [],
): Record<string, unknown> {
  return Object.fromEntries(
    models.map((model) => [
      model,
      {
        capabilities: {
          tools: true,
          // X25: images stay off unless the owner marked this model explicitly.
          input: imageModels.includes(model) ? ['text', 'image'] : ['text'],
          output: ['text'],
        },
      },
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
      models: modelsBlock(custom.models, custom.imageModels),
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

/** Writes the config and the code-defined skills; stale skills are removed. */
export async function writeOpencodeConfig(
  dataDir: string,
  settings: AgentLaunchSettings,
): Promise<string> {
  const dirs = agentDirectories(dataDir);
  await mkdir(dirs.skills, { recursive: true });
  await syncAgentSkills(dirs.skills);
  await writeFile(
    dirs.configFile,
    `${JSON.stringify(buildOpencodeConfig(settings), null, 2)}\n`,
    'utf8',
  );
  return dirs.configFile;
}
