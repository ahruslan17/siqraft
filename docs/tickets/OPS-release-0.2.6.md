# OPS-release-0.2.6 — проверить CI на main и выпустить 0.2.6 (первый релиз с macOS)

Владелец: «давай сделаем вольем во все пайплайны чтобы появилась сборка и загрузилась на итч»
(релиз 0.2.6 с неподписанной сборкой macOS, публикация как Latest, сборки на itch).
Репо ahruslan17/siqraft, чекаут /home/ruslan/personal/siqraft, ветка main. Работа прямо в чекауте (без worktree).
Mac-джобы уже в ci.yml / release.yml / itch.yml (MAC02–MAC04); в release-пайплайне они запускаются впервые.

## Шаг 1. CI на текущем main (HEAD, не старее 85dbdee)
- `gh run list --branch main --workflow ci.yml -L 5`; дождаться завершения run'а на HEAD main
  (если run'а на HEAD нет — `gh workflow run ci.yml --ref main` и дождаться).
- Должны быть зелёными ВСЕ джобы: ubuntu, windows, macos-latest (arm64), macos-15-intel.
- Если красная хоть одна — **СТОП**: ничего не бампать и не тегать. Сохранить
  `gh run view <id> --log-failed` в `Artifacts/REL-0.2.6/ci-failed.log`, в отчёте — список упавших тестов/шагов.
  Чинить в этом тикете НЕ надо. Исключение: явный инфраструктурный сбой (apt 403 на packages.microsoft.com,
  сетевой таймаут раннера) — один `gh run rerun <id> --failed`, в отчёте отметить.

## Шаг 2 (только если шаг 1 зелёный). Bump + changelog
- Версия 0.2.5 → 0.2.6 во всех package.json (корень, apps/*, packages/*, включая зависимости `@siqraft/*`)
  и lock-файле — так же, как бамп 0.2.5 (`git show 5fb2492 --stat` как образец).
- В CHANGELOG.md сверху раздел (текст дословно, дата — сегодняшняя):

```
## 0.2.6 — <сегодняшняя дата>

- macOS: сборки для Apple Silicon (arm64) и Intel (x64) — dmg на GitHub, zip на itch.io. Приложение не подписано
  Apple, поэтому при первом запуске macOS его заблокирует — как открыть, описано в README.
- macOS: меню приложения, открытие .siq двойным кликом и через «Открыть с помощью»; после закрытия последнего окна
  приложение остаётся в доке, как принято на Mac.
- Агент: связь с редактором больше не ломается при длинном пути к домашней папке.
```
- `make fmt-check` и `VITEST_MAX_WORKERS=4 make check` локально зелёные; коммит `release: 0.2.6` в main, `git push origin main`.
- Дождаться CI на этом коммите (все 4 ОС-джобы зелёные). Красный → стоп, как в шаге 1.

## Шаг 3. Тег и сборка
- `git tag v0.2.6 && git push origin v0.2.6`; дождаться run'а `release.yml` (все джобы зелёные: linux, windows,
  macos, macos-intel, publish/itch).
- Draft-релиз v0.2.6 содержит ассеты v0.2.5 (`gh release view v0.2.5` — сверить список) ПЛЮС 4 mac-файла:
  `Siqraft-0.2.6-arm64.dmg`, `Siqraft-0.2.6-x64.dmg`, `Siqraft-0.2.6-arm64-mac.zip`, `Siqraft-0.2.6-x64-mac.zip`;
  все они есть в SHA256SUMS.
- release.yml сам заливает на itch каналы linux, linux-deb, windows, mac, mac-intel — проверить, что все пять
  шагов зелёные и в логах butler видна версия 0.2.6 (или `butler status ruslan-akhmetzyanov/siqraft` в CI-логе).
  Если упало — в отчёт с логом (`Artifacts/REL-0.2.6/release-failed.log`), НЕ чинить и НЕ перезапускать вручную.
- Скачать ассеты в `Artifacts/REL-0.2.6/`, проверить SHA256SUMS (включая mac-файлы); smoke AppImage под Xvfb со
  своим user-data-dir (как `scripts/dist-smoke.sh`). Mac-сборки локально не запускать — их smoke = шаг
  `Packaged smoke (macOS …)` в release.yml, сослаться на него в отчёте.

## Шаг 4. Публикация
- `gh release edit v0.2.6 --draft=false --latest` с notes = раздел 0.2.6 из CHANGELOG.md.
- Отчёт: SHA коммита релиза, id CI/Release run'ов, ссылка на релиз, список ассетов, результат smoke
  (AppImage локально + mac smoke в CI), статус всех пяти itch-каналов.

## Ограничения
- Память хоста: ничего тяжёлого параллельно, `VITEST_MAX_WORKERS=4`, Playwright `--workers=1`, после — закрыть процессы.
- Не трогать процессы и данные владельца (запущенный Siqraft/opencode/electron, ~/.config/Siqraft,
  ~/.local/share/siqraft, ~/Documents, keyring).
- Ничего не делать с Boosty и Steam. Не трогать страницу itch (только butler из release.yml).
