# CI1 — ci.yml: бинарь OpenCode перед make check

GitHub CI красный с SQ-A03: на ubuntu-latest и windows-latest
`packages/server/src/agents/contract.test.ts:59` бросает «OpenCode contract tests require the pinned binary
in CI (run fetch-opencode.mjs or set SIQRAFT_OPENCODE_BIN)». В `release.yml` binary уже кэшируется
(`actions/cache` по `apps/desktop/opencode.lock.json`), в `ci.yml` — нет.

## Что сделать
- В job `check` (обе ОС) до шагов Check: тот же `actions/cache` для `~/.cache/siqraft/opencode`, что в
  release.yml, и `npm run fetch:opencode -w @siqraft/desktop` (или то, что реально нужно тесту, чтобы
  найти бинарь — проверь по `contract.test.ts`, как он ищет путь; при необходимости выставить
  `SIQRAFT_OPENCODE_BIN` в env шага).
- Тест не ослаблять: при `CI=true` он должен по-прежнему требовать бинарь.
- Добавить `workflow_dispatch:` в `on:` ci.yml (нужно для ручных прогонов на ветках).

## Scope
Только `.github/workflows/ci.yml`.

## Приёмка
Локально: воспроизвести шаги job'а на Linux (`CI=true`, чистый кэш `~/.cache/siqraft/opencode` в temp HOME
или через переменную, fetch, `make check`) — `contract.test.ts` проходит. Проверка на GitHub будет после
merge отдельным прогоном. Отчёт: как тест находит бинарь и что добавлено в workflow.
