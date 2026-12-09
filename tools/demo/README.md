# demo — GIF для README

Запись демонстрационного GIF на упакованной сборке с живым агентом. Сценарий и
требования — `docs/tickets/DEMO.md`.

## Что делает

1. `record.sh` собирает пакет-заготовку «Квиз про Прагу» упакованным CLI
   (`dist/linux-unpacked/resources/bin/siqraft`): 1 раунд, тема
   «Достопримечательности» с 5 вопросами, ответами и источниками.
2. `driver.mjs` запускает упакованное приложение на Xvfb 1280×800, включает
   тёмную тему и русский интерфейс, подключает провайдера «Свой API»
   (DeepSeek) через RPC приложения — ключ попадает только в процесс и никогда
   не рисуется на экране, — разворачивает окно на весь экран и записывает дубль
   через `ffmpeg -f x11grab` с настоящим курсором.
   Сценарий: курсор выбирает раунд, в чат печатается задание (`xdotool type`,
   55 мс на символ), агент строит тему, открывается новый вопрос, Ctrl+S,
   затем чат прокручивается колесом к итоговой сводке агента и кадр держится
   ~2,5 с.
3. `edit.sh` монтирует дубль: ожидание модели ускоряется ×3, а старт, печать,
   первые карточки инструментов, появление темы в дереве и сохранение остаются
   в обычной скорости. Затем собираются `demo.mp4`, `docs/media/demo.gif`
   (960 px, 13 fps, palettegen `stats_mode=diff` + `paletteuse`), контактный
   лист и ключевые кадры.

## Запуск

```sh
# ключ DeepSeek лежит в файле; в репозиторий и артефакты он не попадает
export SIQRAFT_DEMO_KEY_FILE=~/.config/opencode/secrets/deepseek-api-key
export SIQRAFT_REPO=/path/to/siqraft          # где собран dist/linux-unpacked
tools/demo/record.sh
```

Переменные:

| Переменная | По умолчанию | Смысл |
| --- | --- | --- |
| `SIQRAFT_REPO` | `/home/ruslan/personal/siqraft` | checkout с `dist/linux-unpacked` |
| `SIQRAFT_DEMO_KEY_FILE` | — (обязательна) | файл с ключом DeepSeek |
| `SIQRAFT_DEMO_MODEL` | `deepseek-v4-pro` | модель из `GET /v1/models` |
| `SIQRAFT_DEMO_TAKES` | `3` | сколько дублей записать |
| `SIQRAFT_DEMO_TAKE` | последний | какой дубль монтировать |
| `SIQRAFT_DEMO_WORK` | `/tmp/siqraft-demo` | рабочий каталог дублей |
| `SIQRAFT_DEMO_DISPLAY` | `:99` | дисплей Xvfb |
| `SIQRAFT_DEMO_ARTIFACTS` | `<repo>/Artifacts/DEMO` | куда класть `demo.mp4`, `raw-take-*.mp4`, кадры |
| `SIQRAFT_DEMO_SPEED` | `3` | ускорение ожидания модели |
| `SIQRAFT_DEMO_FPS` | `13` | fps GIF |

Требуется Node.js 22, `ffmpeg`, `xdotool`, `Xvfb`, собранный `linux-unpacked`
(или распакованный AppImage) с вшитым OpenCode и `node_modules` основного
checkout'а (`@playwright/test`, `ws`).

Упакованная сборка запускается с `--no-sandbox`: в `linux-unpacked` нет
setuid-хелпера `chrome-sandbox`, и без флага Chromium не стартует.

## Выход

- `docs/media/demo.gif` — для README;
- `Artifacts/DEMO/demo.mp4`, `raw-take-1..N.mp4`, `contact-sheet.png`,
  `frames/` (6 ключевых кадров).

Каждый дубль оставляет в рабочем каталоге `take.json` (тайминги, дерево),
`chat.txt` (текст интерфейса), `saved-package.siq` и `progress.log` — по ним
выбирается лучший дубль.

## Замечания

- Окно разворачивается через меню `View → Full Screen`, чтобы в кадр не попала
  рамка меню; пункт меню кликается настоящей мышью до старта записи.
- Дубли живут в изолированном профиле (`XDG_CONFIG_HOME`, `XDG_DATA_HOME`,
  `HOME` внутри каталога дубля), поэтому реальные настройки и сессии
  пользователя не затрагиваются.
- Ключ не сохраняется в профиле: на Linux без keyring приложение держит его
  только в памяти процесса. Поэтому дубль всегда настраивает провайдера заново.
