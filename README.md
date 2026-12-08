# Siqraft

[![CI](https://github.com/ahruslan17/siqraft/actions/workflows/ci.yml/badge.svg)](https://github.com/ahruslan17/siqraft/actions/workflows/ci.yml)

Редактор пакетов вопросов для SIGame (`.siq`) с ИИ-агентом в чате.

- Собирайте пакет руками или поручайте агенту: «сделай тему на 5 вопросов», «проверь ответы».
- Подключайте своего агента: Claude Code, OpenCode, Gemini CLI и другие с поддержкой ACP.
  Подписка или API-ключ — как настроен ваш агент.
- CLI и MCP-сервер: агент в терминале собирает пакеты без интерфейса.
- Браузерный интерфейс; приложения для Linux (Ubuntu) и Windows.

Статус: проектирование. Документы: [спецификация](docs/spec.md),
[архитектура](docs/architecture.md), [инварианты](docs/invariants.md), [план](docs/plan.md).

Siqraft — независимый проект, не связанный с авторами SIGame и SIQuester.
Совместимость с форматом проверяется эталонной библиотекой SIPackages (MIT).

## Установка на Linux (Ubuntu 22.04 / 24.04)

Собираются два пакета: `.deb` и AppImage. Оба ставят приложение `Siqraft`, иконки,
ассоциацию `.siq` (MIME `application/x-siq`) и CLI `siqraft`
(`siqraft mcp --file package.siq`, `siqraft serve`).

### `.deb`

```sh
sudo apt install ./siqraft_<версия>_amd64.deb
```

Пакет кладёт приложение в `/opt/Siqraft`, ярлык — в `/usr/share/applications`,
иконки — в `/usr/share/icons/hicolor`, описание MIME-типа — в
`/usr/share/mime/packages`. Post-install script ставит профиль AppArmor (Ubuntu 24.04)
и, если в системе нет непривилегированных user namespaces, включает SUID на
`chrome-sandbox`; CLI доступен как `/usr/bin/siqraft`.

Зависимости: `libgtk-3-0`, `libnss3`, `libxss1`, `libasound2` (или `libasound2t64`).

### AppImage

```sh
chmod +x Siqraft-<версия>.AppImage
./Siqraft-<версия>.AppImage
```

AppImage требует FUSE: на Ubuntu 24.04 — `sudo apt install libfuse2t64`, на
Ubuntu 22.04 — `libfuse2`. Без FUSE AppImage можно распаковать и запустить:

```sh
./Siqraft-<версия>.AppImage --appimage-extract-and-run
```

На Ubuntu 24.04 AppArmor ограничивает непривилегированные user namespaces, и песочница
Chromium внутри AppImage не стартует. Штатное решение — профиль AppArmor: готовый
шаблон лежит в `apps/desktop/build/linux/siqraft.apparmor` (и в
`resources/siqraft.apparmor` внутри пакета). Скопируйте файл, поправьте путь к
AppImage и перезагрузите профиль:

```sh
sudo install -Dm644 siqraft.apparmor /etc/apparmor.d/siqraft
sudo apparmor_parser -r /etc/apparmor.d/siqraft
```

Запуск с `--no-sandbox` остаётся крайним средством: по умолчанию приложение песочницу
не отключает, а AppRun добавляет флаг сам, только если user namespaces недоступны.

### Сборка пакетов

```sh
npm ci
npm run dist:linux        # или make dist-linux
```

Результат — `dist/siqraft_<версия>_amd64.deb` и `dist/Siqraft-<версия>.AppImage`.
Иконки (16–512 px) генерируются из `design/icon.svg`, приложение собирается из
`apps/web/dist` и `packages/*/dist`; версия берётся из корневого `package.json`.

## Установка на Windows (10/11)

Установщик `Siqraft-Setup-<версия>.exe` (NSIS) ставит приложение в профиль
пользователя, по умолчанию в `%LOCALAPPDATA%\Programs\Siqraft`, и не требует прав
администратора. Он создаёт ярлыки в меню «Пуск» и на рабочем столе, регистрирует
ассоциацию `.siq` (двойной щёлчок открывает пакет в Siqraft) и добавляет
деинсталлятор в «Параметры» → «Приложения».

Подписи кода нет, поэтому SmartScreen при первом запуске показывает
предупреждение «Windows защитила ваш компьютер». Нажмите «Подробнее» →
«Выполнить в любом случае». Скачивайте установщик только из официальных сборок
GitHub Releases и сверяйте `sha256` с опубликованной контрольной суммой.

Тихая установка:

```powershell
.\Siqraft-Setup-<версия>.exe /S
```

Данные приложения и сессии агента лежат в `%LOCALAPPDATA%\Siqraft`.

### CLI и MCP на Windows

В пакет входит обёртка `resources\bin\siqraft.cmd`: она запускает `Siqraft.exe`
в режиме Node (`ELECTRON_RUN_AS_NODE=1`) и тот же CLI, что и `packages/cli`.

```powershell
& "$env:LOCALAPPDATA\Programs\Siqraft\resources\bin\siqraft.cmd" mcp --file C:\packages\my.siq
```

MCP-клиенты, которые запускают сервер командой без shell, указывают путь к этому
`.cmd`; примеры конфигураций — в [docs/agents/headless.md](docs/agents/headless.md).

### Сборка установщика

```sh
npm ci
npm run dist:win        # Siqraft-Setup-<версия>.exe в dist/
```

На Linux electron-builder собирает NSIS-установщик через wine: `wine` и `wine64`
должны быть в `PATH`. Без wine остаётся только распакованное приложение для
проверки:

```sh
node apps/desktop/scripts/dist.mjs --win --dir   # dist/win-unpacked/Siqraft.exe
```

Команда `--dir` рассчитана на уже собранный `build/app` (`npm run build`,
`npm run icons`, `npm run pack:app` в `apps/desktop`). Если wine нет на хосте,
полный `.exe` собирается в CI на Windows-раннере (W03).

