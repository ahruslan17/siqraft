# Чек-лист релиза

Шаги владельца проекта. Сам релиз собирает workflow
[`.github/workflows/release.yml`](../.github/workflows/release.yml) по тегу `vX.Y.Z`
(INV-R1, INV-R2).

## Один раз перед первым релизом

1. Секрет репозитория `BUTLER_API_KEY` — ключ butler из itch.io
   (Account settings → API keys). Без него шаг публикации в itch пропускается
   с предупреждением, остальной релиз собирается.
2. Переменная репозитория `ITCH_TARGET` — проект itch в виде `<user>/<game>`
   (то, что стоит в URL страницы проекта).
3. Канал `linux` на странице проекта itch создаётся автоматически первым
   `butler push`; при необходимости задайте его настройки в itch.io.

## Выпуск версии

1. Убедитесь, что `main` зелёный в CI.
2. Поднимите версию в корневом `package.json` — её берёт electron-builder для
   имён пакетов. Версия должна совпадать с тегом без префикса `v`.
3. Закоммитьте бамп (`chore: release vX.Y.Z`) и влейте в `main`.
4. Поставьте аннотированный тег на этот коммит и запушьте его:

   ```sh
   git tag -a vX.Y.Z -m "Siqraft vX.Y.Z"
   git push origin vX.Y.Z
   ```

   Пуш тега запускает `Release`. Если тег не совпадает с версией в
   `package.json`, workflow падает на первом шаге.
5. `workflow_dispatch` запускайте только с ref, указывающего на коммит тега
   (или заполните вход `tag` тем же тегом): сборка идёт из выбранного ref,
   а не из тега.

## Что делает workflow

Job `linux` (ubuntu-22.04) по порядку: `npm ci` → `make check` →
`make oracle-test` → `npm run dist:linux` → `make e2e-desktop` →
`SHA256SUMS` → черновик GitHub Release с `.deb`, AppImage и `SHA256SUMS` →
`butler push dist/Siqraft-*.AppImage <ITCH_TARGET>:linux --userversion <версия>`,
если заданы `BUTLER_API_KEY` и `ITCH_TARGET`.

## Проверка черновика

1. Откройте черновик релиза в GitHub Releases. В нём есть
   `siqraft_<версия>_amd64.deb`, `Siqraft-<версия>.AppImage` и `SHA256SUMS`.
2. Скачайте файлы и сверьте контрольные суммы:

   ```sh
   sha256sum -c SHA256SUMS
   ```

3. Проверьте, что в черновике правильные тег и версия в именах файлов.

## Ручная проверка пакета

1. `.deb`: `sudo apt install ./siqraft_<версия>_amd64.deb` на Ubuntu 22.04 и
   24.04; приложение запускается, иконка и ассоциация `.siq` на месте, CLI
   `siqraft` доступен.
2. AppImage: `chmod +x Siqraft-<версия>.AppImage && ./Siqraft-<версия>.AppImage`
   (на Ubuntu 24.04 при необходимости — профиль AppArmor из README).
3. Откройте тестовый `.siq` в приложении и в SIGame/SIGame Online: пакет
   открывается и играется без ошибок.

## Публикация

1. Опубликуйте черновик релиза (Release → Publish release).
2. Проверьте страницу проекта itch: сборка в канале `linux`, версия совпадает
   с тегом, скачивание и установка работают.
3. Если релиз нужно отозвать — удалите GitHub Release и тег, а версию на itch
   откатите через `butler status`/повторный `butler push` предыдущей сборки.
