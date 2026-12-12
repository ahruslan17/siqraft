<p align="center">
  <img src="design/icon.svg" width="88" alt="">
</p>

<h1 align="center">Siqraft</h1>

<p align="center">
  Редактор пакетов для SIGame с ИИ-агентом.<br>
  Скажите, какая нужна тема, — агент соберёт вопросы, ответы и источники прямо в пакет.
</p>

<p align="center">
  <a href="https://github.com/ahruslan17/siqraft/releases/latest"><b>Скачать</b></a> ·
  <a href="https://ruslan-akhmetzyanov.itch.io/siqraft">itch.io</a> ·
  <a href="https://boosty.to/ahruslan17">Boosty</a> ·
  <a href="docs/install.md">Установка</a> ·
  <a href="#english">English</a>
</p>

<p align="center">
  <img src="docs/media/demo.gif" width="860" alt="Агент добавляет в пакет тему «Пражское метро» на пять вопросов">
</p>

- **Агент внутри.** Тема, проверка фактов, поиск дублей, импорт из текста — агент правит
  пакет теми же командами, что и вы, а любой его ход откатывается одной кнопкой.
- **Ваша модель.** Любой OpenAI-совместимый API — DeepSeek, OpenAI, OpenRouter, локальная
  модель — или подписка OpenCode. Ключ хранится в системном хранилище.
- **Совместимо с SIGame.** Формат сверяется с эталонной библиотекой SIGame и проигрывается
  её движком; валидатор ловит ошибки до сохранения.
- **Linux, Windows и macOS.** А ещё CLI и MCP-сервер, если агент живёт в терминале.

## Что можно попросить агента

| Юзкейс                                     | Пример запроса                                 | GIF                                              |
| ------------------------------------------ | ---------------------------------------------- | ------------------------------------------------ |
| Собрать тему с нуля                        | «Сделай тему про пражское метро на 5 вопросов» | [▶ GIF](docs/media/demo.gif)                     |
| Найти картинку к вопросу в интернете       | «Найди картинку для вопроса про Карлов мост»   | [▶ GIF](docs/media/usecases/question-image.gif)  |
| Дописать к ответам комментарии со справкой | «Добавь к ответам историческую справку»        | [▶ GIF](docs/media/usecases/answer-comments.gif) |
| Найти картинки для ответов                 | «Подбери картинки к ответам темы»              | [▶ GIF](docs/media/usecases/answer-images.gif)   |
| Проверить факты                            | «Проверь, всё ли в теме верно»                 | —                                                |
| Найти дубли                                | «Найди дубли в пакете»                         | —                                                |

## Как начать

