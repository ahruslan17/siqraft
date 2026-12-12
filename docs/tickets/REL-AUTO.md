# REL-AUTO — release.yml сам публикует релиз как Latest

Владелец согласен: тег = выпуск, без ручного `gh release edit`.
Файлы: `.github/workflows/release.yml`, `docs/release-checklist.md`. Больше ничего.

## Правка
1. В job `release` ПОСЛЕДНИМ шагом (после всех `Publish to itch (...)`) добавить шаг `Publish release`:
   - вырезать из `CHANGELOG.md` тело раздела `## <версия без v> — ...` до следующего `## ` (без заголовка) во временный файл;
     если раздела нет — шаг падает с понятной ошибкой (релиз остаётся draft);
   - `gh release edit "$TAG" --draft=false --latest --notes-file <файл>` с `GH_TOKEN: ${{ github.token }}`.
   Шаг `Create draft release` не трогать: draft создаётся как сейчас, публикуется только если все предыдущие
   шаги job'а зелёные (INV-R2 сохраняется — job `release` уже `needs` все сборки).
2. Обновить комментарий в шапке release.yml (draft → публикуется автоматически в конце job'а `release`).
3. `docs/release-checklist.md`: убрать ручную публикацию, если она там описана; одна строка, что релиз
   публикуется сам как Latest с текстом из CHANGELOG.

## Приёмка
- Извлечение раздела проверено локально на текущем CHANGELOG.md для 0.2.7 и 0.2.6 (вывод в отчёте).
- `actionlint .github/workflows/release.yml` (если есть) или `python3 -c 'import yaml,sys; yaml.safe_load(open(...))'` — без ошибок; `make fmt-check` зелёный.
- Ничего не запускать на GitHub, не ставить тегов. Отчёт: дифф.
