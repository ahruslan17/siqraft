# R-OC — можно ли вшить OpenCode в Siqraft

Исследование к тикету SQ-R-OC. Проверка фактов и практический прогон, без изменений продуктового кода.

**Итог: вшиваем, но только фиксированную версию OpenCode 2.x с изолированным конфигом, белым списком инструментов и своим набором скиллов.** OpenCode закрывает все требования: один бинарник без Node, ACP, кастомный OpenAI-совместимый провайдер, отключаемые файловые и шелл-инструменты, свой системный промпт, SKILL.md, веб-поиск без ключа. Главные риски — размер, быстрые обновления и хрупкость отключения инструментов по ID плагинов. Их закрывают фиксацией версии и регрессионными тестами.

Версии: прогон на `opencode 2.3.0`; последний стабильный на 2026-12-08 — `v2.4.6`; старая ветка на npm — `opencode-ai@1.19.6`. Ссылки на исходники даны на тег `v2.4.6` репозитория `anomalyco/opencode`, для v1 — на тег `v1.19.6`.

## 1. Версия, бинарники, лицензия

| Что | Значение | Источник |
| --- | --- | --- |
| Текущая стабильная версия | `2.4.6`, релиз 2026-12-08T06:21:40Z | https://github.com/anomalyco/opencode/releases/tag/v2.4.6 |
| Пакет v2 | `@opencode/cli@2.4.6`, MIT | https://registry.npmjs.org/@opencode/cli/latest |
| Пакет v1 | `opencode-ai@1.19.6`, MIT; всё ещё `latest` в npm | https://registry.npmjs.org/opencode-ai/latest |
| Лицензия | MIT | https://github.com/anomalyco/opencode/blob/v2.4.6/LICENSE |
| Linux x64, архив | `opencode-linux-x64.tar.gz` — 133 727 913 Б (127,5 МиБ) | релиз v2.4.6, assets |
| Linux x64, бинарник | 273 434 800 Б (260,8 МиБ) | `tar -tzvf` архива v2.4.6 |
| Windows x64, архив | `opencode-windows-x64.zip` — 135 228 987 Б (129,0 МиБ) | релиз v2.4.6, assets |
| Windows x64, `.exe` | 275 538 824 Б (262,8 МиБ), PE32+ console | `unzip -l` архива v2.4.6 |
| Linux x64 в v1.19.6 | архив 79 862 500 Б (76,2 МиБ) | релиз v1.19.6 |

