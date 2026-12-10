# R-ORACLE-INFO-FIX — разделитель между `</global>` и `<info>` в писателе

Полная спецификация — `docs/research/oracle-info.md` §4 «R-ORACLE-INFO-FIX» (проблема, scope, изменение, приёмка,
риск). Делать ровно её; дефект №2 (script-step) и `pack4-07` не трогать.

Почему срочно: плашка «Сделано в Siqraft» (R-CREDIT) живёт в `info/comments`; у пака с global-авторами без медиа
настоящий SIGame теряет `info` целиком — плашку и авторов не увидит никто.

Проверки: `make oracle`, `make oracle-test`, `make fmt-check`, точечно vitest `--maxWorkers=4` (в т.ч.
`SIQRAFT_ORACLE=1` для `packages/core/src/compat/package.oracle.test.ts`). Без Electron/Playwright.
Не трогать процессы и данные владельца (установленный Siqraft, его `.siq`).
