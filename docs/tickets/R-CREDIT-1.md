# R-CREDIT-1 — ядро плашки «Сделано в Siqraft»

Спецификация — `docs/research/pack-credit.md`: §4 (правила), §5 «Операция и модель», §7 «R-CREDIT-1» (файлы
и приёмка) и **§9 «Решение владельца»** — текст блока из §9 (две строки, без `https://`), не из §4.

Scope: `packages/core/src/credit.ts`, `credit.test.ts`, `packages/core/src/ops/package/package.ts` (+ тест),
`packages/core/src/index.ts`, `packages/core/src/compat/package.oracle.test.ts`, при необходимости
MCP/CLI-паритетные тесты. Не трогать `apps/`, `packages/server/`.

Приёмка — §7 R-CREDIT-1, с текстом из §9. Тесты: vitest `--maxWorkers=4`; oracle dump + play на пакете с
плашкой зелёные. `make fmt-check` зелёный.
Не трогать процессы и данные владельца (установленный Siqraft, его `.siq`, `~/.config/Siqraft`).
