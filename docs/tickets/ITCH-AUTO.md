# ITCH-AUTO — заливка на itch.io из GitHub Actions

Владелец хочет автозалив на itch. `release.yml` уже умеет `butler push` (каналы `linux`, `windows`), но шаг
пропускается: нет секрета `BUTLER_API_KEY` (его заводит владелец сам, ключ через нас не идёт) и, возможно,
переменной `ITCH_TARGET`.

## Что сделать
1. `gh variable list -R ahruslan17/siqraft`: если `ITCH_TARGET` нет — `gh variable set ITCH_TARGET -b
   ruslan-akhmetzyanov/siqraft -R ahruslan17/siqraft`. Секреты не трогать и не читать.
2. Новый workflow `.github/workflows/itch.yml` — только `workflow_dispatch` с обязательным input `tag`:
   - скачать ассеты **уже опубликованного** релиза `gh release download <tag>` (AppImage, Setup-*.exe,
     SHA256SUMS), `sha256sum -c` — никакой пересборки, сам релиз не менять;
   - тот же закреплённый butler 15.32.0 с broth.itch.zone, что в release.yml; если нет секрета/переменной —
     внятная ошибка (здесь не warning: это ручной запуск ради заливки);
   - `butler push` в `${ITCH_TARGET}:linux` и `:windows` с `--userversion` = tag без `v`.
   - permissions: `contents: read`.
3. Общий код с release.yml не обязателен; если выносишь установку butler в composite action — не ломать
   release.yml.
4. В `docs/install.md` (или где описан релизный процесс) — 3 строки: какой секрет/переменная нужны, что
   теги льют на itch сами, как перезалить существующий релиз через itch.yml.

## Приёмка
- `actionlint` (если есть) или хотя бы `yamllint`/ручная проверка синтаксиса; `make fmt-check`.
- Коммит на ветке треда. Запускать itch.yml НЕ надо (секрета ещё нет) — запуск сделаю отдельно после
  того, как владелец заведёт ключ.
- В отчёте: результат шага 1 (была ли переменная).
