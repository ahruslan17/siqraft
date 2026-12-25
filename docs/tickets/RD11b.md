# RD11b — редизайн: диалог настроек

Спека: `docs/redesign/spec.md` («Принципы», «Токены», «Правила для всех RD-тикетов»). Ветка `redesign`.
**Сначала проверь базу:** `git log --oneline -3` содержит `Merge SQ-RD11a`, иначе стоп.

Файлы: `settings/SettingsDialog.tsx`, `.module.css`, `SettingsDialog.test.tsx`, e2e. Другие диалоги не трогать.

## Что сделать
1. Оболочка — общая из RD11a (`ui.module.css` `.overlay` / `.dialog` / `.dialogTitle`), ширина 560px,
   `max-height: 85vh`, тело скроллится, шапка с заголовком и крестиком закреплена. Свои дубли оверлея/рамки удалить.
2. Секции (`settings-opencode`, `settings-custom`, `settings-websearch`, `settings-autosave`, `settings-credit`)
   — без карточек и рамок: заголовок 14/600, подсказка 13px `--text-dim`, между секциями hairline и 24px.
   Статус «Подключено» — 6px точка `--ok` + 13px `--text-dim` справа от заголовка, без плашки.
3. Поля ключей/URL — `.field` из RD03; кнопки — `btn`/`btnGhost`/`btnPrimary`; ошибки — строка 13px `--danger`;
   строка о хранении ключа — 12px `--muted`.
4. Нативный `<select>` модели по умолчанию заменить на `InlineSelect` (RD06), `aria-label` сохранить.
   Чекбоксы: 16px, `accent-color: var(--accent)`, текст справа (название 14px, подсказка 13px `--text-dim`).
5. Поведение и testid не менять. Тесты (юнит, e2e настроек), завязанные на `<select>`/классы, обновить;
   задетые e2e зелёные.

## Скриншоты
`e2e/rd11b-shots.spec.ts` по образцу `rd11a-shots.spec.ts`, фейковый агент — существующий.
`VITEST_MAX_WORKERS=4`, Playwright `--workers=1`, e2e — только задетые.

## Приёмка
- `make check` зелёный; задетые e2e зелёные.
- `Artifacts/RD11b/`: настройки без ключа (светлая и тёмная), с подключённым OpenCode/кастомной моделью и открытым
  выбором модели (светлая).
- Отчёт: дифф, что сделано не как в спеке.
