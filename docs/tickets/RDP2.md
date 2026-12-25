# RDP2 — полировка редизайна: свёрнутый чат, мелочи панелей, удаление legacy-токенов

Список: `docs/redesign/polish-list.md` (пункты RD12a, RD12c, RD13b, «Свёрнутый чат», «legacy-алиасы»). Ветка
`redesign`. **Сначала проверь базу:** `git log --oneline -3` содержит `Merge SQ-RDP1`, иначе стоп.

## Что сделать
1. **Свёрнутый чат** (`ChatPanel.tsx`, `.rail` / `.railLabel`): вертикальный рейл с надписью «ЧАТ» убрать. Когда
   чат свёрнут, колонки нет вообще, а в шапке приложения справа перед «…» появляется `iconBtn` 28px с иконкой чата
   (`title` «Агент», testid прежней кнопки разворота сохранить). Клик разворачивает панель, как сейчас.
2. **История** (`history/HistoryPanel.module.css`): строки, относящиеся к выбранному узлу, подсвечивать
   `--surface-hover` вместо `--selection`.
3. **Стартовый экран** (`components/EmptyState.module.css`): знак приложения выровнять по левому краю колонки,
   как текст.
4. **Свойства пакета** (`editor/StructureEditor.module.css`): колонка подписей 180px, чтобы «Ограничение по
   возрасту» помещалось в одну строку.
5. **Legacy-токены:** в `styles/tokens.css` удалить блок «legacy aliases» (`--panel*`, `--border`,
   `--border-strong`, `--*-soft`, `--agent*`) в светлой и тёмной теме. Все оставшиеся использования
   (`App.module.css`, `ChatPanel.module.css`, `NodeEditorPlaceholder.module.css`, `QuestionEditor.module.css`,
   `TreePanel.module.css` и что найдёт `grep -rn "var(--panel\|var(--border)\|var(--border-strong\|-soft)\|var(--agent"`)
   заменить на новые токены по таблице из того же блока. После — grep пустой.

## Скриншоты
Через существующие shots-спеки: главный экран со свёрнутым чатом (светлая и тёмная), история (`rd12a`), стартовый
экран (`rd12c`), свойства пакета (`rd13b`). `VITEST_MAX_WORKERS=4`, Playwright `--workers=1`, e2e — только
задетые (чат, история, стартовый экран, структура).

## Приёмка
- `make check` и `fmt:check` зелёные; задетые e2e зелёные; grep legacy-токенов пустой.
- `Artifacts/RDP2/`: кадры из раздела «Скриншоты».
- Отчёт: дифф.
