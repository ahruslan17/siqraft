# Siqraft

Редактор пакетов для SIGame с ИИ-агентом. Скажите, какая нужна тема, — агент соберёт вопросы, ответы и источники прямо в пакет.

![Агент добавляет в пакет тему «Пражское метро» на пять вопросов](media/demo.gif)

- **Агент внутри.** Тема, проверка фактов, поиск дублей, импорт из текста — агент правит пакет теми же командами, что и вы, а любой его ход откатывается одной кнопкой.
- **Ваша модель.** Любой OpenAI-совместимый API — DeepSeek, OpenAI, OpenRouter, локальная модель — или подписка OpenCode. Ключ хранится в системном хранилище.
- **Совместимо с SIGame.** Формат сверяется с эталонной библиотекой SIGame и проигрывается её движком; валидатор ловит ошибки до сохранения.
- **Linux и Windows.** А ещё CLI и MCP-сервер, если агент живёт в терминале.

## Как начать

1. Скачайте `.deb`, AppImage или установщик для Windows со страницы [релизов](https://github.com/ahruslan17/siqraft/releases/latest).
2. Откройте `.siq` или создайте пакет, затем ⚙ → «Подключение модели»: адрес API, ключ, модель.
3. Напишите агенту: «Сделай тему про пражское метро на 5 вопросов».

[GitHub](https://github.com/ahruslan17/siqraft)

<sub>Siqraft — независимый проект, не связанный с авторами SIGame и SIQuester. Лицензия [MIT](https://github.com/ahruslan17/siqraft/blob/main/LICENSE).</sub>

---

# Siqraft

A SIGame pack editor with an AI agent. Say what theme you need — the agent writes the questions, answers and sources straight into the pack.

![The agent adds a five-question theme about the Prague metro to a pack](media/demo.gif)

- **Agent inside.** Themes, fact checks, duplicate search, import from text — the agent edits the pack with the same commands you use, and any of its turns is undone with one click.
- **Your model.** Any OpenAI-compatible API — DeepSeek, OpenAI, OpenRouter, a local model — or an OpenCode subscription. The key lives in the system keychain.
- **SIGame-compatible.** The format is checked against SIGame's reference library and played through its engine; the validator catches mistakes before you save.
- **Linux and Windows.** Plus a CLI and an MCP server when your agent lives in a terminal.

## Get started

1. Download the `.deb`, AppImage or Windows installer from the [releases page](https://github.com/ahruslan17/siqraft/releases/latest).
2. Open a `.siq` or create a pack, then ⚙ → “Model connection”: API URL, key, model.
3. Ask the agent: “Make a five-question theme about the Prague metro”.

[GitHub](https://github.com/ahruslan17/siqraft)

<sub>Siqraft is an independent project, not affiliated with the authors of SIGame or SIQuester. [MIT](https://github.com/ahruslan17/siqraft/blob/main/LICENSE) licensed.</sub>

---

## Настройки страницы (не копировать в тело)

- **Title:** Siqraft
- **URL:** `siqraft`, ITCH_TARGET `ruslan-akhmetzyanov/siqraft`
- **Short description:** A SIGame pack editor with an AI agent.
- **Classification:** Tools; **Kind:** Downloadable; **Pricing:** No payments
- **Platforms:** Linux, Windows
- **Tags:** `quiz`, `trivia`, `editor`, `sigame`, `ai`, `level-editor`
- **Links:** GitHub — <https://github.com/ahruslan17/siqraft>
- **Release status:** In development
- **Visibility:** Draft; файлы не загружены — их зальёт CI через butler
- **Медиа:** обложка `cover.png`, галерея `01-overview.png` … `05-agent-done.png`, GIF `../media/demo.gif`
