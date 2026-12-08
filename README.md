# Siqraft

[![CI](https://github.com/ahruslan17/siqraft/actions/workflows/ci.yml/badge.svg)](https://github.com/ahruslan17/siqraft/actions/workflows/ci.yml)

Редактор пакетов вопросов для SIGame (`.siq`) с ИИ-агентом в чате.

- Собирайте пакет руками или поручайте агенту: «сделай тему на 5 вопросов», «проверь ответы».
- Подключайте своего агента: Claude Code, OpenCode, Gemini CLI и другие с поддержкой ACP.
  Подписка или API-ключ — как настроен ваш агент.
- CLI и MCP-сервер: агент в терминале собирает пакеты без интерфейса.
- Браузерный интерфейс; приложения для Linux (Ubuntu) и Windows.

Статус: проектирование. Документы: [спецификация](docs/spec.md),
[архитектура](docs/architecture.md), [инварианты](docs/invariants.md), [план](docs/plan.md).

Siqraft — независимый проект, не связанный с авторами SIGame и SIQuester.
Совместимость с форматом проверяется эталонной библиотекой SIPackages (MIT).
