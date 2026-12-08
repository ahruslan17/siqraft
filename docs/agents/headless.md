# Headless-агенты: подключение MCP-сервера Siqraft

Документ описывает, как подключить `siqraft mcp --file` к агентским CLI без
редактора. Сервер работает по stdio: агент сам запускает процесс, читает `.siq`
при старте и держит документ в памяти до вызова инструмента `save`.

Форматы конфигов сверены с официальной документацией 2026-12-08. Ссылки — в
конце документа.

## Что даёт MCP-сервер

| Что | Как выглядит |
| --- | --- |
| Операции | инструменты `op_*`: раунды, темы, вопросы, медиа, batch |
| Чтение | `get_tree`, `get_node`, `search`, `get_media`, `get_stats`, `get_package_info` |
| Проверка | `validate`: коды ошибок, английские сообщения, пути документа |
| Запись | `save`: пишет `.siq` на диск; ошибки валидации блокируют запись без `force` |
| Ресурсы | `siqraft://guide` и `siqraft://package/tree` |
| Промпты | `generate_theme`, `check_facts`, `find_duplicates`, `balance_prices`, `import_from_text` |

Команда запуска одна для всех агентов:

```sh
siqraft mcp --file /absolute/path/to/pack.siq
```

Флаг `--create` создаёт пустой пакет в памяти, если файла ещё нет. Без него
отсутствующий файл даёт ошибку `ENOENT` и код выхода 3.

## Общие требования

- `siqraft` должен быть в `PATH` или указан абсолютным путём. MCP-клиенты
  запускают процесс без shell, поэтому `command` — это исполняемый файл, а не
  строка с пайпом или переменными.
- На Windows `command` указывает на `.cmd` или `.exe` шим, например
  `C:\\tools\\siqraft.cmd`.
- Путь к `.siq` лучше писать абсолютным. Относительный путь агент разрешает от
  своего рабочего каталога, и у разных клиентов это разные каталоги.
- Медиафайлы для `op_media_add` тоже читает процесс сервера. Параметр `path`
  указывают абсолютным путём или относительно рабочего каталога сервера.
- Учётные данные агента серверу не нужны. `save` пишет в файл, который открыл
  процесс, поэтому права проверяет файловая система.
- Агент не видит несохранённые правки других программ. Один файл — одна
  сессия MCP-сервера.

Если `siqraft` не установлен глобально, CLI собирают из репозитория
(`npm ci`, затем `npm run typecheck`). В конфиге вместо имени бинаря тогда
указывают `node` и путь к `packages/cli/dist/main.js`:

```json
{
  "command": "node",
  "args": ["/path/to/repo/packages/cli/dist/main.js", "mcp", "--file", "/path/to/pack.siq"]
}
```

## Claude Code

Файл `.mcp.json` в корне проекта:

```json
{
  "mcpServers": {
    "siqraft": {
      "command": "siqraft",
      "args": ["mcp", "--file", "/absolute/path/to/pack.siq"]
    }
  }
}
```

Claude Code показывает проектный сервер как `Pending approval` и подключает его
после подтверждения в интерактивном запуске. Проверка: `claude mcp list` или
команда `/mcp` внутри сессии. Абсолютный путь к бинарю надёжнее имени из `PATH`.

## OpenCode

Файл `opencode.json` или `opencode.jsonc` в корне проекта (формат OpenCode 2.x):

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "siqraft": {
        "type": "local",
        "command": ["siqraft", "mcp", "--file", "/absolute/path/to/pack.siq"],
        "cwd": "/absolute/path/to"
      }
    }
  }
}
```

`type: "local"` — stdio-транспорт, `command` — массив из исполняемого файла и
аргументов. Поле `cwd` задаёт рабочий каталог сервера и пригодится, если пути в
промпте относительные. Проверка: `opencode mcp list` или `/mcps` в сессии.

## Codex CLI

Файл `~/.codex/config.toml` или проектный `.codex/config.toml` (только для
доверенных проектов):

```toml
[mcp_servers.siqraft]
command = "siqraft"
args = ["mcp", "--file", "/absolute/path/to/pack.siq"]
cwd = "/absolute/path/to"
startup_timeout_sec = 20
tool_timeout_sec = 120
```

Codex запускает stdio-сервер при старте потока либо при первом вызове
инструмента, если у него уже есть каталог инструментов. Проверка:
`codex mcp list`.

## Gemini CLI

Проектный файл `.gemini/settings.json` или пользовательский
`~/.gemini/settings.json`:

```json
{
  "mcpServers": {
    "siqraft": {
      "command": "siqraft",
      "args": ["mcp", "--file", "/absolute/path/to/pack.siq"],
      "cwd": "/absolute/path/to",
      "timeout": 30000,
      "trust": false
    }
  }
}
```

Gemini CLI подключает stdio-серверы только в доверенном каталоге: для
недоверенной папки `gemini mcp list` покажет `Disconnected`. Проверка:
`gemini mcp list` или `/mcp` в сессии.

`trust: false` оставляет подтверждение каждого вызова инструмента. Для
автоматических прогонов на доверенном пакете можно поставить `trust: true`, но
тогда агент меняет документ без подтверждений.

## Пример задания агенту

```text
Прочитай ресурс siqraft://guide. Затем вызови get_tree и покажи, что уже есть
в пакете. Добавь в тему r1.t1 три вопроса по 100, 200 и 300: вопрос, один
правильный ответ, без двусмысленности. В конце вызови validate, исправь ошибки
и вызови save. Если save не прошёл, покажи список ошибок и не обходи проверку
через force.
```

Порядок важен: `get_tree` до правок, `validate` до `save`. Операции возвращают
`structuredContent` с полями `changed`, `created` и `issues`; `issues` содержат
только ошибки, которые появились после этой операции.

## Ограничения file-режима

- Один файл — один процесс сервера. Два агента или агент и редактор,
  открывшие один `.siq`, перезапишут изменения друг друга при `save`.
- Документ живёт в памяти. Без вызова `save` файл на диске не меняется, даже
  если агент отчитался о готовой работе.
- `save` блокируют ошибки валидации. Обход — только явный `force`, и тогда
  файл может не открыться в SIGame.
- `op_media_add` читает только локальный файл: внешние ссылки не скачиваются.
- Live-режима сейчас нет: сервер не видит документ, открытый в редакторе.
  `siqraft mcp --live` появится в A02 и не получит инструменты `save` и `export`
  (`INV-A6`).
- Ресурсы и промпты поддерживает не каждый клиент. Инструменты `op_*`,
  `validate` и `save` доступны везде, где работает MCP stdio.

## Проверка результата

```sh
siqraft validate /absolute/path/to/pack.siq --json
```

Код выхода 0 — ошибок нет, 1 — есть ошибки валидации, 2 — неверные аргументы,
3 — ошибка ввода-вывода. Для проверки C#-оракулом: `make oracle`, затем
`dotnet tools/oracle/bin/Release/net10.0/oracle.dll check <file.siq>`.

## Ссылки

- Claude Code, MCP: https://code.claude.com/docs/en/mcp
- OpenCode, MCP: https://opencode.ai/docs/mcp-servers/
- Codex, MCP: https://developers.openai.com/codex/extend/mcp
- Gemini CLI, MCP: https://github.com/google-gemini/gemini-cli/blob/main/docs/tools/mcp-server.md
- MCP, спецификация: https://modelcontextprotocol.io/specification/2026-07-28
- Факты об агентах и ACP в этом репозитории: [research/agents.md](../research/agents.md)
