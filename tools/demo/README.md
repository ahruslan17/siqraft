# demo — сценарии записи GIF

Запись демонстрационного GIF на упакованной сборке с живым агентом. Общие
правила — `docs/tickets/UC.md`, README-демо — `docs/tickets/DEMO.md`.

## Запуск

```sh
# ключ DeepSeek лежит в файле; в репозиторий и артефакты он не попадает
export SIQRAFT_DEMO_KEY_FILE=~/.config/opencode/secrets/deepseek-api-key
export SIQRAFT_REPO=/path/to/siqraft          # где собран dist/linux-unpacked
tools/demo/record.sh <scenario>               # по умолчанию readme
```

Сценарии лежат в `tools/demo/scenarios/<name>.mjs`:

| Сценарий | Что показывает | GIF | Артефакты |
| --- | --- | --- | --- |
| `readme` | агент строит тему про пражское метро | `docs/media/demo.gif` | `Artifacts/DEMO/` |
| `question-image` | агент находит в интернете картинку к вопросу про Карлов мост и вставляет её в вопрос | `docs/media/usecases/question-image.gif` | `Artifacts/UC1/` |
| `answer-comments` | агент дописывает короткие исторические комментарии ко всем ответам темы | `docs/media/usecases/answer-comments.gif` | `Artifacts/UC2/` |
| `answer-images` | агент находит в интернете картинки к ответам темы и вставляет их в содержимое ответа | `docs/media/usecases/answer-images.gif` | `Artifacts/UC3/` |

`record.sh` собирает пакет-заготовку упакованным CLI в начале запуска, пишет
`SIQRAFT_DEMO_TAKES` дублей, проверяет сохранённый пакет `validate` и монтирует
выбранный дубль. GIF: 960 px, 12–13 fps, 12–20 с; если не влезает в лимит
сценария по длительности или размеру, скорость ожидания повышается, fps
опускается до 12.

## Как устроен сценарий

Сценарий — модуль с полями и тремя хуками; драйвер общий:

```js
export default {
  name: 'question-image',
  seed: 'seed-prague.json',          // относительно tools/demo/
  packageName: 'Квиз про Прагу',
  gif: 'docs/media/usecases/question-image.gif', // от корня checkout
  artifacts: 'Artifacts/UC1',
  videoName: 'question-image.mp4',
  speed: 6,                          // ускорение ожидания модели в монтаже
  fps: 12,
  maxGifBytes: 3_000_000,
  maxGifSeconds: 20,
  timeoutMs: 360_000,
  prompt: 'Найди в интернете подходящую картинку к вопросу…',

  async setup(ctx) {},               // что выбрать мышью до печати задания
  async progress(ctx) {},            // «агент закончил»: проверка содержимого
  async finale(ctx) {},              // финальный кадр, Ctrl+S, пауза
};
```

- `setup` вызывается после старта записи: сценарий выбирает узел дерева
  настоящей мышью (`ctx.clickTestId('tree-question-r1.t1.q2')`).
- `progress` опрашивается каждые 250 мс; это проверка дерева или содержимого
  редактора, **не таймер**. Когда она впервые истинна, снимается кадр
  `04-progress`. Конец хода агента определяется по состоянию композера
  (disabled → enabled) или по событию `idle` сессии.
- `finale` выполняется после ответа агента: открыть нужный узел, снять кадр
  `06-final`, сохранить (`ctx.saveDocument()`) и подержать финальный кадр.
- `ctx` даёт `clickTestId`, `clickLocator`, `sleep`, `log`, `frame`,
  `treeText`, `editorText`, `editorImageLoaded`, `showEditorImage`,
  `scrollChatToEnd`, `saveDocument`, `events` и `query` — `doc.query` по
  открытому документу, чтобы `progress` проверял содержимое пакета, а не таймер.

Кадры `01-start`, `02-typed`, `04-progress`, `05-final-answer`, `06-final`,
`07-saved` и тайминги пишутся в `take.json`; по ним `edit.sh` режет монтаж.

## Переменные

| Переменная | По умолчанию | Смысл |
| --- | --- | --- |
| `SIQRAFT_REPO` | `/home/ruslan/personal/siqraft` | checkout с `dist/linux-unpacked` |
| `SIQRAFT_DEMO_KEY_FILE` | — (обязательна) | файл с ключом DeepSeek |
| `SIQRAFT_DEMO_MODEL` | `deepseek-v4-pro` | модель из `GET /v1/models` |
| `SIQRAFT_DEMO_TAKES` | `3` | сколько дублей записать |
| `SIQRAFT_DEMO_TAKE` | последний | какой дубль монтировать |
| `SIQRAFT_DEMO_EDIT` | `1` | `0` — только сырые дубли, без монтажа |
| `SIQRAFT_DEMO_WORK` | `/tmp/siqraft-demo/<scenario>` | рабочий каталог дублей |
| `SIQRAFT_DEMO_DISPLAY` | `:99` | дисплей Xvfb |
| `SIQRAFT_DEMO_ARTIFACTS` | из сценария | куда класть mp4, дубли, кадры |
| `SIQRAFT_DEMO_GIF` | из сценария | переопределить путь GIF |
| `SIQRAFT_DEMO_SPEED` | из сценария | ускорение ожидания модели |
| `SIQRAFT_DEMO_FPS` | из сценария | fps GIF |

Требуется Node.js 22, `ffmpeg`, `xdotool`, `Xvfb`, собранный `linux-unpacked`
(или распакованный AppImage) с вшитым OpenCode и `node_modules` основного
checkout'а (`@playwright/test`, `ws`).

Упакованная сборка запускается с `--no-sandbox`: в `linux-unpacked` нет
setuid-хелпера `chrome-sandbox`, и без флага Chromium не стартует.

## Выход

- GIF по пути из сценария;
- `<videoName>`, `raw-take-1..N.mp4`, `contact-sheet.png`, `frames/`
  (6 ключевых кадров), `saved-package.siq`, `chat.txt`, `take.json` в каталоге
  артефактов сценария.

Каждый дубль оставляет в рабочем каталоге `take.json` (тайминги, дерево),
`chat.txt` (текст интерфейса), `saved-package.siq` и `progress.log` — по ним
выбирается лучший дубль.

## Замечания

- Окно разворачивается через меню `View → Full Screen`, чтобы в кадр не попала
  рамка меню; пункт меню кликается настоящей мышью до старта записи.
- Дубли живут в изолированном профиле (`XDG_CONFIG_HOME`, `XDG_DATA_HOME`,
  `HOME` внутри каталога дубля), поэтому реальные настройки, сессии и паки
  пользователя не затрагиваются.
- Ключ не сохраняется в профиле: на Linux без keyring приложение держит его
  только в памяти процесса. Поэтому дубль всегда настраивает провайдера заново.
- Одновременно на хосте идёт только одна тяжёлая задача: один Xvfb, один
  Playwright/Xvfb-прогон, `vitest --maxWorkers=4`.
