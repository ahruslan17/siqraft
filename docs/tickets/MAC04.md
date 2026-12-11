# MAC04 — путь unix-сокета моста агента не должен превышать лимит ОС

План: `docs/tickets/MAC.md`. Найдено в MAC02 на macOS-раннере.

## Проблема
`bridgeEndpoint()` (`packages/server/src/agent-bridge/endpoint.ts`) кладёт сокет в
`<dataDir>/run/mcp-<16hex>.sock`. На macOS `sun_path` ограничен 104 байтами (Linux — 108), а `dataDir` =
`/Users/<имя>/Library/Application Support/siqraft` (~46 байт + имя пользователя). При длинном имени/HOME
путь не влезает, `bridge.start()` падает → агент не работает. Кроме того, в `--smoke` при ошибке открытия
файла `main.ts` (~стр. 294, `dialog.showErrorBox('Siqraft', 'Could not open …')`) показывает модальное
окно, и headless smoke висит вместо `SMOKE FAIL`.

## Что сделать
1. В `bridgeEndpoint` (POSIX): если `Buffer.byteLength(path)` > безопасного лимита (darwin 103, linux 107,
   прочие — 103) — запасной каталог `join(os.tmpdir(), 'siqraft-' + uid)`, если и он длинный —
   `/tmp/siqraft-<uid>`. Каталог: создать `0700`; если существует — проверить `lstat`: не симлинк,
   владелец = текущий uid, права без group/other, иначе ошибка с понятным текстом (каталог в общем /tmp).
   Если и запасной путь не влезает — ошибка с понятным текстом (не молчаливый сбой). Платформа, лимит,
   tmpdir и uid — инъецируемые для тестов. Тот, кто сейчас создаёт `<dataDir>/run` и удаляет сокет при
   закрытии, должен работать с фактическим каталогом из endpoint (проверь `bridge.ts`).
2. Windows (named pipe) — без изменений.
3. `main.ts`: в `--smoke` ни одного `dialog.showErrorBox` — ошибка открытия файла в smoke = `fatal()` →
   `SMOKE FAIL …`.
4. Тесты: короткий dataDir → путь как сейчас; длинный (darwin) → запасной каталог, длина ≤ лимита;
   существующий чужой/симлинк/открытый каталог → ошибка; win32 без изменений.

## Приёмка
- `make fmt-check`, `VITEST_MAX_WORKERS=4 make check` зелёные.
- `scripts/mac-smoke.sh` и ci.yml не трогать (обход с коротким TMPDIR там остаётся).

## Ограничения
- Scope: `packages/server/src/agent-bridge/**`, `apps/desktop/src/main.ts` (+ тесты рядом).
- Не трогать процессы и данные владельца.
