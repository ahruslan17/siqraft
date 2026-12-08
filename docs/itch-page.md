# Страница Siqraft на itch.io

Готовые тексты для страницы itch.io: русская и английская версии, теги, скриншоты
и установка. Владелец копирует блоки на страницу и загружает картинки из
`docs/itch/`.

- Адрес страницы: `ITCH_URL` — задаёт владелец, в документе не фиксируется.
- GitHub: <https://github.com/ahruslan17/siqraft>
- Категория: Tool
- Лицензия: MIT (<https://github.com/ahruslan17/siqraft/blob/main/LICENSE>)
- Платформа: Linux (Ubuntu) сейчас, Windows после первого релиза.

Скриншоты сняты с русским интерфейсом. Пересобрать их:

```sh
npm run typecheck
npm run build -w @siqraft/web
cd apps/web && npx playwright test e2e/itch-shots.spec.ts
```

## Краткое описание (RU)

Редактор пакетов вопросов для SIGame (`.siq`): дерево раундов и тем, медиа,
валидатор и ИИ-агент в чате. Linux сейчас, Windows скоро.

## Полное описание (RU)

Siqraft собирает пакеты вопросов для SIGame: раунды, темы и вопросы с текстом,
картинками, звуком и видео. Пакет можно собрать руками, как в SIQuester, или
поручить рутину агенту в чате: «сделай тему про Прагу на пять вопросов»,
«проверь ответы», «найди дубли».

- Дерево раундов, тем и вопросов. Добавление, переименование, перемещение кнопками
  и drag-and-drop, финальный раунд.
- Редакторы содержимого и медиа. Предпросмотр картинок и звука, список файлов
  пакета, предупреждения о неиспользуемых и отсутствующих файлах.
- Валидатор до сохранения. Ошибки, из-за которых пакет сломается в игре, и
  предупреждения вроде повторной цены или пустого ответа.
- История изменений с автором каждой правки. Видно, кто сделал изменение: человек,
  агент или CLI.
- Два языка интерфейса, светлая и тёмная тема.

### Совместимость с SIGame

Совместимость с официальной SIGame — главная цель проекта. Проверка идёт на трёх
уровнях:

1. **Файл.** Пакет читает эталонная библиотека SIPackages (C#, MIT) без ошибок, и
   её дамп совпадает с нашим.
2. **Игра.** Движок SIGame (`SIEngine` из того же репозитория) проходит пакет от
   первого вопроса до финала без ошибок.
3. **Живая игра.** Перед релизом владелец открывает эталонные пакеты в SIGame и
   SIGame Online по чек-листу.

Пакеты SIQuester открываются без потерь. Siqraft — независимый проект, не связанный
с авторами SIGame и SIQuester.

### Агент в чате

Подключите своего агента: Claude Code, OpenCode, Codex CLI, Gemini CLI или любой
клиент с ACP. Подписка или API-ключ — как настроен ваш агент. Siqraft не хранит и
не читает ключи: авторизацию держит сам агент.

Агент собирает темы и вопросы, проверяет факты и ищет дубли. Каждый вызов
инструмента виден в чате карточкой, правки сразу появляются в дереве. Есть кнопка
«Стоп» и диалог разрешений, когда агенту нужен доступ.

Тот же набор действий доступен без интерфейса: CLI и MCP-сервер собирают пакет в
терминале.

### Чего пока нет

- Windows-сборка: выйдет сразу после релиза для Ubuntu.
- Web-версия на itch.io: появится после v0.1. Сейчас здесь лежат сборки для Linux.
- Агент в Web-режиме: в браузере без сервера чат недоступен, агент работает в
  приложении и в `siqraft serve`.
- Свой агент по API-ключу без внешнего CLI (BYOK): после v0.2.
- Поиск и вставка картинок агентом с учётом лицензий: после v0.1.
- Генерация медиа (озвучка, картинки): позже.
- Импорт вопросов из CSV, XLSX и документов: позже.
- Совместное редактирование: не планируется.
- Публикация пакета в SIGame Online из редактора: позже, если появится API.
- macOS: не планируется.
- Автообновление приложения: позже.

### Требования

Ubuntu 22.04 или 24.04, x86_64. Установка из `.deb` или запуск AppImage. Для
AppImage нужен FUSE: `libfuse2t64` на Ubuntu 24.04, `libfuse2` на Ubuntu 22.04.

## Short description (EN)

A question pack editor for SIGame (`.siq`): round and theme tree, media, validator
and an AI agent in chat. Linux now, Windows soon.

## Full description (EN)

Siqraft builds question packs for SIGame: rounds, themes and questions with text,
images, sound and video. Build a pack by hand, the way SIQuester does, or let the
agent handle the routine: “make a five-question theme about Prague”, “check the
answers”, “find duplicates”.

- A tree of rounds, themes and questions. Add, rename and move nodes with buttons
  or drag-and-drop. Final round included.
- Content and media editors. Preview images and audio, see every file in the pack,
  and get warnings about unused or missing files.
- A validator that runs before saving. Errors that would break the pack in the game,
  plus warnings such as a repeated price or an empty answer.
- Change history with the author of each edit. It shows who made the change: a
  person, the agent or the CLI.
- Two interface languages, light and dark themes.

### SIGame compatibility

Compatibility with official SIGame is the main goal. It is checked on three levels:

1. **File.** The reference SIPackages library (C#, MIT) reads the pack without
   errors, and its dump matches ours.
2. **Game.** The SIGame engine (`SIEngine` from the same repository) plays the pack
   from the first question to the final without errors.
3. **Live game.** Before a release, the owner opens reference packs in SIGame and
   SIGame Online using a checklist.

SIQuester packs open without losses. Siqraft is an independent project, not
affiliated with the authors of SIGame or SIQuester.

### The agent in chat

Connect your own agent: Claude Code, OpenCode, Codex CLI, Gemini CLI or any ACP
client. Subscription or API key — however your agent is configured. Siqraft does
not store or read keys: the agent owns its authorization.

The agent builds themes and questions, checks facts and finds duplicates. Every
tool call appears as a card in the chat, and edits show up in the tree right away.
There is a stop button and a permission dialog when the agent needs access.

The same actions work without the UI: the CLI and MCP server build a pack in a
terminal.

### Not here yet

- Windows build: follows the Ubuntu release.
- Web version on itch.io: after v0.1. The current page ships Linux builds.
- Agent in Web mode: the browser build has no server, so chat is unavailable there.
  The agent works in the app and in `siqraft serve`.
- A built-in agent that uses an API key without an external CLI (BYOK): after v0.2.
- Agent image search with license tracking: after v0.1.
- Media generation (voice, images): later.
- Import from CSV, XLSX and documents: later.
- Collaborative editing: not planned.
- Publishing a pack to SIGame Online from the editor: later, if an API appears.
- macOS: not planned.
- App auto-update: later.

### Requirements

Ubuntu 22.04 or 24.04, x86_64. Install the `.deb` or run the AppImage. The AppImage
needs FUSE: `libfuse2t64` on Ubuntu 24.04, `libfuse2` on Ubuntu 22.04.

## Скриншоты

Пять файлов 1280×720 в `docs/itch/`. Это PNG без потерь; itch.io сам пережмёт их
при загрузке.

| Файл | Что на экране |
| --- | --- |
| `itch/01-tree-question.png` | Дерево пакета и вопрос с картинкой в редакторе |
| `itch/02-media.png` | Медиа пакета: используемый, неиспользуемый и отсутствующий файл |
| `itch/03-validation.png` | Проверка пакета: ошибки и предупреждения |
| `itch/04-chat-agent.png` | Ход агента в чате: план, карточка инструмента, ответ |
| `itch/05-dark-theme.png` | Тёмная тема |

![Дерево пакета и вопрос с картинкой](itch/01-tree-question.png)

![Медиа пакета](itch/02-media.png)

![Проверка пакета](itch/03-validation.png)

![Ход агента в чате](itch/04-chat-agent.png)

![Тёмная тема](itch/05-dark-theme.png)

## Теги и поля страницы

- **Title:** Siqraft
- **Short description:** текст из раздела «Краткое описание (RU)» или
  «Short description (EN)».
- **Classification / Category:** Tool
- **Tags:** `sigame`, `siq`, `quiz`, `trivia`, `questions`, `editor`, `ai`, `linux`
- **License:** MIT
- **Links:** GitHub — <https://github.com/ahruslan17/siqraft>
- **Page URL:** `ITCH_URL` (задаёт владелец)
- **Price:** задаёт владелец
- **Платформа в загрузках:** Linux (канал `linux` из P06)

## Установка (RU)

Собираются два пакета: `.deb` и AppImage. Оба ставят приложение Siqraft, иконки,
ассоциацию `.siq` (MIME `application/x-siq`) и CLI `siqraft`
(`siqraft mcp --file package.siq`, `siqraft serve`).

### `.deb`

```sh
sudo apt install ./siqraft_<версия>_amd64.deb
```

Пакет кладёт приложение в `/opt/Siqraft`, ярлык в `/usr/share/applications`, иконки
в `/usr/share/icons/hicolor` и описание MIME-типа в `/usr/share/mime/packages`.
Post-install script ставит профиль AppArmor (Ubuntu 24.04) и, если в системе нет
непривилегированных user namespaces, включает SUID на `chrome-sandbox`. CLI
доступен как `/usr/bin/siqraft`.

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

На Ubuntu 24.04 AppArmor ограничивает непривилегированные user namespaces, и
песочница Chromium внутри AppImage не стартует. Штатное решение — профиль
AppArmor: шаблон лежит в `apps/desktop/build/linux/siqraft.apparmor` в репозитории
и в `resources/siqraft.apparmor` внутри пакета.

```sh
sudo install -Dm644 siqraft.apparmor /etc/apparmor.d/siqraft
sudo apparmor_parser -r /etc/apparmor.d/siqraft
```

`--no-sandbox` остаётся крайним средством: по умолчанию приложение песочницу не
отключает.

## Installation (EN)

Two packages are built: `.deb` and AppImage. Both install the Siqraft app, icons, the
`.siq` association (MIME `application/x-siq`) and the `siqraft` CLI
(`siqraft mcp --file package.siq`, `siqraft serve`).

### `.deb`

```sh
sudo apt install ./siqraft_<version>_amd64.deb
```

The package installs the app to `/opt/Siqraft`, the desktop entry to
`/usr/share/applications`, icons to `/usr/share/icons/hicolor`, and the MIME
description to `/usr/share/mime/packages`. The post-install script installs an
AppArmor profile (Ubuntu 24.04) and, when the system lacks unprivileged user
namespaces, enables SUID on `chrome-sandbox`. The CLI is available as
`/usr/bin/siqraft`.

Dependencies: `libgtk-3-0`, `libnss3`, `libxss1`, `libasound2` (or `libasound2t64`).

### AppImage

```sh
chmod +x Siqraft-<version>.AppImage
./Siqraft-<version>.AppImage
```

AppImage needs FUSE: `sudo apt install libfuse2t64` on Ubuntu 24.04,
`libfuse2` on Ubuntu 22.04. Without FUSE, extract and run:

```sh
./Siqraft-<version>.AppImage --appimage-extract-and-run
```

On Ubuntu 24.04 AppArmor restricts unprivileged user namespaces, so the Chromium
sandbox inside the AppImage does not start. The supported fix is an AppArmor
profile: the template ships in `apps/desktop/build/linux/siqraft.apparmor` in the
repository and in `resources/siqraft.apparmor` inside the package.

```sh
sudo install -Dm644 siqraft.apparmor /etc/apparmor.d/siqraft
sudo apparmor_parser -r /etc/apparmor.d/siqraft
```

`--no-sandbox` remains a last resort: the app keeps the sandbox on by default.
