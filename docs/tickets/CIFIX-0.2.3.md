# CIFIX-0.2.3 — зелёный CI на main перед релизом 0.2.3

CI на main красный с X23–X25 (run 48433374745, ce6452e); свежий run на 02c58a1 (release: 0.2.3, с X26) —
48436109924. Посмотреть логи: `gh run view <id> --log-failed` (репо ahruslan17/siqraft). Тег v0.2.3 не ставим,
пока CI не зелёный на обеих ОС.

## Известные падения
1. Linux, `apps/web/e2e/answer-content.e2e.test.ts:184` — ENOENT
   `/home/runner/personal/siqraft/Artifacts/X18/oracle-check.json`: тест пишет артефакт по захардкоженному
   пути вне репозитория. Артефакты — только под `SIQRAFT_SHOTS=1` и по пути от корня репо (как в других
   shots-спеках); сама проверка oracle — через testInfo.outputPath / временный каталог.
2. Linux, `apps/web/e2e/chat-attachments.e2e.test.ts` (5 тестов) — после X25 отправка с вложением
   блокируется предупреждением `chat-image-warning`: фейковая модель не отмечена «понимает картинки».
   В тестах X24 включать флаг через `settings.setModelImageSupport` (или фикстуру настроек), отдельно
   оставить кейс «не отмечена → блок».
3. Linux, `apps/web/e2e/full-flow.e2e.test.ts:328` — `toHaveCount` получил 1 элемент; разобраться
   (вероятно баннер восстановления X20b / статус автосохранения X21 / предупреждение X25 попадает в
   локатор или меняет поток). Чинить причину, не ослаблять тест.
4. Windows, `apps/desktop/src/secret-store.test.ts` «falls back to an owner-only file…» —
   `expected 438 to be 448`: на Windows POSIX-права не применяются. Проверку mode 0600/0700 делать только
   не на win32 (на win32 — что файл есть и переживает новый store).
5. Всё, что дополнительно упадёт в run 48436109924 (X26: `chat-image-to-media`, `live.e2e`, мост 16 МиБ).

## Приёмка
- Локально последовательно: `VITEST_MAX_WORKERS=4 make check`, `make fmt-check`, весь web e2e
  `playwright test --project=e2e --workers=1`, oracle-спеки если dotnet есть.
- Коммиты на ветке; пуш в main и ожидание CI — делаю я после ревью.

## Ограничения
Память: ничего параллельно, `VITEST_MAX_WORKERS=4`, Playwright `--workers=1`, после — закрыть процессы.
node_modules — жёсткие ссылки. Не трогать процессы и данные владельца (Siqraft, ~/.config/Siqraft,
~/.local/share/siqraft, ~/Documents, keyring).
