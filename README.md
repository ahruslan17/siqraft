# Siqraft

[English](README.en.md)

[![CI](https://github.com/OWNER/siqraft/actions/workflows/ci.yml/badge.svg)](https://github.com/OWNER/siqraft/actions/workflows/ci.yml)

Редактор пакетов вопросов для SIGame (`.siq`) с ИИ-агентом в чате. Пакет можно
собирать руками или поручить рутину агенту: «сделай тему про Прагу на пять
вопросов», «проверь ответы», «найди дубли».

![Окно «О программе» с версией, лицензиями и путями данных](docs/about.png)

- Дерево раундов, тем и вопросов, редакторы содержимого и медиа.
- Валидатор формата и ограничений SIGame до сохранения.
- Чат с внешним агентом: Claude Code, OpenCode, Codex CLI, Gemini CLI и другие
  клиенты с поддержкой ACP.
- CLI и MCP-сервер: агент в терминале собирает пакет без интерфейса.
- Браузерный интерфейс; приложение для Linux (Ubuntu). Windows — позже.

Siqraft — независимый проект, не связанный с SIGame и SIQuester.

## Установка (Ubuntu)

Скачайте `.deb` или AppImage со [страницы релизов](https://github.com/OWNER/siqraft/releases).

- `.deb` ставится штатным `apt` или менеджером пакетов и добавляет ассоциацию `.siq`.
- AppImage не требует установки. На Ubuntu 24.04 для запуска нужен FUSE
  (`libfuse2t64`); если его нет, запускайте с `--appimage-extract-and-run`.
- Пакет открывается из меню «Файл → Открыть…», из файлового менеджера или
  двойным щелчком по `.siq`.

Сборка для Windows появится после первого релиза для Ubuntu.

## Агенты

Агент подключается из чата в приложении или из конфигурации своего CLI. Siqraft
не хранит и не читает ключи и подписки: авторизацию держит сам агент.

- Claude Code — `.mcp.json` в корне проекта.
- OpenCode — `opencode.json`.
- Codex CLI — `~/.codex/config.toml` или `.codex/config.toml`.
- Gemini CLI — `.gemini/settings.json` или `~/.gemini/settings.json`.

Готовые конфиги и требования к путям: [docs/agents/headless.md](docs/agents/headless.md).

## Headless

Сервер MCP работает по stdio и держит `.siq` в памяти до вызова `save`:

```sh
siqraft mcp --file /absolute/path/to/pack.siq
```

Флаг `--create` создаёт пустой пакет, если файла ещё нет. Инструменты `op_*`,
`get_tree`, `validate` и `save` доступны любому MCP-клиенту; подробности и
пример задания агенту — в [docs/agents/headless.md](docs/agents/headless.md).

## Совместимость с SIGame

Совместимость проверяется на трёх уровнях:

1. **Файл.** Пакет, записанный Siqraft, читает эталонная библиотека SIPackages
   (C#, MIT) без ошибок, а дамп совпадает с нашим.
2. **Игра.** Движок SIGame (`SIEngine` из того же репозитория) проходит пакет от
   первого вопроса до финала без ошибок.
3. **Живая игра.** Перед релизом владелец открывает эталонные пакеты в SIGame и
   SIGame Online по чек-листу.

Оракулы запускаются командами `make oracle` и `make oracle-play-smoke`. Формат
описан в [docs/format/](docs/format/), продуктовые ограничения — в
[docs/spec.md](docs/spec.md).

## Сборка из исходников

Нужны Node.js 22 и npm. Зависимости ставятся из корня репозитория.

```sh
npm ci
make check        # lint, tsc -b, depcruise, unit
make fmt-check
make licenses     # лицензии production-зависимостей
npm run dist:linux
```

`make licenses` пишет `apps/desktop/build/THIRD_PARTY_NOTICES.txt` и
`apps/web/public/third-party.txt`. Сборка падает, если лицензия зависимости
неизвестна или входит в список копилефт-лицензий.

Разработка: `make install`, `npm run dev -w @siqraft/desktop`. Локальный режим в
браузере: `npm run siqraft -- serve`.

## Лицензия

Siqraft распространяется по лицензии MIT, см. [LICENSE](LICENSE). Лицензии
сторонних компонентов перечислены в `apps/web/public/third-party.txt` и в окне
«О программе».
