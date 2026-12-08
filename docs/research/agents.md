# R3 — агенты: ACP, MCP, запуск агентских CLI

Факты собраны 2026-12-08 из первоисточников: документация ACP и MCP, README пакетов,
`npm view`, GitHub API. Версия — из npm registry на эту дату, если не сказано иное.
Пометка «не подтверждено» — первоисточник не найден.

## 1. ACP: спека, версия, TypeScript SDK

| Что | Значение | Источник |
| --- | --- | --- |
| Сайт | agentclientprotocol.com | https://agentclientprotocol.com/get-started/introduction |
| Спека | JSON-RPC 2.0 (запросы и уведомления); агент обычно — дочерний процесс, транспорт — stdio | https://agentclientprotocol.com/protocol/v1/overview |
| Версия протокола | `protocolVersion: 1` — стабильная (v1); v2 — **Preview**, wire protocol может меняться | https://agentclientprotocol.com/protocol/v1/initialization#protocol-version, https://agentclientprotocol.com/announcements/acp-v2-preview |
| Официальный TS SDK | `@agentclientprotocol/sdk@2.13.0`, Apache-2.0 | https://www.npmjs.com/package/@agentclientprotocol/sdk (npm view, 2026-12-08) |
| Точки входа SDK | `@agentclientprotocol/sdk` — v1; `/experimental/v2` — v2 Preview; `/unstable` — плюс нестабильные фичи | https://github.com/agentclientprotocol/typescript-sdk/blob/main/README.md (SDK 2.13.0) |
| Старый пакет | `@zed-industries/agent-client-protocol@0.4.5` — **deprecated**, переименован в `@agentclientprotocol/sdk` | npm view, поле `deprecated` |
| Клиентский API | функции, не классы: `client({ name })`, `onRequest(...)`, `onNotification(...)`, `connectWith(stream, ctx => ...)`, вызовы через `ctx.request(methods.agent.session.new, params)` | README TS SDK (as above) |
| Транспорт | stdio, JSON-RPC по строкам (newline-delimited); OpenCode прямо фиксирует это для своего агента | https://opencode.ai/docs/cli/acp/ (OpenCode 1.19.6) |