Бинарники самостоятельные. `ldd` для linux-x64 показывает только системные библиотеки (`libc`, `libm`, `libpthread`, `libdl`) и динамический загрузчик; запуск `env -i HOME=… PATH=/usr/bin:/bin opencode --version` вернул `opencode v2.3.0`. На хосте нет `npm`, `node` и `bun` в PATH — бинарник работает. Это Bun-компиляция: в `.exe` есть строки `bun:wrap`, в linux-бинарнике — интерпретатор `/lib64/ld-linux-x86-64.so.2`. Документация отдельно говорит, что npm-пакет лишь выбирает нативный бинарник через postinstall, а standalone-архивы скачиваются напрямую (https://opencode.ai/docs/, раздел Install).

Windows `.exe` подписан Authenticode: в PE есть certificate table, сертификат `CN=Anomaly Innovations, Inc` от Microsoft ID Verified Code Signing CA. Подпись привязана к байтам `.exe`: любая модификация файла её ломает. Пересборка zip-архива подпись не трогает. Вшивать надо `.exe` как есть.

Что это значит для Siqraft:

- Вшивать надо не npm-пакет, а платформенный бинарник: `opencode` для Linux/macOS и `opencode.exe` для Windows.
- Бюджет установщика: +127–129 МиБ на платформу в сжатом виде, +260–263 МиБ на диске.
- `opencode-ai` в npm — это ветка v1. Текущая подсказка Siqraft `npm install -g opencode-ai` ставит v1.19.6, а не v2. Для встраивания это надо заменить.

## 2. Изоляция от пользовательской установки

Каталоги задаются XDG-переменными. Отдельных `OPENCODE_DATA_HOME`/`OPENCODE_CACHE_HOME` нет.

| Что | Переменная / поле | Источник |
| --- | --- | --- |
| Конфиг | `XDG_CONFIG_HOME`, по умолчанию `~/.config` | `packages/util/src/global-roots.ts:7` (v2.4.6) |
| Данные | `XDG_DATA_HOME`, по умолчанию `~/.local/share` | там же, строка 5 |
| Кэш | `XDG_CACHE_HOME`, по умолчанию `~/.cache` | там же, строка 6 |
| Состояние | `XDG_STATE_HOME`, по умолчанию `~/.local/state` | там же, строка 8 |
| Каталог конфига вместо глобального | `OPENCODE_CONFIG_DIR` | `packages/util/src/global.ts:79`, `packages/cli/src/server-process.ts:123` |
| Дополнительный файл конфига | `OPENCODE_CONFIG` | `packages/cli/src/server-process.ts:132` |
| Отключить проектный конфиг | `OPENCODE_CONFIG_PROJECT_DISABLE=1` или `OPENCODE_DISABLE_PROJECT_CONFIG=1` | `packages/cli/src/server-process.ts:124-126` |
| Автообновление | `update: "disable"` в конфиге или `OPENCODE_DISABLE_AUTOUPDATE=1` | https://opencode.ai/docs/config/#updates; `packages/cli/src/services/updater.ts:608` |
| Загрузка каталога моделей | `OPENCODE_DISABLE_MODELS_FETCH=1`, свой файл — `OPENCODE_MODELS_PATH`, зеркало — `OPENCODE_MODELS_URL` | `packages/cli/src/server-process.ts:117-121` |
| Код Claude Code | `OPENCODE_DISABLE_CLAUDE_CODE=1`; отдельно скиллы и промпт | `packages/cli/src/server-process.ts:128-139` |
| Файловый watcher | `OPENCODE_FILEWATCHER_DISABLE=1` или `OPENCODE_DISABLE_FILEWATCHER=1` | `packages/cli/src/server-process.ts:144-146` |
| LSP | в v2 не запускается вообще, поле `lsp` только сохраняется | https://opencode.ai/docs/migrate-v1/, раздел Supported fields |
| Форматтеры | по умолчанию выключены; `formatter: true` включает | https://opencode.ai/docs/config/#formatter |
| Share | поле `share: "manual" \| "auto" \| "disabled"` | `packages/schema/src/config.ts:42` |

Порядок для Siqraft:

```text
HOME=<app-data>/opencode-home
XDG_CONFIG_HOME=<app-data>/opencode-home/.config
XDG_DATA_HOME=<app-data>/opencode-home/.local/share
XDG_CACHE_HOME=<app-data>/opencode-home/.cache
XDG_STATE_HOME=<app-data>/opencode-home/.local/state
TMPDIR=<app-data>/opencode-tmp
OPENCODE_CONFIG_DIR=<app-data>/opencode-home/.config/opencode
OPENCODE_CONFIG_PROJECT_DISABLE=1
OPENCODE_DISABLE_AUTOUPDATE=1
OPENCODE_DISABLE_MODELS_FETCH=1
OPENCODE_DISABLE_CLAUDE_CODE=1
OPENCODE_DISABLE_CLAUDE_CODE_SKILLS=1
```

Подвох: `OPENCODE_CONFIG_DIR` меняет только каталог конфига. `~/.agents/skills` и `~/.claude` читаются через `global.home` (домашний каталог), а не через XDG. В v2.4.6 это видно в `packages/core/src/config/discovery.ts:60-62` и `packages/core/src/config/plugin/skill.ts:247`. Поэтому в прогоне дополнительно подменялся `HOME`. Если `HOME` менять нельзя, пользовательские скиллы из `~/.agents` попадут в сессию. `OPENCODE_DISABLE_CLAUDE_CODE=1` закрывает только `.claude`.

`opencode acp` для изоляции удобнее остальных команд: он поднимает приватный сервер (`serve --stdio --port 0`) и не подключается к общему фоновому сервису (https://opencode.ai/docs/cli/acp/, раздел Transport). `opencode run` и `opencode debug` без `--standalone` идут в общий сервис и могут упереться в занятый порт — это наблюдалось на хосте.

Системный каталог `/etc/opencode` (Linux) и `%ProgramData%\opencode` (Windows) читается всегда, независимо от XDG: `packages/core/src/config/discovery.ts:31-35,64-77`. На обычной машине его нет; на корпоративной там могут лежать managed-настройки. Отключить его переменной окружения нельзя, только программной опцией `system: false`.

В v1 изоляция слабее: `OPENCODE_CONFIG_DIR` — дополнительный каталог, а не замена глобального; `~/.config/opencode` всё равно читается. Это видно в `packages/opencode/src/config/config.ts:413-433` (v1.19.6) и в документации v1 (https://github.com/anomalyco/opencode/blob/v2.4.6/services/site/src/docs/v1/content/config.mdx). Для v1 обязательна подмена `XDG_CONFIG_HOME`/`HOME`.

Проектные `AGENTS.md` тоже не читаются, если `cwd` — пустая папка сессии, а проектный конфиг отключён. В прогоне `cwd=/tmp/.../work`, файлов инструкций там нет.

Телеметрия: в исходниках CLI и core v2.4.6 я не нашёл клиента отправки (нет posthog/sentry/analytics). Поле `username` описано как identity для телеметрии (`packages/schema/src/config.ts:53`), но отправки в коде нет. Это отрицательный результат поиска, а не гарантия вендора. Share в v2 тоже не публикуется: поле принимается, но обработчика share в CLI/core нет; `share: "disabled"` можно указать для совместимости.

## 3. Кастомный OpenAI-совместимый провайдер

Конфиг v2 (https://opencode.ai/docs/providers/#custom):

```jsonc
{
  "providers": {
    "acme": {
      "name": "Acme",
      "package": "@opencode/ai/providers/openai-compatible",
      "env": ["ACME_API_KEY"],
      "settings": { "baseURL": "https://llm.example/v1" },
      "models": {
        "qwen3-coder": {
          "capabilities": { "tools": true, "input": ["text"], "output": ["text"] }
        }
      }
    }
  },
  "model": "acme/qwen3-coder"
}
```

- `package` — нативный рантайм, `settings.baseURL` — эндпоинт, `env` — список переменных, откуда берётся ключ. В файле ключа нет.
- `models` можно задать явно, не полагаясь на `/models`. Для произвольного OpenAI-совместимого эндпоинта OpenCode список моделей сам не опрашивает: документация прямо предлагает перечислить их вручную (https://opencode.ai/docs/providers/, раздел Gateways). Для выбора модели из `/models` Siqraft должен сам прочитать список и сгенерировать `models`.
- `@opencode/ai/providers/openai-compatible` вшит в бинарник: он есть в карте нативных пакетов `packages/core/src/provider.ts:133` и в `builtinPackages` (`provider.ts:198`). Загрузчик сначала ищет нативный пакет и только потом идёт в npm (`provider.ts:200-222`).
- В прогоне сетевой установки не было: в `run/cache/opencode` нет каталога `npm`. Это подтверждает, что для OpenAI-совместимого провайдера ничего скачивать не нужно.
- Если указать чужой npm-пакет (например `@acme/opencode-provider`), OpenCode поставит его в рантайме через `npm.add` в `<cache>/npm/<package>@<spec>` (`packages/util/src/npm.ts:180`). Такой пакет можно положить заранее: использовать `file://`-путь или прогреть кэш. Для встраивания проще запретить чужие пакеты.
- В v1.19.6 `@ai-sdk/openai-compatible` тоже вшит: `packages/opencode/src/provider/provider.ts:158`, ветка `BUNDLED_PROVIDERS` на строке 1856. Сетевой `Npm.add` начинается только для неизвестного пакета (строки 1867-1874), кэш — `<cache>/packages/<pkg>` (`packages/core/src/npm.ts:87`).

Практический вывод: для сценария «пользователь дал base URL + ключ + модель» сеть нужна только для запросов к самому эндпоинту. Каталог models.dev можно отключить и работать на вшитом снимке.

## 4. Инструменты и разрешения

В v2 имена другие: `shell`, `edit`, `write`, `read`, `glob`, `grep`, `patch`, `subagent`. Отдельных `bash`, `list`, `task` нет; `read` заодно показывает каталог.

Файловые и шелл-инструменты — это внутренние плагины с ID `opencode.tool.*`:

| Инструмент | ID плагина | Файл |
| --- | --- | --- |
| shell | `opencode.tool.shell` | `packages/core/src/tool/plugin/shell.ts:339` |
| read | `opencode.tool.read` | `.../read.ts:46` |
| edit | `opencode.tool.edit` | `.../edit.ts:277` |
| write | `opencode.tool.write` | `.../write.ts:34` |
| glob | `opencode.tool.glob` | `.../glob.ts:47` |
| grep | `opencode.tool.grep` | `.../grep.ts:82` |
| patch | `opencode.tool.patch` | `.../patch.ts:51` |
| subagent | `opencode.tool.subagent` | `.../subagent.ts:60` |
| webfetch | `opencode.tool.webfetch` | `.../webfetch.ts:126` |
| websearch | `opencode.tool.websearch` | `.../websearch.ts:38` |
| skill | `opencode.tool.skill` | `.../skill.ts:32` |

Отключение — список `plugins` с префиксом `-`. Супервизор удаляет плагин по ID, если он не в `guarded` (`packages/core/src/plugin/supervisor.ts:25-42`; `guarded` — только `opencode.tools` и `opencode.config.policy`, `packages/core/src/plugin/internal.ts:285`). Рабочий конфиг:

```jsonc
{
  "plugins": [
    "-opencode.tool.*",
    "opencode.tool.webfetch",
    "opencode.tool.websearch",
    "opencode.tool.skill"
  ]
}
```

Порядок важен: сначала убираем все инструментальные плагины, потом возвращаем нужные. `skill` оставлен сверх требования: он только загружает SKILL.md в контекст и не даёт доступа к файлам. Если скиллы не нужны, его можно не возвращать. В прогоне модель на прямой вопрос ответила, что у неё есть только `webfetch` и `websearch`; `shell` и `read` не вызывались.

Второй слой — разрешения. Они не убирают инструмент из запроса, а блокируют вызов:

```jsonc
{
  "permissions": [
    { "action": "*", "resource": "*", "effect": "deny" },
    { "action": "siqraft_*", "resource": "*", "effect": "allow" },
    { "action": "webfetch", "resource": "*", "effect": "allow" },
    { "action": "websearch", "resource": "*", "effect": "allow" },
    { "action": "skill", "resource": "*", "effect": "allow" }
  ]
}
```

Правила упорядочены, побеждает последнее совпадение (https://opencode.ai/docs/permissions/). MCP-инструменты получают action `<server>_<tool>`, поэтому `siqraft_*` покрывает `siqraft_op_theme_add` и остальные. `tool.use` в policies — третий слой, жёсткий запрет без диалога (https://opencode.ai/docs/policies/#tools), но он не скрывает инструмент из запроса.

Через ACP разрешения работают так:

- Клиент объявляет `clientCapabilities`. Siqraft передаёт `{}` (`packages/server/src/agents/manager.ts`, `clientCapabilities: {}`), поэтому `fs/*` и `terminal/*` агент вызывать не должен.
- Если правило даёт `ask`, OpenCode присылает `session/request_permission` с вариантами `allow_once`, `allow_always`, `reject_once` (https://opencode.ai/docs/cli/acp/#permissions).
- Siqraft уже отвечает на такие запросы; при таймауте 60 секунд отклоняет (`DEFAULT_PERMISSION_TIMEOUT_MS`).
- `session/cancel` отклоняет висящие разрешения; OpenCode завершает промпт со `stopReason: "cancelled"`.

В прогоне `session/request_permission` не пришёл: конфиг разрешал MCP и веб явно, а файловые инструменты были удалены.

## 5. Системный промпт, агенты, скиллы

Кастомный агент задаётся в `agents` (https://opencode.ai/docs/agents/):

```jsonc
{
  "default_agent": "siqraft-assistant",
  "agents": {
    "siqraft-assistant": {
      "mode": "primary",
      "description": "Siqraft package assistant",
      "system": "Ты — помощник редактора пакетов Siqraft…",
      "permissions": [ … ]
    }
  }
}
```

- `system` заменяет базовый промпт провайдера для этого агента. Список инструментов, проектные инструкции, скиллы и references добавляются поверх.
- Поля `tools` у агента в v2 нет: документация просит не использовать legacy-поля `tools`, `permission`, `maxSteps` (https://opencode.ai/docs/agents/, раздел Options). Инструменты ограничиваются глобально через `plugins` и `permissions`, как в разделе 4.
- `default_agent` выбирает агента для новой сессии; ACP также отдаёт `mode` как config option (https://opencode.ai/docs/cli/acp/#config-options).
- Файловая форма: `<configDir>/agents/<name>.md`, тело файла становится `system`. Для встраивания удобнее генерировать JSONC, чтобы не плодить файлы.
- Встроенные агенты и команды остаются: в прогоне `available_commands` содержал `init`, `review`, `goal`, `compact` и промпты Siqraft. Их надо скрыть или принять как есть; это отдельное решение.

Скиллы поддерживаются в формате SKILL.md (https://opencode.ai/docs/skills/):

```markdown
---
name: Prague Style
description: Use when the user asks about Prague…
---

Инструкции скилла.
```

- Формат: `SKILL.md` в подкаталоге или плоский `<id>.md` в корне источника. ID берётся из пути, `name` — только подпись.
- Глобальный источник: `<configDir>/skills`, то есть при `OPENCODE_CONFIG_DIR` — изолированный каталог. Дополнительно работает массив `skills` с абсолютными путями и HTTP-каталогами.
- Проектные источники: `.opencode/skills`, `.claude/skills`, `.agents/skills`.
- В прогоне скилл лежал в `/tmp/oc-research/run/config/skills/prague-style/SKILL.md`; модель вызвала `skill` с `id: "prague-style"` и применила формат ответа. Значит, изолированный каталог работает.
- Скиллы без `description` не показываются модели; `metadata.opencode/autoinvoke: false` скрывает скилл из списка, но оставляет загрузку по ID.

## 6. Веб-поиск и webfetch

В v2 пять провайдеров поиска: `exa`, `firecrawl`, `parallel`, `tavily`, `tinyfish` (https://opencode.ai/docs/websearch/). Выбор — `websearch.provider` в конфиге или первый запрос с формой.

- Exa работает без ключа: запрос идёт на `https://mcp.exa.ai/mcp`, инструмент `web_search_exa`; при наличии `EXA_API_KEY` ключ добавляется параметром `exaApiKey` (`packages/core/src/plugin/websearch/exa.ts:7,17-21`). TinyFish тоже допускает keyless-режим (`packages/core/src/plugin/websearch/tinyfish.ts:36`).
- Если клиент не объявляет `elicitation.form`, OpenCode не может показать форму выбора. У Siqraft `clientCapabilities: {}`, поэтому провайдера надо задавать явно: `"websearch": { "provider": "exa" }`. Иначе первый поиск завершится отменой вопроса.
- В прогоне `websearch` завершился с `metadata.provider = "exa"` и вернул ссылку. Ключ не использовался.
- В v1 логика другая: инструмент включается переменной `OPENCODE_ENABLE_EXA=1` или `OPENCODE_ENABLE_PARALLEL=1`, ключ не нужен, Exa идёт на `https://mcp.exa.ai/mcp`, Parallel — на `https://search.parallel.ai/mcp` (https://github.com/anomalyco/opencode/blob/v2.4.6/services/site/src/docs/v1/content/tools.mdx; `packages/opencode/src/tool/mcp-websearch.ts:4-7`, v1.19.6).
- `webfetch` не требует ключей и ходит напрямую по URL: `packages/core/src/tool/plugin/webfetch.ts:66-72`. Таймаут по умолчанию 30 секунд, максимум 120; permission action `webfetch` с URL как resource.
- Приватность: поисковый запрос уходит стороннему сервису (Exa, Parallel, Tavily и т.д.), а не в OpenAI-совместимый эндпоинт. Это надо раскрыть пользователю и выбрать провайдера осознанно.

## 7. Практический прогон

Полные команды и результаты — в `Artifacts/R-OC/result.txt`, конфиг — `Artifacts/R-OC/opencode.isolated.jsonc`, расшифровки — `Artifacts/R-OC/acp-transcript*.txt`, лог — `Artifacts/R-OC/opencode-acp.log`.

Что проверено:

1. Изоляция. `opencode debug paths` показал только `/tmp/oc-research/run/*`; `opencode debug config --standalone` вернул единственный документ — наш конфиг. Пользовательский `~/.config/opencode` не менялся: `find ~/.config/opencode -newermt '2026-12-08 22:45'` дал 0 файлов, mtimes остались ноябрьскими.
2. Провайдер. Запрос «Ответь одним словом» вернул «Работаю.»; ключ приходил только из `LITELLM_API_KEY`, в конфиге и логах его нет.
3. Инструменты. На пробу модель ответила `NO_SHELL` / `NO_READ` и назвала только `webfetch` и `websearch`.
4. ACP + Siqraft MCP. `opencode acp` запущен как в `AgentManager`: `protocolVersion: 1`, пустые `clientCapabilities`, stdio-MCP `siqraft mcp --file … --create`. Агент представился как `OpenCode 2.3.0`, поддерживает `loadSession`, HTTP MCP, embedded context, list/delete/resume/close/fork.
5. Задание «Добавь тему про Прагу на 3 вопроса». Вызваны `siqraft_get_package_info`, `siqraft_get_tree`, `siqraft_op_round_add`, `siqraft_op_theme_add`, три `siqraft_op_question_add`, `siqraft_validate`, `siqraft_save`. Пакет создан и сохранён. Первый проход оставил текст вопросов пустым: модель заполнила ответы, но не текст. Следующая сессия ошиблась в имени операции (`content.setTExt`), третья применила `op_batch` с тремя `question.setContent` и сохранила пакет. Итог: тема «Прага», вопросы 100/200/300 с текстами и ответами, `prague.siq` 559 байт.
6. Задание с поиском. `websearch` завершился, провайдер `exa`, ответ содержал ссылку. `webfetch` в первом задании один раз упал с пустым URL — ошибка модели, не харнесса.
7. Пользовательские конфиги. Не изменялись. Общий `~/.local/share/opencode` меняла сессия агента, которая писала этот отчёт, а не тестовый прогон: тест писал в `/tmp/oc-research/run/data`.

Чего прогон не покрыл:

- Live-мост `siqraft mcp --live` не проверялся. Использован файловый MCP; ACP-часть и вызовы инструментов те же.
- Windows и macOS не запускались. Размеры Linux/Windows, формат PE и отсутствие Node проверены по артефактам, не запуском.
- Слабый провайдер/модель может давать пустые тексты вопросов. Это качество модели и промпта, а не ACP.

## Риски

| Риск | Оценка | Что делать |
| --- | --- | --- |
| Размер | +127–129 МиБ на платформу в архиве, +260–263 МиБ на диске | Решить: вшивать в установщик или скачивать при первом запуске. Считать бюджет Electron-сборки |
| Две линии версий | v2.4.6 и v1.19.6 живут одновременно; `npm opencode-ai` ставит v1 | Вшивать только v2, убрать npm-подсказку, проверять `opencode --version` при старте |
| Быстрые обновления | Релизы почти ежедневно; внутренние ID плагинов и схема конфига могут меняться | Фиксировать версию, обновлять осознанно, держать контрактный тест на список инструментов |
| Отключение инструментов по ID | Список `opencode.tool.*` — деталь реализации; смена ID молча вернёт shell | Три слоя: `plugins`, `permissions`, `policies`; тест «shell/read недоступны» на каждой версии |
| Сеть в рантайме | models.dev по умолчанию скачивается; чужие npm-пакеты ставятся в рантайме | `OPENCODE_DISABLE_MODELS_FETCH=1`, только нативный пакет, `file://` для своих |
| Веб-поиск | Keyless Exa — сторонний сервис без SLA; запросы уходят наружу | Выбрать провайдера и ключ, раскрыть политику, предусмотреть отключение поиска |
| Windows | `.exe` 275 МБ подписан сертификатом Anomaly Innovations; модификация `.exe` ломает подпись; SmartScreen-репутация новой сборки | Вшивать `.exe` как есть, не модифицировать; проверить запуск и ACP на Windows |
| Системный промпт | `system` заменяет базовый, но список инструментов и инструкции добавляются | Проверять фактический запрос; не класть `AGENTS.md` в `cwd`; скрыть лишние built-in команды |
| Live MCP | Мост не прогнан | Добавить интеграционный тест `siqraft mcp --live` + `opencode acp` |
| Юридическое | MIT позволяет распространение, но не даёт прав на товарный знак | Приложить LICENSE, не называть продукт OpenCode, проверить упоминание вендора |

## Что придётся сделать в Siqraft

1. **Упаковка.** Вложить `opencode`/`opencode.exe` фиксированной версии в ресурсы Electron, проверять sha256, приложить MIT LICENSE. Решить, вшивать архив или скачивать при первом запуске.
2. **Запуск.** В `packages/server/src/agents/manager.ts` добавить изолированное окружение из раздела 2 и абсолютный путь к бинарнику. Не наследовать `HOME`/XDG пользователя.
3. **Конфиг.** Генерировать `opencode.jsonc` из пользовательских base URL, модели и имени env-переменной с ключом. Список моделей брать из `/models` эндпоинта и записывать в `providers.<id>.models`: для произвольного OpenAI-совместимого провайдера OpenCode сам `/models` не опрашивает. Ключ хранить в keychain/секрете, в файл не писать.
4. **Профиль.** Убрать `npm install -g opencode-ai` из `profiles.ts`; проверять версию v2 и наличие бинарника, а не npm-шим.
5. **Инструменты.** Белый список `plugins` + `permissions` + `policies`; регрессионный тест, что модель видит только MCP Siqraft, `webfetch`, `websearch`, `skill`.
6. **Промпт и скиллы.** Свой агент с `system`, `default_agent`, набор SKILL.md в изолированном `<configDir>/skills` или через массив `skills`. Скрыть или принять built-in `init`/`review`/`goal`.
7. **Поиск.** Задать `websearch.provider`; выбрать keyless Exa как дефолт или свой ключ Tavily/Parallel. Добавить выключатель поиска.
8. **ACP-UI.** Отрисовывать `session/request_permission`, `available_commands_update`, `tool_call` с диффами, `usage_update`, child sessions. Часть уже есть в `AgentManager`.
9. **Тесты.** Изоляция (ни одного чтения `~/.config/opencode` и `~/.agents`), список инструментов, ACP-smoke, Windows, live MCP.
10. **Обновления.** Процесс «поднять версию → прогнать контрактный тест → проверить размер и changelog». Не автообновлять.

## Что осталось решить

- **Вшивать бинарник или скачивать при первом запуске.** Вшивание даёт офлайн-старт и предсказуемость, но добавляет 127–129 МиБ на платформу. Скачивание экономит установщик, но требует сеть и проверку целостности. Нужно решение владельца.
- **Провайдер поиска по умолчанию.** Keyless Exa не требует ключа и уже работает, но это сторонний сервис и запросы уходят наружу. Альтернатива — свой ключ Tavily/Parallel или отключение поиска по настройке.
- **Поддержка v1.** Можно не поддерживать: вшитый v2 снимает вопрос. Если оставлять внешний `opencode` из PATH, придётся поддерживать две схемы конфига.
- **Подпись Windows.** Бинарник уже подписан Anomaly Innovations. Нужно решить, устраивает ли Siqraft чужая подпись в своём установщике и что делать, если вендор перевыпустит сертификат.
- **Built-in команды и агенты.** Скрывать `init`/`review`/`goal` или оставить; на состав ответа они не влияют, но видны в ACP.