1. Скачайте `.deb`, AppImage или установщик для Windows со страницы
   [релизов](https://github.com/ahruslan17/siqraft/releases/latest) или с
   [itch.io](https://ruslan-akhmetzyanov.itch.io/siqraft). Для macOS `.dmg`
   (`arm64` для Apple Silicon, `x64` для Intel) есть только в релизах на GitHub,
   а на itch.io — `.zip` в каналах `mac` и `mac-intel`: распакуйте архив и
   перенесите `Siqraft.app` в «Программы».
2. Откройте `.siq` или создайте пакет, затем ⚙ → «Подключение модели»: адрес API, ключ, модель.
3. Напишите агенту: «Сделай тему про пражское метро на 5 вопросов».

**macOS.** Приложение не подписано Apple, поэтому Gatekeeper блокирует первый запуск:
откройте «Системные настройки → Конфиденциальность и безопасность» и нажмите «Всё равно
открыть». Альтернатива — снять quarantine-флаг (команда одна для `.dmg` и `.zip`):

```sh
xattr -dr com.apple.quarantine /Applications/Siqraft.app
```

При первом запуске macOS спросит доступ к связке ключей («Siqraft Safe Storage») — нажмите
«Всегда разрешать»: там хранится ключ модели. Подробнее — в
[docs/install.md](docs/install.md#установка-на-macos-apple-silicon-и-intel).

## Известные проблемы

- **Агент злоупотребляет особыми типами вопросов.** Собирая пакет, агент может по своей
  инициативе сделать слишком много нестандартных вопросов — «Без риска» (вопрос для себя),
  «Секрет», «Для всех» (играют все), — и пакет становится неиграбельным. Внимательно проверяйте,
  что сделал агент, или прямо попросите: «все вопросы — обычные, без особых типов». Исправим в
  следующих версиях.

## Поддержать

Siqraft бесплатный и с открытым кодом, я развиваю его в свободное время.

- ⭐ **Поставьте звезду** этому репозиторию и лайк на
  [itch.io](https://ruslan-akhmetzyanov.itch.io/siqraft) — так я вижу, что редактор нужен.
- ❤️ **Поддержите на [Boosty](https://boosty.to/ahruslan17)** — подписка или разовый донат
  дают время на новые возможности.
- 💬 Нашли ошибку или есть идея — [откройте issue](https://github.com/ahruslan17/siqraft/issues).

<sub>Siqraft — независимый проект, не связанный с авторами SIGame и SIQuester.
Лицензия [MIT](LICENSE).</sub>

---

<a id="english"></a>

<h2 align="center">English</h2>

<p align="center">
  A SIGame pack editor with an AI agent.<br>
  Say what theme you need — the agent writes the questions, answers and sources straight into the pack.
</p>

<p align="center">
  <a href="https://github.com/ahruslan17/siqraft/releases/latest"><b>Download</b></a> ·
  <a href="https://ruslan-akhmetzyanov.itch.io/siqraft">itch.io</a> ·
  <a href="https://boosty.to/ahruslan17">Boosty</a> ·
  <a href="docs/install.en.md">Install</a>
</p>

- **Agent inside.** Themes, fact checks, duplicate search, import from text — the agent edits
  the pack with the same commands you use, and any of its turns is undone with one click.
- **Your model.** Any OpenAI-compatible API — DeepSeek, OpenAI, OpenRouter, a local model —
  or an OpenCode subscription. The key lives in the system keychain.
- **SIGame-compatible.** The format is checked against SIGame's reference library and played
  through its engine; the validator catches mistakes before you save.
- **Linux, Windows and macOS.** Plus a CLI and an MCP server when your agent lives in a terminal.

### What you can ask the agent

| Use case                            | Example request                                     | GIF                                              |
| ----------------------------------- | --------------------------------------------------- | ------------------------------------------------ |
| Build a theme from scratch          | “Make a five-question theme about the Prague metro” | [▶ GIF](docs/media/demo.gif)                     |
| Find an image for a question online | “Find an image for the Charles Bridge question”     | [▶ GIF](docs/media/usecases/question-image.gif)  |
| Add historical notes to answers     | “Add historical notes to the answers”               | [▶ GIF](docs/media/usecases/answer-comments.gif) |
| Find images for answers             | “Pick images for the answers”                       | [▶ GIF](docs/media/usecases/answer-images.gif)   |
| Check facts                         | “Check whether the theme is factually right”        | —                                                |
| Find duplicates                     | “Find duplicates in the pack”                       | —                                                |

### Get started

1. Download the `.deb`, AppImage or Windows installer from the
   [releases page](https://github.com/ahruslan17/siqraft/releases/latest) or
   [itch.io](https://ruslan-akhmetzyanov.itch.io/siqraft). On macOS the `.dmg`
   (`arm64` for Apple Silicon, `x64` for Intel) is only in the GitHub releases,
   while itch.io serves a `.zip` in the `mac` and `mac-intel` channels: unpack it
   and move `Siqraft.app` to `Applications`.
2. Open a `.siq` or create a pack, then ⚙ → “Model connection”: API URL, key, model.
3. Ask the agent: “Make a five-question theme about the Prague metro”.

**macOS.** The app is not signed by Apple, so Gatekeeper blocks the first launch:
open “System Settings → Privacy & Security” and click “Open Anyway”. Alternatively,
remove the quarantine flag (the same command works for `.dmg` and `.zip`):

```sh
xattr -dr com.apple.quarantine /Applications/Siqraft.app
```

On first launch macOS asks for keychain access (“Siqraft Safe Storage”) — click
“Always Allow”; the model key is stored there. See
[docs/install.en.md](docs/install.en.md#install-on-macos-apple-silicon-and-intel).

### Known issues

- **The agent overuses special question types.** When building a pack, the agent may on its own
  make too many non-standard questions — “No risk” (a question for yourself), “Secret”, “For all”
  (everyone plays) — which makes the pack unplayable. Review the agent's work carefully, or ask
  explicitly: “all questions are regular, no special types”. This will be fixed in future versions.

### Support

Siqraft is free and open source, and I build it in my spare time.

- ⭐ **Star this repository** and like it on
  [itch.io](https://ruslan-akhmetzyanov.itch.io/siqraft) — that's how I know the editor is useful.
- ❤️ **Support it on [Boosty](https://boosty.to/ahruslan17)** — a subscription or a one-off tip
  buys time for new features.
- 💬 Found a bug or have an idea? [Open an issue](https://github.com/ahruslan17/siqraft/issues).

<sub>Siqraft is an independent project, not affiliated with the authors of SIGame or SIQuester.
[MIT](LICENSE) licensed.</sub>