Документированный клиентский API в SDK 2.13.0 — функции, не классы: фабрика `client()`
и типизированный контекст; примеры — `src/examples` (https://github.com/agentclientprotocol/typescript-sdk/tree/main/src/examples).

## 2. Жизненный цикл клиента (ACP v1)

Все пути в протоколе **MUST** быть абсолютными, номера строк — с 1
(https://agentclientprotocol.com/protocol/v1/overview#argument-requirements).
Опущенная capability = **не поддерживается** (там же, Initialization#capabilities).

### 2.1 `initialize`

Запрос: `protocolVersion: 1`, `clientCapabilities`, `clientInfo {name, title?, version}`.
Ответ: `protocolVersion`, `agentCapabilities`, `agentInfo`, `authMethods`.

- Клиентские capabilities: `auth.terminal`, `fs.readTextFile`, `fs.writeTextFile`,
  `terminal`, `elicitation`, `plan`, `session.configOptions.boolean`,
  `session.compaction`, `session.notices`, `subagents`.
- Агентские capabilities: `loadSession`, `promptCapabilities {image, audio, embeddedContext}`,
  `mcpCapabilities {http, sse}`, `sessionCapabilities {list, delete, resume, close,
  additionalDirectories, systemPrompt}`, `auth {logout, status}`.
- Базово агент **MUST** поддерживать `text` и `resource_link` в промпте; картинки,
  аудио и встроенные ресурсы — только по capability.
- Базово агент **MUST** поддерживать `session/new`, `session/prompt`, `session/cancel`,
  `session/update`.
- Несовпадение версии: агент отвечает своей последней; клиент **SHOULD** закрыть соединение.

Источник: https://agentclientprotocol.com/protocol/v1/initialization (v1, проверено 2026-12-08).

### 2.2 `session/new` и `mcpServers`

Запрос: `{ cwd, mcpServers: [...] }`, ответ: `{ sessionId }`. `cwd` — абсолютный путь,
база для относительных путей и граница файловых операций.

| Транспорт MCP | Поля | Обязательность |
| --- | --- | --- |
| stdio (по умолчанию) | `name`, `command`, `args[]`, `env[{name,value}]` | все агенты **MUST** поддерживать stdio |
| http | `type: "http"`, `name`, `url`, `headers[{name,value}]` | по `mcpCapabilities.http` |
| sse | `type: "sse"`, `name`, `url`, `headers[{name,value}]` | по `mcpCapabilities.sse`; SSE в MCP **deprecated** |

`command` — абсолютный путь к исполняемому файлу MCP-сервера; агент **SHOULD** запускать
его без shell, а `env`/`headers` считает секретами и не логирует.
Источник: https://agentclientprotocol.com/protocol/v1/session-setup#mcp-servers.

### 2.3 `session/prompt`

`{ sessionId, prompt: ContentBlock[] }` → `{ stopReason }`.
`stopReason`: `end_turn`, `max_tokens`, `max_turn_requests`, `refusal`, `cancelled`.

Content blocks (совместимы с MCP 2025-06-18 `ContentBlock`, плюс `uri` у image):

| `type` | Поля | Capability |
| --- | --- | --- |
| `text` | `text`, `annotations?` | обязателен |
| `image` | `data` (base64), `mimeType`, `uri?` | `promptCapabilities.image` |
| `audio` | `data` (base64), `mimeType` | `promptCapabilities.audio` |
| `resource` | `resource.uri`, `text` или `blob`, `mimeType?` | `promptCapabilities.embeddedContext` |
| `resource_link` | `uri`, `name`, `mimeType?`, `title?`, `size?` | обязателен |

Источники: https://agentclientprotocol.com/protocol/v1/content,
https://agentclientprotocol.com/protocol/v1/prompt-turn#1-user-message.

### 2.4 `session/update`

Уведомление `session/update` с полем `update.sessionUpdate`:

`user_message_chunk`, `agent_message_chunk`, `agent_thought_chunk`, `tool_call`,
`tool_call_update`, `plan`, `plan_update`, `plan_removed`, `available_commands_update`,
`current_mode_update`, `config_option_update`, `session_info_update`, `usage_update`,
`notice`, `compaction_update`, `compaction_summary_chunk` — плюс `subagent_update`,
`session_message`, `session_message_chunk` (последние три требуют capability `subagents`).
Точный список и поля: https://agentclientprotocol.com/protocol/v1/prompt-turn#session-updates.

- `tool_call`: `toolCallId`, `title`, `name?`, `kind?` (`read|edit|delete|move|search|execute|think|fetch|switch_mode|other`), `status` (`pending|in_progress|completed|failed`), `content[]`, `locations[]`, `rawInput`, `rawOutput`.
- `tool_call_update`: обязателен только `toolCallId`, остальное — патч.
- `content[]` у tool call: `{type:"content",content:<ContentBlock>}`, `{type:"diff",path,oldText,newText}`, `{type:"terminal",terminalId}`, `{type:"session",sessionId}`.
- `plan`: `entries[{content, priority, status}]`.
- `usage_update`: `used`, `size`, `cost? {amount, currency}`.

Источники: https://agentclientprotocol.com/protocol/v1/tool-calls,
https://agentclientprotocol.com/protocol/v1/agent-plan,
https://agentclientprotocol.com/protocol/v1/prompt-turn#session-usage-updates.

### 2.5 `session/cancel`

Уведомление, без ответа. Клиент **MUST** ответить `cancelled` на все висящие
`session/request_permission`; агент **MUST** завершить исходный `session/prompt`
со `stopReason: "cancelled"`, поймав исключения отмены.
Источник: https://agentclientprotocol.com/protocol/v1/prompt-turn#cancellation.

### 2.6 `session/request_permission`

Запрос агентом: `{ sessionId, toolCall: ToolCallUpdate, options[{optionId, name, kind}] }`.
`kind`: `allow_once`, `allow_always`, `reject_once`, `reject_always` (подсказка UI;
запоминание решения — на стороне агента). Ответ:
`{ outcome: { outcome: "selected", optionId } }` или `{ outcome: { outcome: "cancelled" } }`.
Автопринятие по настройкам клиента разрешено.
Источник: https://agentclientprotocol.com/protocol/v1/tool-calls#requesting-permission.

### 2.7 `fs/*` и `terminal/*` без объявленных capability

- `fs/read_text_file` работает только при `fs.readTextFile`, `fs/write_text_file` — при
  `fs.writeTextFile`; иначе агент **MUST NOT** вызывать метод.
- `terminal/create|output|wait_for_exit|kill|release` — только при `terminal: true`;
  иначе агент **MUST NOT** вызывать.
- Клиент сам исполняет эти операции и сам проверяет пути/команды; permission-запрос
  агента не заменяет проверки клиента.

Источники: https://agentclientprotocol.com/protocol/v1/file-system,
https://agentclientprotocol.com/protocol/v1/terminals.

Практический вывод: без `fs` и `terminal` агент работает своими средствами, а редактор
не видит несохранённые файлы и живой вывод терминала — это и заложено в архитектуре.

### 2.8 `session/load`

Требует `agentCapabilities.loadSession: true`. Запрос: `{ sessionId, cwd, mcpServers }`.
Агент **MUST** воспроизвести историю через `session/update`, затем ответить `{}`; есть
также `session/resume` (без replay) и `session/close` — по `sessionCapabilities`.
Источник: https://agentclientprotocol.com/protocol/v1/session-setup#loading-sessions.

## 3. Агенты

| Агент | ACP | Пакет / адаптер, лицензия | Команда | `mcpServers` из `session/new` | Авторизация | Windows |
| --- | --- | --- | --- | --- | --- | --- |
| Claude Code | через адаптер | `@agentclientprotocol/claude-agent-acp@0.115.1`, Apache-2.0 | `claude-agent-acp` (npm bin) | да, включая MCP-over-ACP; нужен Claude Code ≥ 2.1.328 | логин Claude Code (подписка) или ключ; адаптер работает поверх официального CLI | npm-шим `.cmd` / `.ps1`; есть отдельные бинарники под Windows |
| Codex CLI | через адаптер | `@agentclientprotocol/codex-acp@2.13.0`, Apache-2.0 | `npx -y @agentclientprotocol/codex-acp` или `codex-acp` | да: stdio, HTTP, ACP | ChatGPT-логин, `CODEX_API_KEY` / `OPENAI_API_KEY`, кастомный gateway | npm-шим `.cmd`/`.ps1` |
| Gemini CLI | нативно | `@google/gemini-cli@0.72.1`, Apache-2.0 | `gemini --acp` | да (stdio + MCP-клиент в ядре) | «Sign in with Google», `GEMINI_API_KEY`, Vertex AI | npm-шим `gemini.cmd` — **не подтверждено** отдельной страницей |
| OpenCode | нативно | `opencode-ai@1.19.6`, MIT | `opencode acp` | да: stdio и HTTP, SSE нет | `opencode auth login` (провайдерские ключи); ошибка `auth_required` | npm-шим — **не подтверждено** |
| Qwen Code | нативно | `@qwen-code/qwen-code@0.29.6`, Apache-2.0 | `qwen --acp` | да — **не подтверждено** явным текстом | Google-аккаунт / `GEMINI_API_KEY` (форк Gemini CLI) — **не подтверждено** для ACP-режима | npm-шим — **не подтверждено** |
| GitHub Copilot CLI | нативно (public preview) | — | `copilot --acp --stdio` | **не подтверждено** | подписка GitHub Copilot | **не подтверждено** |
| Kiro CLI | нативно | — | `kiro-cli acp` | **не подтверждено** | аккаунт Kiro | **не подтверждено** |
| Kimi CLI | нативно | — | `kimi acp` | **не подтверждено** | ключ Moonshot | **не подтверждено** |
| Augment Code | нативно | — | `auggie --acp` | **не подтверждено** | аккаунт Augment | **не подтверждено** |
| Cursor | нативно | — | CLI-интеграция ACP | **не подтверждено** | аккаунт Cursor | **не подтверждено** |

Команды и статус «нативно/адаптер» — официальный каталог
https://agentclientprotocol.com/get-started/agents; версии и лицензии — `npm view`
на 2026-12-08, команды `claude`/`gemini`/`qwen` — их документация ниже.

Детали по строкам:

- **Claude Code.** Нативного ACP нет: адаптер запускает Claude Agent SDK
  (`@anthropic-ai/claude-agent-sdk@0.3.337`) поверх Claude Code
  (`@anthropic-ai/claude-code@2.1.337`). Клиентские MCP-серверы передаются в Claude Code
  по stdin; нужен Claude Code ≥ 2.1.328, иначе сессия с MCP не стартует. Адаптер умеет
  v1 и v2 (`CLAUDE_AGENT_ACP_PROTOCOL`). Источник:
  https://github.com/agentclientprotocol/claude-agent-acp/blob/main/README.md.
  Прежние имена: `@zed-industries/claude-agent-acp@0.23.1`,
  `@zed-industries/claude-code-acp@0.16.2` (npm view, 2026-12-08).
- **Codex CLI.** Адаптер — обёртка над Codex App Server; поддержаны ChatGPT-логин,
  API-ключ и gateway, есть `session/request_permission`, планы, терминалы, usage.
  Пакет тянет совместимый `@openai/codex@0.174.0`; свой бинарь — `CODEX_PATH`.
  Источник: https://github.com/agentclientprotocol/codex-acp/blob/main/README.md.
- **Gemini CLI.** Нативный ACP, `gemini --acp`; MCP-сервер клиента регистрируется в
  `initialize`/сессии, permission-запрос несёт `_meta["gemini-cli"].mcp` с именем
  сервера и инструмента. Источник: https://geminicli.com/docs/cli/acp-mode/
  (страница обновлена 2026-10-26).
  ⚠️ Вендорское уведомление на сайте: с 18.06.2026 бесплатный тариф и Google One
  переведены на Antigravity CLI; Gemini CLI не оптимизирован под «Gemini 4 Neon»
  (https://geminicli.com/docs/cli/acp-mode/, баннер страницы).
- **OpenCode.** Нативный ACP, `opencode acp`, протокол v1, отдельный сервер на процесс,
  не открывает сетевой порт. Поддерживает `session/load|resume|close|delete|fork|list`,
  `additionalDirectories`, compaction, elicitation. MCP: stdio и HTTP, SSE не
  поддерживает. Права: `allow_once`, `allow_always`, `reject_once`.
  Источник: https://opencode.ai/docs/cli/acp/ (OpenCode 1.19.6).
- **Qwen Code.** Форк Gemini CLI; установка `npm install -g @qwen-code/qwen-code`,
  подключение к Zed: `command: "qwen"`, `args: ["--acp"]`.
  Источник: https://qwenlm.github.io/qwen-code-docs/en/users/integration-zed/
  (обновлено 2026-11-13).

## 4. Подписка Claude в сторонних клиентах

Первоисточник — «Legal and compliance» (https://code.claude.com/docs/en/legal-and-compliance,
проверено 2026-12-08, Claude Code 2.1.337):

> «Anthropic does not permit third-party developers to offer Claude.ai login into their
> own applications, or to route requests through Free, Pro, Max, or Ultra plan credentials
> on behalf of their users. Moreover, developers may not collect, store, or intermediate
> Claude.ai credentials or session tokens — sign-in to a Claude account must complete
> through Anthropic's own flow.»

> «Nor does it prevent an end user from signing in to the unmodified Claude Code binary
> with their own Claude subscription, including where a platform hosts Claude Code as
> described under Can customers offer Claude Code in their products? above.»

Условия для продукта, который запускает Claude Code:

> «The Claude Code binary must not be modified. Claude Code must be installed and run as
> published by Anthropic, and customers may not remove, disable, or restrict any
> authentication method built into it…»

> «Customers may not pay for, resell, or intermediate Claude usage on their end users' behalf.
> Each end user must authenticate with their own Anthropic API key, Claude subscription plan
> credentials, or 3P inference provider credential…»

Плюс FAQ Anthropic (https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan,
обновлено 2026-10-30): «Claude Agent SDK, `claude -p`, and third-party app usage still
draw from your subscription limits» — но формулировка оставлена открытой, вендор может
перевести сторонние обёртки на usage credits.

**Вывод для схемы «пользователь сам ставит и логинит агента».** Схема допустима, пока
редактор запускает **неизменённый** официальный бинарник агента и не трогает его
аутентификацию: логин делает сам пользователь в терминале, редактор не видит и не
передаёт токены. Редактор не должен: предлагать свой «Sign in with Claude», хранить
OAuth-токены, проксировать запросы от имени подписки. Для Claude Code адаптер — тоже
часть этой схемы: он запускает официальный `claude`, а не подменяет его.

## 5. MCP: SDK и сервер

| Что | Значение | Источник |
| --- | --- | --- |
| Спека | `2026-07-28` — текущая стабильная | https://modelcontextprotocol.io/specification/2026-07-28 |
| SDK v1 (прежняя линия) | `@modelcontextprotocol/sdk@1.32.2`, MIT; багфиксы ≥ 6 мес. после релиза v2 (2026-07-27) | https://www.npmjs.com/package/@modelcontextprotocol/sdk (npm view); README v1.x branch |
| SDK v2 (текущая) | `@modelcontextprotocol/server@2.4.0`, `@modelcontextprotocol/client@2.4.0`; Apache-2.0 (новые вклады) + MIT (старый код) | npm view 2026-12-08; https://github.com/modelcontextprotocol/typescript-sdk/blob/main/README.md |
| Схемы инструментов | Standard Schema: Zod v4 (`zod@4.6.7`), Valibot, ArkType | README SDK v2 |
| stdio | `new StdioServerTransport()`, `server.connect(transport)` | README SDK v2 |

Минимальный сервер по README SDK v2 (проверенный пример):

```ts
import { McpServer } from "@modelcontextprotocol/server";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import * as z from "zod/v4";

const server = new McpServer({ name: "greeting-server", version: "1.0.0" });
server.registerTool(
  "greet",
  { description: "Greet someone by name", inputSchema: z.object({ name: z.string() }) },
  async ({ name }) => ({ content: [{ type: "text", text: `Hello, ${name}!` }] }),
);
await server.connect(new StdioServerTransport());
```

- **Ресурсы.** Capability `resources` (`listChanged`, `subscribe`), `resources/list`,
  `resources/read` по URI, шаблоны — `resources/templates/list`. Нет ресурса →
  `-32602`, внутренняя ошибка → `-32603`; пустой `contents` запрещён.
  https://modelcontextprotocol.io/specification/2026-07-28/server/resources
- **Prompts.** Capability `prompts`, `prompts/list`, `prompts/get`; ошибки `-32602`/`-32603`.
  https://modelcontextprotocol.io/specification/2026-07-28/server/prompts
- **Ошибки инструментов.** Протокольные ошибки (неизвестный инструмент, битый запрос,
  ошибка сервера) — JSON-RPC `error`; ошибки исполнения, которые модель может исправить
  (валидация аргументов, бизнес-логика), — результат с `isError: true`. Клиент
  **SHOULD** отдавать такие ошибки модели.
  https://modelcontextprotocol.io/specification/2026-07-28/server/tools#error-handling
- **Результат инструмента.** `content[]` (text/image/audio/resource_link/resource) и/или
  `structuredContent` по `outputSchema`; в v2 у результата есть `resultType: "complete"`.
  Там же.

## 6. Открытые ACP-клиенты на TS как примеры

| Проект | Язык | Лицензия | Что смотреть | Ссылка |
| --- | --- | --- | --- | --- |
| `formulahendry/vscode-acp` | TypeScript | MIT | ACP-клиент внутри VS Code: сессии, permission-UI, диффы | https://github.com/formulahendry/vscode-acp |
| `openclaw/acpx` | TypeScript | MIT | headless CLI для stateful-сессий: spawn, JSON-RPC, переподключение | https://github.com/openclaw/acpx |
| `RAIT-09/obsidian-agent-client` | TypeScript | Apache-2.0 | ACP-клиент в плагине: чат, tool calls, настройки агентов | https://github.com/RAIT-09/obsidian-agent-client |
| `formulahendry/acp-ui` | Vue/TS | MIT | кросс-платформенный UI: рендер сессий и permission-диалогов | https://github.com/formulahendry/acp-ui |
| `ThinkInAIXYZ/deepchat` | TypeScript | Apache-2.0 | несколько агентов и MCP в одном приложении | https://github.com/ThinkInAIXYZ/deepchat |
| `Piebald-AI/gemini-cli-desktop` | TypeScript | MIT | управление проектами и MCP-серверами для CLI-агентов | https://github.com/Piebald-AI/gemini-cli-desktop |

Метаданные (язык, лицензия, звёзды) — GitHub API, 2026-12-08. Zed — эталонный клиент, но
на Rust (https://zed.dev/docs/ai/external-agents), поэтому в TS-таблицу не включён.

## Три главных риска для «Агента» в `docs/architecture.md`

1. **Две версии протокола одновременно.** v1 стабильна, v2 в Preview, и адаптеры уже
   отдают v2 клиенту, который попросит `protocolVersion ≥ 2` (Claude-адаптер; для
   codex-acp v2 упомянут, negotiation не описан — **не подтверждено**).
   Безопасно: фиксировать v1 (`protocolVersion: 1`, без `/experimental/v2`) и добавить
   контрактный тест с фейковым агентом на обе negotiation-ветки; v2 не объявлять.
2. **Юридическая и продуктовая хрупкость профилей.** Claude-подписка разрешена только
   при запуске неизменённого официального бинарника; адаптер требует Claude Code
   ≥ 2.1.328 и может быть переведён вендором на usage credits. Gemini CLI с 18.06.2026
   замещается Antigravity CLI для части тарифов. Значит, список профилей и команды
   запуска — обновляемые данные, а не константы в коде; `detect` должен проверять
   версию и уметь сказать «поставь/обнови агент», не ломая документ.
3. **Windows и транспорт MCP.** Агенты ставятся npm-шимами (`.cmd`/`.ps1`, `cmd-shim`),
   поэтому `spawn` только через `cross-spawn`; `command` в `mcpServers` должен быть
   абсолютным путём к `.cmd`/`.exe`/бинарю, иначе агент не найдёт `siqraft mcp --live`.
   Плюс не все агенты принимают `mcpServers`: для Qwen Code это не подтверждено,
   OpenCode не умеет SSE. Нужен fallback «конфиг MCP в рабочую папку» из архитектуры
   и проверка фактического подключения MCP до первого промпта.
