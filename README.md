# Siqraft

[English](README.en.md)

[![CI](https://github.com/ahruslan17/siqraft/actions/workflows/ci.yml/badge.svg)](https://github.com/ahruslan17/siqraft/actions/workflows/ci.yml)

Редактор пакетов вопросов для SIGame (`.siq`) с ИИ-агентом в чате. Пакет можно
собирать руками или поручить рутину агенту: «сделай тему про Прагу на пять
вопросов», «проверь ответы», «найди дубли».

![Главный экран: дерево пакета, редактор вопроса и чат с ходом агента](docs/screenshot-main.png)

- Дерево раундов, тем и вопросов, редакторы содержимого и медиа.
- Валидатор формата и ограничений SIGame до сохранения.
- Подключайте своего агента: Claude Code, OpenCode, Gemini CLI и другие с
  поддержкой ACP. Подписка или API-ключ — как настроен ваш агент.
- CLI и MCP-сервер: агент в терминале собирает пакеты без интерфейса.
- Браузерный интерфейс; приложения для Linux (Ubuntu) и Windows.

Siqraft — независимый проект, не связанный с авторами SIGame и SIQuester.
Совместимость с форматом проверяется эталонной библиотекой SIPackages (MIT).

## Установка на Linux (Ubuntu 22.04 / 24.04)

Собираются два пакета: `.deb` и AppImage. Оба ставят приложение `Siqraft`, иконки,
ассоциацию `.siq` (MIME `application/x-siq`), GUI `siqraft-desktop` и CLI `siqraft`
(`siqraft mcp --file package.siq`, `siqraft serve`).

### `.deb`

```sh
sudo apt install ./siqraft_<версия>_amd64.deb
```

Пакет кладёт приложение в `/opt/Siqraft`, ярлык — в `/usr/share/applications`,
иконки — в `/usr/share/icons/hicolor`, описание MIME-типа — в
`/usr/share/mime/packages`. Post-install script ставит профиль AppArmor (Ubuntu 24.04)
и, если в системе нет непривилегированных user namespaces, включает SUID на
`chrome-sandbox`; GUI запускается командой `siqraft-desktop` (или из меню приложений),
а CLI доступен как `/usr/bin/siqraft`.

Зависимости: `libgtk-3-0`, `libnss3`, `libxss1`, `libgbm1`, `libasound2t64` (или
`libasound2`).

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

### Графика: X11 по умолчанию, Wayland по желанию

На Linux приложение стартует через X11 (XWayland). На связке Electron с проприетарным
драйвером NVIDIA путь Wayland может зависнуть до открытия окна, поэтому платформа
выбирается консервативно: если Chromium выбрал Wayland, приложение один раз
перезапускается с `--ozone-platform=x11`. Вернуть Wayland можно переменной окружения
или явным флагом:

```sh
SIQRAFT_WAYLAND=1 ./Siqraft-<версия>.AppImage
./Siqraft-<версия>.AppImage --ozone-platform=wayland
```

Если GPU-процесс падает на старте, приложение само уходит в программный рендеринг и
запоминает это в `<userData>/graphics.json`. Запомненный режим сбрасывается
автоматически при смене версии приложения; вручную им управляют флаги
`--disable-hardware-acceleration` (включить и запомнить) и
`--enable-hardware-acceleration` (вернуть аппаратное ускорение).

Сборка для Windows появится после первого релиза для Ubuntu.

## Агенты

Агент подключается из чата в приложении или из конфигурации своего CLI. Siqraft
не хранит и не читает ключи и подписки: авторизацию держит сам агент.

- Claude Code — `.mcp.json` в корне проекта.
- OpenCode — `opencode.json`.
- Codex CLI — `~/.codex/config.toml` или `.codex/config.toml`.
- Gemini CLI — `.gemini/settings.json` или `~/.gemini/settings.json`.

Готовые конфиги и требования к путям: [docs/agents/headless.md](docs/agents/headless.md).

## Headless

Сервер MCP работает по stdio и держит `.siq` в памяти до вызова `save`:

```sh
siqraft mcp --file /absolute/path/to/pack.siq
```

Флаг `--create` создаёт пустой пакет, если файла ещё нет. Инструменты `op_*`,
`get_tree`, `validate` и `save` доступны любому MCP-клиенту; подробности и
пример задания агенту — в [docs/agents/headless.md](docs/agents/headless.md).

## Совместимость с SIGame

Совместимость проверяется на трёх уровнях:

1. **Файл.** Пакет, записанный Siqraft, читает эталонная библиотека SIPackages
   (C#, MIT) без ошибок, а дамп совпадает с нашим.
2. **Игра.** Движок SIGame (`SIEngine` из того же репозитория) проходит пакет от
   первого вопроса до финала без ошибок.
3. **Живая игра.** Перед релизом владелец открывает эталонные пакеты в SIGame и
   SIGame Online по чек-листу.

Оракулы запускаются командами `make oracle` и `make oracle-play-smoke`. Формат
описан в [docs/format/](docs/format/), продуктовые ограничения — в
[docs/spec.md](docs/spec.md).

## Сборка из исходников

Нужны Node.js 22 и npm. Зависимости ставятся из корня репозитория.

```sh
npm ci
make check        # lint, tsc -b, depcruise, unit
make fmt-check
make licenses     # лицензии production-зависимостей
npm run dist:linux
```

`make licenses` пишет `apps/desktop/build/THIRD_PARTY_NOTICES.txt` и
`apps/web/public/third-party.txt`. Сборка падает, если лицензия зависимости
неизвестна или входит в список копилефт-лицензий.

Результат `npm run dist:linux` — `dist/siqraft_<версия>_amd64.deb` и
`dist/Siqraft-<версия>.AppImage`. Иконки (16–512 px) генерируются из
`design/icon.svg`, приложение собирается из `apps/web/dist` и `packages/*/dist`;
версия берётся из корневого `package.json`.

Разработка: `make install`, `npm run dev -w @siqraft/desktop`. Локальный режим в
браузере: `npm run siqraft -- serve`.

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

## О программе

Окно «О программе» показывает версию, коммит, ссылки, лицензии сторонних
компонентов и пути к данным и логам агентов.

![Окно «О программе»](docs/about.png)

## Лицензия

Siqraft распространяется по лицензии MIT, см. [LICENSE](LICENSE). Лицензии
сторонних компонентов перечислены в `apps/web/public/third-party.txt` и в окне
«О программе».
