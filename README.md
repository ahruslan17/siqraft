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
  <a href="docs/install.md">Установка</a> ·
  <a href="README.en.md">English</a>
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
- **Linux и Windows.** А ещё CLI и MCP-сервер, если агент живёт в терминале.

## Как начать

1. Скачайте `.deb`, AppImage или установщик для Windows со страницы
   [релизов](https://github.com/ahruslan17/siqraft/releases/latest).
2. Откройте `.siq` или создайте пакет, затем ⚙ → «Подключение модели»: адрес API, ключ, модель.
3. Напишите агенту: «Сделай тему про пражское метро на 5 вопросов».

---

<sub>Siqraft — независимый проект, не связанный с авторами SIGame и SIQuester.
Лицензия [MIT](LICENSE).</sub>
