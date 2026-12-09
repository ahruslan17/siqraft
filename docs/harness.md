# Встроенный агент: OpenCode под капотом

Решение владельца: в приложении нет выбора агента. Встроен один харнесс — OpenCode —
с готовым набором скиллов. Пользователь только подключает модель: **любой
OpenAI-совместимый API** (base URL + ключ) и/или **подписку OpenCode** (Go, Console
Models). Оба варианта обязательны. Веб-поиск обязателен. Агент работает в Desktop и
`siqraft serve`; в Web-режиме агента нет.

Факты и источники — `docs/research/opencode-embed.md` (R-OC, разделы 1–8).
Инструменты агента — реестр команд CLI v2 (`docs/cli.md`) как MCP.

## Устройство

```
Siqraft server
 └─ AgentManager ── spawn <resources>/opencode/opencode acp   (фиксированная версия v2)
      env: HOME, XDG_CONFIG_HOME, XDG_DATA_HOME, XDG_CACHE_HOME, XDG_STATE_HOME,
           OPENCODE_CONFIG_DIR → <appData>/agent/…   (изоляция, R-OC §2)
           OPENCODE_DISABLE_AUTOUPDATE=1, OPENCODE_DISABLE_MODELS_FETCH=1, …
           OPENCODE_API_KEY      ← ключ OpenCode из хранилища секретов
           SIQRAFT_PROVIDER_KEY  ← ключ своего API из хранилища секретов
      config: <appData>/agent/config/opencode.jsonc — генерирует Siqraft
      ACP session/new { cwd: <appData>/sessions/<id>, mcpServers: [siqraft live] }
```

- **Бинарник** вшит в установщик (`extraResources`), версия и sha256 зафиксированы
  в репозитории; Windows `.exe` вендора не модифицируется. LICENSE OpenCode — в
  third-party notices. Продукт не называется OpenCode.
- **Изоляция:** ни одного чтения `~/.config/opencode`, `~/.local/share/opencode`,
  `~/.agents`, проектных `AGENTS.md` пользователя (INV-H2).
- **Конфиг** (генерирует server при каждом старте агента):
  - агент `siqraft` = `default_agent`, свой `system` (роль: редактор пакетов SIGame,
    рабочий процесс из `guide`), built-in `init/review/goal` скрыты;
  - инструменты: файловые и shell выключены тремя слоями (`plugins: ["-opencode.tool.*"]`,
    `permissions`, `policies`); остаются MCP `siqraft`, `webfetch`, `websearch`, `skill` (INV-H1);
  - `websearch.provider: "exa"` (keyless) или выключен настройкой; при включённом hosted
    search в workspace OpenCode — он;
  - свой провайдер: `@opencode/ai/providers/openai-compatible`, `settings.baseURL`,
    `env: ["SIQRAFT_PROVIDER_KEY"]`, `models` — из `GET {baseURL}/models` при сохранении
    настроек (OpenCode сам их не опрашивает);
  - подписка OpenCode отдельного блока не требует: провайдеры `opencode` и `opencode-go`
    появляются сами при `OPENCODE_API_KEY`.
- **Скиллы:** SKILL.md в `<resources>/agent/skills`, копируются в изолированный
  `<configDir>/skills`. Набор: собрать пакет с нуля, сгенерировать тему, проверить факты
  (с поиском), найти дубли, выровнять сложность, импорт из текста, медиа из веба.
  Каждый скилл ссылается на команды CLI v2 и заканчивается `validate`.

## Подключение модели (настройки)

| Вариант | Что вводит пользователь | Проверка при сохранении |
| --- | --- | --- |
| Подписка OpenCode | ключ `oc_sk_…` (ссылка: Console → Account → Personal API keys) | `GET https://opencode.ai/inference/v1/models` и `/inference/go/v1/models` с ключом |
| Свой API | base URL, ключ (может быть пустым для локальных), модель из списка | `GET {baseURL}/models` |

Можно подключить оба. Модель выбирается в шапке чата из `configOptions` сессии
(группы «OpenCode Go», «OpenCode», «Свой API») и переключается
`session/set_config_option` без перезапуска. Выбранная модель запоминается в настройках
(`agent.selectedModel`) и применяется при следующем `session/new`, если агент всё ещё
предлагает её. Смена ключей → перезапуск процесса агента.
Ошибки лимитов (`go-limit`, `free-limit`, `EntitlementError`) показываются человеческим
текстом.

Вход в браузере (device flow через PTY) — после MVP (H08); `session/authenticate` в
OpenCode — no-op, на него не опираемся.

## Секреты

- Desktop: ключи шифруются Electron `safeStorage` (Linux keyring / Windows DPAPI) и
  лежат в `<appData>/secrets` (`<name>.bin`). Если настоящего keyring нет (Linux
  `basic_text`/`unknown`, нет DBus/gnome-keyring, AppImage вне сессии), ключ пишется в
  файл `<appData>/secrets/<name>.key` с правами `0600` в каталоге `0700` — доступ только
  у владельца; экран «Подключение модели» говорит, где именно лежит ключ. Когда keyring
  появляется позже, следующая запись переносит значение в keyring и удаляет файл.
- `siqraft serve`: ключи из env (`SIQRAFT_OPENCODE_API_KEY`, `SIQRAFT_PROVIDER_KEY`) или
  введённые в UI — только в памяти процесса.
- Ключ передаётся агенту только через env дочернего процесса; не пишется в конфиг,
  логи, `.siq`, отчёты об ошибках (INV-A1 новая редакция).

## Инварианты

| № | Инвариант | Проверка |
| --- | --- | --- |
| INV-A1 (новая) | Ключи хранятся только в хранилище секретов ОС, а при его отсутствии — в файле с правами 0600 в папке приложения (или в памяти в `serve`), передаются агенту только через env; не попадают в конфиг, логи, `.siq`, артефакты | тест: grep конфигов/логов после сессии с фейковыми ключами |
| INV-H1 | Агент видит только MCP `siqraft`, `webfetch`, `websearch`, `skill`; shell и файловых инструментов нет | контрактный тест на вшитой версии |
| INV-H2 | Агент не читает и не пишет пользовательские каталоги OpenCode | тест: `opencode debug paths` + mtime пользовательских каталогов |
| INV-H3 | Вшитый бинарник совпадает с зафиксированным sha256; при несовпадении агент не стартует | тест упаковки |

## Тикеты

| № | Тикет | Зависит | Параллельно |
| --- | --- | --- | --- |
| H01 | Вшить бинарник: скрипт загрузки фиксированной версии + sha256, `extraResources` linux/win, notices, проверка в `dist-smoke` | — | K*, H02 |
| H02 | Настройки и секреты: хранилище (safeStorage / память), RPC настроек, проверка ключей и `/models` | — | K*, H01 |
| H03 | Запуск: единственный профиль, изолированное окружение, генерация конфига, контрактные тесты INV-H1/H2/H3 | H01, H02 | K* |
| H04 | UI: экран «Подключение модели», выбор модели в шапке чата, ошибки лимитов; удалить выбор агента | H03 | — |
| H05 | Скиллы и системный промпт на командах CLI v2 | K07, H03 | — |
| H06 | e2e: упакованное приложение + вшитый OpenCode + фейковый OpenAI-совместимый сервер со скриптованными tool calls; тема создана, ход откатывается | H04, H05 | — |
| H07 | Живая приёмка на реальной модели (свой API и Go): сценарии скиллов, отчёт | H06 | — |
| H08 | Вход в OpenCode через браузер (device flow, PTY) | после MVP | — |
