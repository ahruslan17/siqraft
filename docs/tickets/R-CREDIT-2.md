# R-CREDIT-2 — новые пакеты сразу с плашкой

Спецификация — `docs/research/pack-credit.md` §5 «Операция и модель» (создание), §7 «R-CREDIT-2», §9.
Зависит от R-CREDIT-1 (уже в main).

Scope и приёмка — как в §7 R-CREDIT-2. Глобальной настройки пока нет (это R-CREDIT-4): здесь пользовательские
пути создания просто передают `credit: true`.
Тесты: vitest `--maxWorkers=4`, Playwright `--workers=1`. `make fmt-check` зелёный.
Не трогать процессы и данные владельца.
