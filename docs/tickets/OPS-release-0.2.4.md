# OPS-release-0.2.4 — проверить CI на main и выпустить 0.2.4

Владелец: «даю добро делайте» (релиз 0.2.4 с плашкой «Сделано в Siqraft», публикация как Latest).
Репо ahruslan17/siqraft, чекаут /home/ruslan/personal/siqraft, ветка main. Работа прямо в чекауте (без worktree).

## Шаг 1. CI на текущем main (be2c29c или новее)
- `gh run list --branch main --workflow ci.yml -L 5`; дождаться завершения run'а на HEAD main
  (если run'а на HEAD нет — `gh workflow run ci.yml --ref main` и дождаться).
- Если CI красный хоть на одной ОС — **СТОП**: ничего не бампать и не тегать. Сохранить
  `gh run view <id> --log-failed` в `Artifacts/REL-0.2.4/ci-failed.log`, в отчёте — список упавших тестов/шагов.
  Чинить в этом тикете НЕ надо.

## Шаг 2 (только если шаг 1 зелёный). Bump + changelog
- Версия 0.2.3 → 0.2.4 во всех package.json (корень, apps/*, packages/*) и lock-файле — так же, как делался
  бамп 0.2.3 (`git show 02c58a1 --stat` как образец).
- В CHANGELOG.md сверху раздел (текст дословно):

```
## 0.2.4 — <сегодняшняя дата>

- «Сделано в Siqraft»: на стартовом экране пака — короткая строка о редакторе со ссылками на GitHub,
  itch.io и Boosty. Добавляется в новые пакеты и в открытые чужие при первой правке; не трогает название,
  авторов, логотип и вопросы. Отключается галочкой в свойствах пакета или для всех пакетов в настройках.
- Совместимость с SIGame: исправлено пропадание комментария пакета (`<info>`) в SIGame/SIQuester у пакетов
  с глобальными авторами.
- README: таблица сценариев использования с GIF-демо.
```
- `make fmt-check` и `VITEST_MAX_WORKERS=4 make check` локально зелёные; коммит `release: 0.2.4` в main, `git push origin main`.
- Дождаться CI на этом коммите (обе ОС зелёные). Красный → стоп, как в шаге 1.

## Шаг 3. Тег и сборка
- `git tag v0.2.4 && git push origin v0.2.4`; дождаться run'а `release.yml` (зелёный).
- Draft-релиз v0.2.4 содержит те же типы ассетов, что v0.2.3 (`gh release view v0.2.3` — сверить список).
- Скачать ассеты в `Artifacts/REL-0.2.4/`, проверить SHA256SUMS; smoke AppImage под Xvfb со своим
  user-data-dir (как `scripts/dist-smoke.sh`).

## Шаг 4. Публикация
- `gh release edit v0.2.4 --draft=false --latest` с notes = раздел 0.2.4 из CHANGELOG.md.
- Отчёт: SHA коммита релиза, id CI/Release run'ов, ссылка на релиз, список ассетов, результат smoke.

## Ограничения
- Память хоста: ничего тяжёлого параллельно, `VITEST_MAX_WORKERS=4`, Playwright `--workers=1`, после — закрыть процессы.
- Не трогать процессы и данные владельца (запущенный Siqraft/opencode/electron, ~/.config/Siqraft,
  ~/.local/share/siqraft, ~/Documents, keyring).
- Ничего не делать с itch (butler) и Boosty.
