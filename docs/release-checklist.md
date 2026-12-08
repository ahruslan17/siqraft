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
3. Каналы `linux` и `windows` на странице проекта itch создаются автоматически
   первым `butler push`; при необходимости задайте их настройки в itch.io.
   Публикация обоих каналов включается одной парой `BUTLER_API_KEY` +
   `ITCH_TARGET`.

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

Сборка идёт в двух job'ах параллельно, публикация — в третьем.

Job `linux` (ubuntu-22.04): `npm ci` → `make check` → `make oracle-test` →
`npm run dist:linux` → `make e2e-desktop` → загрузка `.deb` и AppImage в
артефакты workflow.

Job `windows` (windows-latest): `npm ci` → `npm run check` (`make` на
windows-раннере нет) → `npm run dist:win` → смоук упакованного
`dist/win-unpacked/Siqraft.exe --smoke fixtures/si/test.siq` (verdict пишется в
файл `SIQRAFT_SMOKE_OUT`, потому что у GUI-процесса на Windows нет stdout) →
загрузка `Siqraft-Setup-<версия>.exe` в артефакты workflow.

Job `release` (после обоих): скачивает артефакты обеих платформ, считает
`SHA256SUMS` по всем файлам, создаёт **один** черновик GitHub Release с `.deb`,
AppImage, установщиком Windows и `SHA256SUMS`. Затем, если заданы
`BUTLER_API_KEY` и `ITCH_TARGET`, ставит butler и публикует:
`butler push dist/Siqraft-*.AppImage <ITCH_TARGET>:linux` и
`butler push dist/Siqraft-Setup-*.exe <ITCH_TARGET>:windows`, обе с
`--userversion <версия>`.

Черновик релиза на тег один: оба job'а только собирают пакеты, а публикует их
общий шаг, поэтому `SHA256SUMS` всегда покрывает обе платформы.

## Проверка черновика

1. Откройте черновик релиза в GitHub Releases. В нём есть
   `siqraft_<версия>_amd64.deb`, `Siqraft-<версия>.AppImage`,
   `Siqraft-Setup-<версия>.exe` и `SHA256SUMS` — контрольные суммы по файлам
   обеих платформ.
2. Скачайте файлы и сверьте контрольные суммы:

   ```sh
   sha256sum -c SHA256SUMS
   ```

   На Windows: `Get-FileHash .\Siqraft-Setup-<версия>.exe -Algorithm SHA256`.

3. Проверьте, что в черновике правильные тег и версия в именах файлов.

## Ручная проверка пакета

1. `.deb`: `sudo apt install ./siqraft_<версия>_amd64.deb` на Ubuntu 22.04 и
   24.04; приложение запускается, иконка и ассоциация `.siq` на месте, CLI
   `siqraft` доступен.
2. AppImage: `chmod +x Siqraft-<версия>.AppImage && ./Siqraft-<версия>.AppImage`
   (на Ubuntu 24.04 при необходимости — профиль AppArmor из README).
3. Windows 10/11: запустите `Siqraft-Setup-<версия>.exe`, пройдите SmartScreen
   («Подробнее» → «Выполнить в любом случае»: подписи нет), установите без прав
   администратора. Проверьте ярлыки, ассоциацию `.siq` (двойной щёлчок открывает
   пакет) и обёртку `%LOCALAPPDATA%\Programs\Siqraft\resources\bin\siqraft.cmd`
   (см. README, «CLI и MCP на Windows»).
4. Откройте тестовый `.siq` в приложении и в SIGame/SIGame Online: пакет
   открывается и играется без ошибок.

Автоматический смоук упакованного приложения на Windows гоняет CI
(`dist/win-unpacked/Siqraft.exe --smoke fixtures/si/test.siq`, ждёт
`SMOKE OK <url>`); он не заменяет проверку установщика и ассоциации вручную.

## Публикация

1. Опубликуйте черновик релиза (Release → Publish release).
2. Проверьте страницу проекта itch: сборки в каналах `linux` и `windows`,
   версия совпадает с тегом, скачивание и установка работают.
3. Если релиз нужно отозвать — удалите GitHub Release и тег, а версии на itch
   откатите через `butler status`/повторный `butler push` предыдущей сборки в
   оба канала.
