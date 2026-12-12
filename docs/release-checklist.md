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
3. Каналы `linux`, `linux-deb`, `windows`, `mac` и `mac-intel` на странице
   проекта itch создаются автоматически первым `butler push`; при необходимости
   задайте их настройки в itch.io. Все каналы включаются одной парой
   `BUTLER_API_KEY` + `ITCH_TARGET`.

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

Сборка идёт в четырёх job'ах параллельно, публикация — в пятом.

Job `linux` (ubuntu-22.04): `npm ci` → `make check` → `make oracle-test` →
`npm run dist:linux` → `make e2e-desktop` → загрузка `.deb` и AppImage в
артефакты workflow.

Job `windows` (windows-latest): `npm ci` → `npm run check` (`make` на
windows-раннере нет) → `npm run dist:win` → смоук упакованного
`dist/win-unpacked/Siqraft.exe --smoke fixtures/si/test.siq` (verdict пишется в
файл `SIQRAFT_SMOKE_OUT`, потому что у GUI-процесса на Windows нет stdout) →
загрузка `Siqraft-Setup-<версия>.exe` в артефакты workflow.

Job `macos` (macos-latest, arm64): `npm ci` → `npm run check` с
`TMPDIR=/private/tmp` (короткий временный каталог: путь unix-сокета моста агента
не влезает в лимит macOS) → `npm run dist:mac` → смоук
`bash scripts/mac-smoke.sh dist/mac-arm64/Siqraft.app fixtures/si/test.siq` →
загрузка `Siqraft-<версия>-arm64.dmg` и `Siqraft-<версия>-arm64-mac.zip` в
артефакты workflow. Пакеты подписаны ad-hoc, без Developer ID и нотаризации.

Job `macos-intel` (macos-15-intel, x64): `npm ci` → `npm run typecheck` → сборка
`npm run dist:mac --workspace @siqraft/desktop -- --x64` (OpenCode под x64
скачивается заранее) → смоук `dist/mac/Siqraft.app` → загрузка
`Siqraft-<версия>-x64.dmg` и `Siqraft-<версия>-x64-mac.zip`.

Job `release` (после всех четырёх): скачивает артефакты всех job'ов, считает
`SHA256SUMS` по всем файлам, создаёт **один** черновик GitHub Release с `.deb`,
AppImage, установщиком Windows, четырьмя macOS-файлами (`.dmg` и `.zip` для
arm64 и x64) и `SHA256SUMS`. Затем, если заданы `BUTLER_API_KEY` и
`ITCH_TARGET`, ставит butler и публикует: `linux` ← AppImage, `linux-deb` ←
`.deb`, `windows` ← `Siqraft-Setup-*.exe`, `mac` ← `Siqraft-*-arm64-mac.zip`,
`mac-intel` ← `Siqraft-*-x64-mac.zip`, все с `--userversion <версия>`. Последним
шагом job публикует черновик как Latest с текстом раздела `CHANGELOG.md` для
этой версии.

Черновик релиза на тег один: job'ы только собирают пакеты, а публикует их общий
шаг, поэтому `SHA256SUMS` всегда покрывает все платформы и архитектуры.

## Проверка релиза

1. Откройте опубликованный релиз в GitHub Releases. В нём есть
   `siqraft_<версия>_amd64.deb`, `Siqraft-<версия>.AppImage`,
   `Siqraft-Setup-<версия>.exe`, `Siqraft-<версия>-arm64.dmg`,
   `Siqraft-<версия>-x64.dmg`, `Siqraft-<версия>-arm64-mac.zip`,
   `Siqraft-<версия>-x64-mac.zip` и `SHA256SUMS` — контрольные суммы по файлам
   всех платформ и архитектур.
2. Скачайте файлы и сверьте контрольные суммы:

   ```sh
   sha256sum -c SHA256SUMS
   ```

   На Windows: `Get-FileHash .\Siqraft-Setup-<версия>.exe -Algorithm SHA256`.

3. Проверьте, что в релизе правильные тег и версия в именах файлов.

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
4. macOS: `Siqraft-<версия>-arm64.dmg` на Apple Silicon и
   `Siqraft-<версия>-x64.dmg` на Intel (или `.zip` из каналов `mac`/`mac-intel`
   на itch.io). Gatekeeper предупреждает о неподписанном разработчике, «Всё
   равно открыть» запускает приложение, а доступ к связке ключей («Siqraft Safe
   Storage») выдаётся через «Всегда разрешать».
5. Откройте тестовый `.siq` в приложении и в SIGame/SIGame Online: пакет
   открывается и играется без ошибок.

Автоматический смоук упакованного приложения на Windows гоняет CI
(`dist/win-unpacked/Siqraft.exe --smoke fixtures/si/test.siq`, ждёт
`SMOKE OK <url>`); он не заменяет проверку установщика и ассоциации вручную.

## Публикация

Релиз публикуется сам: последний шаг job'а `release` снимает черновик
(`gh release edit --draft=false --latest`) и ставит метку Latest, а текстом
релиза становится раздел `CHANGELOG.md` для этой версии. Если раздела нет, шаг
падает с ошибкой, и релиз остаётся черновиком.

1. Проверьте страницу проекта itch: сборки в каналах `linux`, `linux-deb`,
   `windows`, `mac` и `mac-intel`, версия совпадает с тегом, скачивание и
   установка работают. В каналах macOS лежит `.zip`; `.dmg` публикуется только
   в GitHub Release.
3. Если релиз нужно отозвать — удалите GitHub Release и тег, а версии на itch
   откатите через `butler status`/повторный `butler push` предыдущей сборки во
   все каналы.
