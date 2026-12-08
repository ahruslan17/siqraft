# R-CLI — аудит: может ли агент через CLI/MCP сделать всё, что человек в UI

Исследование по тикету `docs/tickets/R-CLI.md`, коммит `c0390e8`. Продуктовый код не
менялся. Все ссылки — на файлы этого репозитория, строки на момент коммита.

Артефакты прогонов:

- `Artifacts/R-CLI/help-dump.txt` — `--help` всех команд и подкоманд, снят с собранного
  `packages/cli/dist/main.js`.
- `Artifacts/R-CLI/agent-walkthrough.md` — разбор сессии «как агент без знания кода».
- `Artifacts/R-CLI/walkthrough-transcript.txt` — полный вывод команд воркthrough.
- `Artifacts/R-CLI/walkthrough-presidents.siq` — пакет, собранный только через CLI.

## 1. Действия человека в UI

UI — тонкий клиент: почти каждое изменение уходит в `doc.apply` с `OpCall`, чтение — в
`doc.query`; отдельные методы `doc.*` и `media.*` обслуживают файл, историю и байты медиа.
Общая точка входа — `apps/web/src/store/store.ts`:

- `applyOp` → `doc.apply` (`apps/web/src/store/store.ts:216-226`), `apply` — тот же вызов с
  перехватом ошибки (`apps/web/src/store/store.ts:242-257`);
- `doc.query` для `search`, `node.get`, `tree`, `media.list`
  (`apps/web/src/store/store.ts:228-236`, `:334-353`, `:542-553`);
- `doc.undo` / `doc.redo` / `doc.revertGroup` / `doc.history`
  (`apps/web/src/store/store.ts:259-320`);
- `doc.validate` (`apps/web/src/store/store.ts:355-365`);
- `doc.save` (`apps/web/src/store/store.ts:367-430`).

### 1.1 Файл и документ

| Действие | Где в UI | Что вызывает |
| --- | --- | --- |
| Новый пакет | `EmptyState` «Новый» (`apps/web/src/components/EmptyState.tsx:34-38`), меню Desktop (`apps/web/src/App.tsx:194`) | `doc.new` (`apps/web/src/store/store.ts:203-209`) |
| Открыть `.siq` по пути | заголовок/меню (`apps/web/src/App.tsx:104-115`, `:201`) | `doc.open {path}` (`apps/web/src/store/store.ts:155-157`) |
| Открыть `.siq` из файлового input | `apps/web/src/App.tsx:90-102`, `:310-317` | `doc.open {bytes,name}` (`apps/web/src/store/store.ts:149-153`) |
| Открыть документ, уже открытый сервером | старт remote-клиента (`apps/web/src/App.tsx:65-70`) | `doc.list` + `doc.snapshot` + `doc.history` (`apps/web/src/store/store.ts:163-201`) |
| Недавние файлы | `EmptyState` (`apps/web/src/components/EmptyState.tsx:55-70`) | локальное состояние, не сервер |
| Сохранить | кнопка и Ctrl+S (`apps/web/src/App.tsx:137-156`) | `doc.save` (`apps/web/src/store/store.ts:367-430`) |
| Сохранить как | Desktop-меню (`apps/web/src/App.tsx:117-135`) | `doc.save {path}` |
| «Сохранить всё равно» после ошибок | диалог (`apps/web/src/save/SaveDialogs.tsx:105-134`) | `doc.save {force:true}` (`apps/web/src/save/useSaveFlow.ts:110-113`) |
| Перезаписать изменённый на диске файл | диалог (`apps/web/src/save/SaveDialogs.tsx:137-157`) | `doc.save {force:true}` (`apps/web/src/save/useSaveFlow.ts:115-118`) |
| Импорт JSON | — | в UI нет; есть только открытие `.siq` |

### 1.2 Дерево и структура

| Действие | Где в UI | Что вызывает |
| --- | --- | --- |
| Выбрать узел, раскрыть/свернуть, клавиатурная навигация | `apps/web/src/tree/Tree.tsx:118-185`, `:225-230` | только UI-состояние |
| Контекстное меню | `apps/web/src/tree/TreePanel.tsx:350-356`, `:402-537` | — |
| Добавить раунд | `apps/web/src/tree/TreePanel.tsx:209-216` | `round.add` |
| Добавить тему | `apps/web/src/tree/TreePanel.tsx:218-233` | `theme.add` |
| Добавить вопрос | `apps/web/src/tree/TreePanel.tsx:235-248` | `question.add` |
| Переименовать раунд/тему | `apps/web/src/tree/TreePanel.tsx:250-261` | `round.rename` / `theme.rename` |
| Удалить раунд/тему/вопрос | `apps/web/src/tree/TreePanel.tsx:263-294` | `round.remove` / `theme.remove` / `question.remove` |
| Переместить вверх/вниз | `apps/web/src/tree/TreePanel.tsx:296-312` | `round.move` / `theme.move` / `question.move` |
| Дублировать вопрос | `apps/web/src/tree/TreePanel.tsx:314-348` | `question.add` + `batch` из `duplicateCalls` (`apps/web/src/tree/model.ts:408-414`) |
| Перетаскивание в дереве | — | drag-and-drop в дереве не реализован; перемещение только через меню |
| Поиск по дереву | `apps/web/src/tree/TreePanel.tsx:80-131` | локальные заголовки + `search` (лимит 1000, `apps/web/src/store/store.ts:228-236`) |

### 1.3 Редакторы пакета, раунда, темы, вопроса

| Действие | Где в UI | Что вызывает |
| --- | --- | --- |
| Метаданные пакета: имя, сложность, язык, издатель, дата, restriction, теги, логотип | `apps/web/src/editor/PackageEditor.tsx:29-68`, `:74-257` | `package.setMeta` |
| Авторы, источники, комментарий пакета | `apps/web/src/editor/PackageEditor.tsx:33-38`, `:88-98`, `:241-251` | `package.setInfo` |
| Глобальные авторы/источники, флаг quality | — | в UI нет; доступно только сырыми ops |
| Имя, тип, comment/sources/authors раунда | `apps/web/src/editor/RoundEditor.tsx:29-124` | `round.rename`, `round.setType`, `round.setInfo` |
| Имя, перенос в другой раунд, comment/sources/authors темы | `apps/web/src/editor/ThemeEditor.tsx:43-137` | `theme.rename`, `theme.move`, `theme.setInfo` |
| Добавить вопрос из темы | `apps/web/src/editor/ThemeEditor.tsx:146-162` | `question.add` |
| Цена | `apps/web/src/editor/QuestionEditor.tsx:142-151` | `question.setPrice` |
| Тип вопроса | `apps/web/src/editor/QuestionEditor.tsx:153-158` | `question.setType` |
| Параметры типа: theme, price set, selectionMode, completionMode, stakeVisibility | `apps/web/src/editor/type-params/TypeParams.tsx:62-70`, `:117-257` | `question.setTypeParams` |
| Тип ответа и варианты `select` | `apps/web/src/editor/QuestionEditor.tsx:160-175`, `:384-399`; `AnswerOptions.tsx:18-89` | `question.setAnswerType` |
| Содержимое вопроса: текст, картинка, звук, видео, html, внешняя ссылка | `apps/web/src/editor/QuestionEditor.tsx:177-206`, `:405-528` | `question.setContent`, `content.setText` |
| Содержимое ответа (после ответа) | — | в UI не редактируется, но дублирование копирует его через `question.setAnswerContent` (`apps/web/src/tree/model.ts:323-345`) |
| Правильные/неправильные ответы | `apps/web/src/editor/QuestionEditor.tsx:530-554` | `question.setAnswers` |
| Comment/sources/authors вопроса | `apps/web/src/editor/QuestionEditor.tsx:296-299`, `:558-601` | `question.setInfo` |
| Вкладки «Тема/Раунд/Пакет» | `apps/web/src/editor/StructureEditor.tsx:54-61`, `:138-161` | только UI-состояние |

### 1.4 Медиа

| Действие | Где в UI | Что вызывает |
| --- | --- | --- |
| Список медиа, фильтры «все/неиспользуемые/отсутствующие», размеры, использования | `apps/web/src/media/MediaPanel.tsx:112-181`, `:267-271` | `media.list` |
| Загрузить файлы | `apps/web/src/media/MediaPanel.tsx:186-221`, `:453-465` | метод `media.add` с base64 (`apps/web/src/backend/in-process.ts:218-237`) |
| Загрузить файл из карточки вопроса | `apps/web/src/editor/QuestionEditor.tsx:225-271`, `:512-526` | `media.add` + затем `question.setContent` |
| Перетащить файл в содержимое вопроса | `apps/web/src/editor/QuestionEditor.tsx:273-294`, `:420-426` | `media.add` + `question.setContent` |
| Переименовать медиа | `apps/web/src/media/MediaPanel.tsx:223-250` | `media.rename` |
| Удалить неиспользуемое медиа | `apps/web/src/media/MediaPanel.tsx:252-265` | `media.remove` |
| Просмотр/проигрывание медиа | `apps/web/src/media/MediaPreview.tsx:23-54` | `media.get` (байты) |
| Логотип пакета из списка Images | `apps/web/src/editor/PackageEditor.tsx:208-224` | `package.setMeta {logo}` |
| Загрузить медиа по URL | — | в UI нет; можно только вставить внешнюю ссылку в содержимое |

### 1.5 Валидация, история, метки агента

| Действие | Где в UI | Что вызывает |
| --- | --- | --- |
| Проверить пакет | кнопка «Проверить» (`apps/web/src/App.tsx:158-163`, `AppHeader.tsx:170-180`) | `doc.validate` |
| Перейти к узлу из ошибки | `apps/web/src/App.tsx:177-187` | локальный резолв пути |
| Undo/Redo | кнопки и Ctrl+Z/Y (`apps/web/src/App.tsx:55-61`, `AppHeader.tsx:112-133`, `apps/web/src/history/hotkeys.ts:20-59`) | `doc.undo` / `doc.redo` |
| История: группы, фильтр по автору/CLI, переход к узлу | `apps/web/src/history/HistoryPanel.tsx:74-92`, `:183-243` | `doc.history` |
| Откатить группу/ход агента | `apps/web/src/history/HistoryPanel.tsx:107-117`, `:227-240`; `apps/web/src/App.tsx:61` | `doc.revertGroup` |
| Откатить ход из чата | `apps/web/src/components/ChatPanel.tsx:336-346`, `:555-568` | `doc.revertGroup` |
| Метки «агент изменил» и «Проверено» | `apps/web/src/store/store.ts:582-627`; `apps/web/src/tree/Tree.tsx:305-313`; `apps/web/src/editor/QuestionEditor.tsx:308-326` | производные от журнала, только UI |

### 1.6 Чат и оболочка (не действия над пакетом)

- Профиль агента, новый чат, отмена, разрешения: `apps/web/src/components/ChatPanel.tsx:438-503`,
  `:730-737`; `agent.profiles`, `agent.start`, `agent.cancel`, `agent.permission.answer`
  (`apps/web/src/chat/chat-store.ts:177-365`).
- Быстрые задачи — те же пять имён, что MCP prompts (`apps/web/src/chat/templates.ts:20-51`).
- Упоминания `@узел` и выбранный узел уходят в `agent.prompt.context`
  (`apps/web/src/components/ChatPanel.tsx:353-384`).
- Тема, язык, «О программе», recent — локальные настройки
  (`apps/web/src/components/AppHeader.tsx:182-225`, `apps/web/src/about/AboutDialog.tsx:84-158`).

## 2. Реестр ops и queries (`packages/core`)

Публичный реестр собирается в `packages/core/src/ops/registry.ts:75-83`; всё, что ниже,
кроме `internal`, попадает в `siqraft ops` и в MCP. Параметры — zod-схемы, они же служат
JSON Schema для CLI и MCP.

### 2.1 Структура

| Op | Параметры | Определение |
| --- | --- | --- |
| `round.add` | `{index?, name, type?: "standart"\|"final"}` | `packages/core/src/ops/structural.ts:76-96` |
| `round.remove` | `{round}` | `packages/core/src/ops/structural.ts:98-114` |
| `round.move` | `{round, toIndex}` | `packages/core/src/ops/structural.ts:116-134` |
| `round.rename` | `{round, name}` | `packages/core/src/ops/structural.ts:136-152` |
| `round.setType` | `{round, type: "standart"\|"final"}` | `packages/core/src/ops/structural.ts:154-173` |
| `theme.add` | `{round, index?, name}` | `packages/core/src/ops/structural.ts:175-203` |
| `theme.remove` | `{theme}` | `packages/core/src/ops/structural.ts:205-229` |
| `theme.move` | `{theme, toRound?, toIndex?}` | `packages/core/src/ops/structural.ts:231-304` |
| `theme.rename` | `{theme, name}` | `packages/core/src/ops/structural.ts:306-323` |
| `question.add` | `{theme, index?, price?, type?, text?, answers?}` | `packages/core/src/ops/structural.ts:325-371` |
| `question.remove` | `{question}` | `packages/core/src/ops/structural.ts:373-398` |
| `question.move` | `{question, toTheme?, toIndex?}` | `packages/core/src/ops/structural.ts:400-478` |

`NodeRef` — `{id}` или `{path}` (`packages/core/src/model/refs.ts:5-6`); путь 1-based
(`r1`, `r1.t2`, `r1.t2.q3`), индексы в параметрах 0-based
(`packages/core/src/model/refs.ts:50-82`, `packages/mcp/src/guide.md:20-33`).
Без `price` вопрос получает max+100 в теме (100 в пустой), в финальном раунде — 0
(`packages/core/src/ops/structural.ts:63-74`, `:325-343`).

### 2.2 Вопрос

| Op | Параметры | Определение |
| --- | --- | --- |
| `question.setPrice` | `{question, price}` (`-1` — пустая клетка) | `packages/core/src/ops/question/type.ts:75-88` |
| `question.setType` | `{question, type}` | `packages/core/src/ops/question/type.ts:90-111` |
| `question.setTypeParams` | `{question, theme?, price?{minimum,maximum,step}, selectionMode?, completionMode?, stakeVisibility?}` | `packages/core/src/ops/question/type.ts:113-189` |
| `question.setContent` | `{question, items[]}` | `packages/core/src/ops/question/content.ts:92-97` |
| `question.setAnswerContent` | `{question, items[]}` | `packages/core/src/ops/question/content.ts:99-105` |
| `content.setText` | `{question, param:"question"\|"answer", index, text}` | `packages/core/src/ops/question/content.ts:107-148` |
| `question.setAnswers` | `{question, right[], wrong[]?}` | `packages/core/src/ops/question/answers.ts:13-33` |
| `question.setAnswerType` | `{question, answerType:null\|"text"\|"number"\|"point"\|"select", options?, deviation?}` | `packages/core/src/ops/question/type.ts:205-291` |
| `question.setInfo` | `{node, authors?, sources?, comments?, showmanComments?}` | `packages/core/src/ops/question/info.ts:48-68` |
| `theme.setInfo` | `{node, authors?, sources?, comments?, showmanComments?}` | `packages/core/src/ops/question/info.ts:70-92` |
| `round.setInfo` | `{node, authors?, sources?, comments?, showmanComments?}` | `packages/core/src/ops/question/info.ts:94-114` |

Типы: `""`, `stake`, `stakeAll`, `secret`, `secretPublicPrice`, `secretNoQuestion`,
`noRisk`, `forAll` (`packages/core/src/model/types.ts:11-20`). Content-типы: `text`,
`image`, `audio`, `video`, `html`; `external:true` обязателен для `http(s)`-ссылки
(`packages/core/src/ops/question/content.ts:14-68`, `:52-66`).

### 2.3 Медиа и пакет

| Op | Параметры | Определение |
| --- | --- | --- |
| `media.add` | `{category, name, data:Uint8Array}` | `packages/core/src/ops/media/media.ts:82-105` |
| `media.remove` | `{category, name, force?}` | `packages/core/src/ops/media/media.ts:107-156` |
| `media.rename` | `{category, name, newName}` | `packages/core/src/ops/media/media.ts:158-193` |
| `package.setMeta` | `{name?, packageId?, restriction?, date?, publisher?, contactUri?, difficulty?, language?, tags?, logo?}` | `packages/core/src/ops/package/package.ts:9-121` |
| `package.setQuality` | `{quality}` | `packages/core/src/ops/package/package.ts:123-136` |
| `package.setGlobal` | `{authors?, sources?}` | `packages/core/src/ops/package/package.ts:138-169` |
| `package.setInfo` | `{authors?, sources?, comments?, showmanComments?}` | `packages/core/src/ops/package/package.ts:171-214` |
| `batch` | `{ops: OpCall[]}` — атомарно, при ошибке модель не меняется | `packages/core/src/ops/batch.ts:11-43` |

Категории: `Images`, `Audio`, `Video`, `Html` (`packages/core/src/container/types.ts:1`).
`media.add` санитизирует и унифицирует имя, возвращает фактическое имя в `created`
(`packages/core/src/ops/media/media.ts:88-105`, `packages/core/src/container/uri.ts:161`).
`media.remove` без `force` падает `media.inUse`, если есть ссылки
(`packages/core/src/ops/media/media.ts:130-139`).

Внутренние ops (`_round.insert`, `_theme.insert`, `_question.insert`, `_round.setType`,
`_package.setLogo`, `_question.set`, `_media.delete`, `_media.insert`, `_media.rename`)
скрыты из `Registry.list()` (`packages/core/src/ops/registry.ts:34-39`), но `Registry.apply`
их знает (`packages/core/src/ops/registry.ts:41-66`). Практическое следствие: `siqraft op`
принимает внутренние имена, хотя `siqraft ops` и MCP их не показывают.

### 2.4 Queries

| Query | Параметры | Определение |
| --- | --- | --- |
| `package.info` | `{}` | `packages/core/src/queries/package-info.ts:58-95` |
| `tree` | `{depth?:1\|2\|3, under?:NodeRef}` | `packages/core/src/queries/tree.ts:112-135` |
| `node.get` | `{node:NodeRef}` | `packages/core/src/queries/node-get.ts:103-152` |
| `search` | `{text, in?:("question"\|"answer"\|"theme"\|"comment")[], limit?:1..1000}` | `packages/core/src/queries/search.ts:81-119` |
| `media.list` | `{category?}` | `packages/core/src/queries/media-list.ts:69-93` |
| `stats` | `{}` | `packages/core/src/queries/stats.ts:81-135` |

## 3. CLI (`packages/cli`)

Точка входа — `packages/cli/src/cli.ts:345-525`; все команды поддерживают `--json` и
`--debug` (`packages/cli/src/cli.ts:125-129`). Полный `--help` — в
`Artifacts/R-CLI/help-dump.txt` (251 строка, включая версию).

| Команда | Аргументы/флаги | Что делает | Ссылка |
| --- | --- | --- | --- |
| `new <file>` | `--name`, `--force`, `--json`, `--debug` | создать пустой `.siq` | `packages/cli/src/cli.ts:354-363`, `:252-263` |
| `info <file>` | output | `package.info` | `packages/cli/src/cli.ts:365-372`, `:131-144` |
| `tree <file>` | `--depth 1\|2\|3` | `tree` | `packages/cli/src/cli.ts:374-382`, `:157-170` |
| `show <file> <path>` | output | `node.get` только по пути | `packages/cli/src/cli.ts:384-392`, `:172-185` |
| `search <file> <text>` | output | `search` с дефолтным лимитом 50 | `packages/cli/src/cli.ts:394-402`, `:187-200` |
| `media <file>` | output | `media.list` без фильтра | `packages/cli/src/cli.ts:404-411`, `:202-215` |
| `stats <file>` | output | `stats` | `packages/cli/src/cli.ts:413-420`, `:217-230` |
| `validate <file>` | `--lang ru\|en` | `validate`, exit 1 при error | `packages/cli/src/cli.ts:422-430`, `:232-250` |
| `serve [file]` | `--port`, `--no-open` | поднять web-сервер | `packages/cli/src/serve.ts:17-44` |
| `op <file>` | `--ops <json\|@file\|->`, `--out`, `--force` | применить один op или массив, затем записать файл | `packages/cli/src/cli.ts:434-444`, `:265-288` |
| `ops` | output | список публичных ops с JSON Schema | `packages/cli/src/cli.ts:446-450`, `packages/cli/src/ops-list.ts:20-26` |
| `pack <dir> <out.siq>` | output | собрать из распакованной папки | `packages/cli/src/cli.ts:452-460`, `packages/cli/src/folder.ts:152-223` |
| `unpack <file> <dir>` | output | распаковать все записи архива | `packages/cli/src/cli.ts:462-470`, `packages/cli/src/folder.ts:74-112` |
| `export-json <file>` | `--out` | модель + пути медиа в JSON | `packages/cli/src/cli.ts:472-480`, `packages/cli/src/json-package.ts` |
| `import-json <json> <out.siq>` | output | собрать `.siq` из JSON-экспорта | `packages/cli/src/cli.ts:482-490`, `packages/cli/src/json-package.ts` |
| `mcp` | `--file`, `--create`, `--live`, `--token` | MCP-сервер по stdio | `packages/cli/src/cli.ts:492-522` |

Ключевые свойства модели исполнения:

- `op` читает JSON из строки, `@file` или stdin (`packages/cli/src/ops-input.ts:31-53`);
  массив применяется последовательно в памяти, файл пишется один раз в конце
  (`packages/cli/src/ops-transport.ts:54-79`).
- `media.add` на транспорте принимает `path` вместо `data`; путь разрешается относительно
  `process.cwd()` (`packages/cli/src/ops-transport.ts:30-48`, `packages/cli/src/ops-list.ts:11-48`).
- `op` валидирует результат и **не пишет файл**, если есть error, кроме `--force`
  (`packages/cli/src/cli.ts:265-288`). Запись атомарная (`packages/cli/src/package-file.ts:61-64`).
- Отдельной команды `save` нет: `op` сохраняет результат (в `--out` или исходный
  файл), если валидация не заблокировала запись; иначе нужен `--force`.
  `op --ops '[]'` — способ «сохранить без изменений» (проверено в walkthrough).
- Exit codes: 0 успех, 1 ошибки валидации, 2 аргументы/op, 3 I/O
  (`packages/cli/src/errors.ts:1-60`, `docs/invariants.md:71`).
- Человеческий вывод — русский и захардкожен (`packages/cli/src/format.ts:13-215`),
  кроме `validate --lang en`; `--json` — стабильный машинный формат.

## 4. MCP (`packages/mcp`)

Сервер собирается из тех же реестров, что CLI: `createMcpServer`
(`packages/mcp/src/server.ts:249-271`).

- **Ops:** по одному инструменту на публичный op, имя `op_<op с '_' вместо '.'>`
  (`packages/mcp/src/tool-definitions.ts:41-49`, `:88-91`). Итого 31 op-инструмент,
  включая `op_batch`.
- **Queries:** `get_package_info`, `get_tree`, `get_node`, `search`, `get_media`,
  `get_stats` (`packages/mcp/src/tool-definitions.ts:14-22`, `:93-96`).
- **Служебные:** `validate` (`packages/mcp/src/server.ts:150-166`) и `save` только у
  file-бэкенда (`packages/mcp/src/server.ts:168-194`, `:264-267`).
- **Ресурсы:** `siqraft://guide` (markdown-гайд, `packages/mcp/src/server.ts:17`,
  `:212-224`, `packages/mcp/src/guide.md`) и `siqraft://package/tree`
  (`packages/mcp/src/server.ts:18`, `:226-243`).
- **Prompts:** `generate_theme`, `check_facts`, `find_duplicates`, `balance_prices`,
  `import_from_text` (`packages/mcp/src/prompts.ts:8-14`, `:32-122`).
- **Результат mutation:** `structuredContent {changed:[{id,path}], created?, issues}`
  (`packages/mcp/src/server.ts:41-61`, `packages/mcp/src/backend.ts:168-181`);
  пути вычисляются из id (`packages/mcp/src/refs.ts:22-64`) — в отличие от CLI.
- **Медиа:** `op_media_add` принимает `path`, байты читает бэкенд
  (`packages/mcp/src/tool-definitions.ts:51-66`, `:102-122`); в live — только внутри
  папки сессии (`packages/server/src/agent-bridge/bridge.ts:372-407`).
- **Режимы:** file (`serveFileMcp`, `packages/mcp/src/serve.ts:12-20`) и live
  (`serveLiveMcp`, `packages/mcp/src/live.ts:167-174`). В live нет `save`
  (`packages/mcp/src/live.ts:124-127`, `packages/mcp/src/parity.test.ts:141-159`).

Имена инструментов сохраняют camelCase op: `op_question_setPrice`, `op_round_add`,
`op_package_setMeta`. Это единообразно по правилу замены точек, но не по регистру;
некоторые MCP-клиенты чувствительны к таким именам — стоит проверить при проектировании
CLI v2.

## 5. Матрица паритета

Обозначения: **full** — есть отдельная эргономичная команда/инструмент; **raw** — только
сырой JSON через `siqraft op` (или `op_batch` в MCP); **none** — нет; **ui** — действие
существует только в UI; **partial** — есть с ограничениями. CLI-команда `op` технически
покрывает все публичные ops (INV-C2), поэтому «raw» означает «доступно, но без
эргономики и примеров».

### 5.1 Документ и файл

| Действие UI | Op/query/метод | CLI | MCP | Статус |
| --- | --- | --- | --- | --- |
| Новый пакет | `doc.new` | `new` | `mcp --file … --create` (только старт) | partial |
| Открыть `.siq` по пути | `doc.open` | каждая команда принимает `<file>` | `mcp --file` (только старт) | partial |
| Открыть из байтов/файлового input | `doc.open {bytes}` | — | — | none |
| Список открытых документов | `doc.list` | — (нет команды UI) | — | none |
| Закрыть документ | `doc.close` | — (нет команды UI) | — | none |
| Сохранить | `doc.save` | неявно в `op` | `save` (только file) | partial |
| Сохранить как | `doc.save {path}` | `op --out` | — (`save` не принимает path) | partial |
| Сохранить с ошибками | `doc.save {force}` | `op --force` | `save {force}` | full |
| Импорт JSON | — (UI нет) | `import-json` | — | CLI-only |
| Экспорт JSON | — (UI нет) | `export-json` | — | CLI-only |
| Собрать/распаковать папку | — (UI нет) | `pack`, `unpack` | — | CLI-only |

### 5.2 Структура

| Действие UI | Op/query | CLI | MCP | Статус |
| --- | --- | --- | --- | --- |
| Дерево | `tree` | `tree` | `get_tree` | full |
| Один узел | `node.get` | `show` (только path) | `get_node` (id или path) | partial |
| Метаданные/счётчики | `package.info` | `info` | `get_package_info` | full |
| Статистика | `stats` | `stats` | `get_stats` | full |
| Поиск | `search` | `search` (без `in`/`limit`) | `search` (полная схема) | partial |
| Добавить/переименовать/переместить/удалить раунд | `round.add/rename/move/remove` | raw | `op_round_*` | raw CLI |
| Тип раунда | `round.setType` | raw | `op_round_setType` | raw CLI |
| Info раунда | `round.setInfo` | raw | `op_round_setInfo` | raw CLI |
| Добавить/переименовать/переместить/удалить тему | `theme.add/rename/move/remove` | raw | `op_theme_*` | raw CLI |
| Info темы | `theme.setInfo` | raw | `op_theme_setInfo` | raw CLI |
| Добавить/переместить/удалить вопрос | `question.add/move/remove` | raw | `op_question_*` | raw CLI |
| Дублировать вопрос | `question.add` + `batch` | raw (`batch` руками) | `op_question_add` + `op_batch` | raw both |
| Пакетные метаданные/логотип | `package.setMeta` | raw | `op_package_setMeta` | raw CLI |
| Info пакета | `package.setInfo` | raw | `op_package_setInfo` | raw CLI |
| Quality и global authors/sources | `package.setQuality`, `package.setGlobal` | raw | `op_package_*` | raw CLI, UI нет |

### 5.3 Вопрос и медиа

| Действие UI | Op/query/метод | CLI | MCP | Статус |
| --- | --- | --- | --- | --- |
| Цена | `question.setPrice` | raw | `op_question_setPrice` | raw CLI |
| Тип | `question.setType` | raw | `op_question_setType` | raw CLI |
| Параметры типа | `question.setTypeParams` | raw | `op_question_setTypeParams` | raw CLI |
| Содержимое вопроса | `question.setContent`, `content.setText` | raw | `op_question_setContent`, `op_content_setText` | raw CLI |
| Содержимое ответа | `question.setAnswerContent` | raw | `op_question_setAnswerContent` | raw CLI, UI нет |
| Ответы | `question.setAnswers` | raw | `op_question_setAnswers` | raw CLI |
| Тип ответа/варианты | `question.setAnswerType` | raw | `op_question_setAnswerType` | raw CLI |
| Info вопроса | `question.setInfo` | raw | `op_question_setInfo` | raw CLI |
| Список медиа | `media.list` | `media` (без фильтра) | `get_media` (есть category) | partial |
| Байты/просмотр медиа | `media.get` | — | — | none |
| Добавить файл по пути | `media.add` | raw (`path`) | `op_media_add` (`path`) | raw CLI |
| Переименовать/удалить медиа | `media.rename/remove` | raw | `op_media_*` | raw CLI |
| Медиа по URL | `question.setContent {external:true}` | raw | `op_question_setContent` | raw CLI |

### 5.4 Проверка, история, агент

| Действие UI | Метод | CLI | MCP | Статус |
| --- | --- | --- | --- | --- |
| Валидация | `doc.validate` / `validate` | `validate` | `validate` | full |
| Undo | `doc.undo` | — | — | none |
| Redo | `doc.redo` | — | — | none |
| История | `doc.history` | — | — | none |
| Откат группы/хода | `doc.revertGroup` | — | — | none |
| Метки «агент изменил» / «Проверено» | производные `doc.history` | — | — | none |
| Пять быстрых задач | MCP prompts / chat templates | — | prompts | partial |
| Разрешения агента | ACP | — | — | вне CLI/MCP |

### 5.5 Ops без прямого UI-действия

`question.setAnswerContent` (используется только при дублировании),
`package.setQuality`, `package.setGlobal`, `content.setText` (используется в редакторе),
`batch` (используется дублированием). Для агента они доступны как raw CLI / MCP tools,
для человека — только через эти обходные пути.

## 6. Live-режим: документ, открытый в приложении

### 6.1 Как устроено сейчас для MCP

1. При старте сервер поднимает локальный сокет (POSIX) или named pipe (Windows) со
   случайным именем: `<dataDir>/run/mcp-<rand>.sock`
   (`packages/server/src/agent-bridge/endpoint.ts:15-28`).
2. На каждую агентскую сессию и документ выдаётся одноразовый токен
   (`packages/server/src/agent-bridge/bridge.ts:211-224`); токен умирает вместе с
   сессией (`:230-237`).
3. AgentManager запускает агентский CLI и передаёт ему MCP-сервер:
   `siqraft mcp --live <endpoint> --token <token>`
   (`packages/server/src/agents/manager.ts:471-481`; разбор аргументов —
   `packages/cli/src/cli.ts:499-515`).
4. Каждый вызов `op`/`query`/`validate`/`mediaAddFromPath` идёт по сокету:
   методы перечислены в `packages/server/src/agent-bridge/bridge.ts:330-347`.
5. Мутация идёт в `DocumentService.apply` с автором `agent:<sessionId>` и группой хода
   (`packages/server/src/agent-bridge/bridge.ts:349-362`, `:418-426`;
   `packages/server/src/documents/document-service.ts:202-226`). Группа открывается на
   `agent.prompt` и закрывается в `finally`
   (`packages/server/src/agents/manager.ts:521-540`,
   `packages/server/src/agent-bridge/bridge.ts:239-261`).
6. Поэтому UI видит изменение сразу (`doc.changed`), журнал и метки агента работают
   (`apps/web/src/store/store.ts:135-146`, `:582-627`), а ход можно откатить
   `doc.revertGroup` (`packages/server/src/documents/document-service.ts:282-307`).
7. В live у MCP **нет** `save`: файл пишет только пользователь
   (`packages/mcp/src/live.ts:124-127`, `packages/mcp/src/parity.test.ts:141-159`).

### 6.2 Чего не хватает CLI

- У CLI нет аналога `--live`: `siqraft op` работает только с файлом, `mcp --live` — это
  MCP-транспорт, а не команда редактирования (`packages/cli/src/cli.ts:434-444`,
  `:492-522`). Агент, которому дали обычный терминал, не может подключиться к открытому
  документу.
- Нет способа узнать endpoint и получить токен: токен выдаётся только AgentManager’ом
  для своей сессии (`packages/server/src/agent-bridge/bridge.ts:215-224`); CLI не умеет
  запрашивать его у сервера.
- Нет `--author`, `--group`, `--label`: авторство и группа задаются только мостом
  (`agent:<sessionId>`, `turn-*`), поэтому правки из CLI не попали бы в журнал как ход
  агента.
- Нет undo/redo/revert/history в CLI и MCP (см. 5.4): откат доступен только через UI.
- Нет `doc.list`/`doc.open`/`doc.close`/`save` для живого документа; CLI-модель
  «файл на команду» не совпадает с моделью «один открытый документ».

Если нужен полный паритет, минимальный контракт для CLI v2: discovery endpoint+token
(или отдельный локальный RPC), `op --live`, `--author/--group`, `undo/redo/revert`,
`history`, `save` только с явным подтверждением. Это проектирование, не входит в R-CLI.

## 7. Эргономика: сессия «как агент без знания кода»

Полный вывод — `Artifacts/R-CLI/walkthrough-transcript.txt`, разбор —
`Artifacts/R-CLI/agent-walkthrough.md`. Сессия выполнена только через `siqraft --help` и
вывод команд; исходники читались отдельно для этого аудита, а не для подсказок в сессии.

Что получилось: пакет «Президенты мира», раунд «Разминка», тема с пятью вопросами разных
типов, картинка из файла и внешняя ссылка, финальный раунд, переименование, перемещение,
удаление, валидация и сохранение.

Главные точки, где агент застревает:

| # | Ситуация | Что видит агент | Вывод |
| --- | --- | --- | --- |
| 1 | `new`, затем первый же `op round.add` | `(package): error: Package has no question with a price other than -1.` / `Файл не изменён`, exit 1 | Пошаговое создание пакета блокируется валидацией; нужен `--force` на каждом промежуточном шаге или один общий batch |
| 2 | `op round.add --json` | `created: {id:"n2"}`, пути нет | Нельзя адресовать созданный узел иначе как `tree` или догадкой `r1`; MCP в этом месте отдаёт `{id,path}` |
| 3 | `op --help` | только `--ops`, `--out`, `--force` | Не сказано, что `--ops` принимает `@file`/stdin, что схемы лежат в `siqraft ops`, что `media.add` принимает `path` |
| 4 | `siqraft ops` | 31 op, у каждого одна огромная JSON-строка схемы | Нет `ops <name>`, нет примеров; агенту приходится читать весь список |
| 5 | попытка `question.setContent` с `https://…` без флага | `External links require \`external: true\`` | Ошибка точная, но без примера; догадаться о форме `items` можно только по схеме |
| 6 | `op` с неверными параметрами | `Invalid params for round.add: [ { "expected": "string", … } ]` | Сырой JSON Zod в одну строку; нет подсказки «смотри `siqraft ops round.add`» |
| 7 | `show presidents.siq r9` | `siqraft: Node not found: {"path":"r9"}` | Английская ошибка без списка соседних путей/подсказки |
| 8 | сохранить без изменений | `op --ops '[]'` пишет файл и печатает «Сохранено» | Отдельной `save` нет, поведение неочевидно |
| 9 | промежуточный `op` без `--json` | печатает только issues и «Сохранено» | Без `--json` нет ни id, ни пути; агент должен всегда добавлять `--json` |
| 10 | `tree`/`stats` | русские подписи `[ставка]`, `[финал]`, «Цены по раундам» | Машинный вывод только через `--json`; язык human-вывода не переключается |

Что помогло: `tree` показывает канонические пути и цены; `stats` сразу показал
распределение типов и пустые темы; `media` показывает использования; `validate` даёт
понятные коды и пути; `op` с массивом атомарен по файлу; `--json` даёт стабильные коды.

## 8. Медиа и внешние данные

### 8.1 Локальный файл

- **CLI:** `op … --ops '{"op":"media.add","params":{"category":"Images","name":"flag.png","path":"flag.png"}}'`.
  `path` разрешается относительно текущего каталога CLI
  (`packages/cli/src/ops-transport.ts:30-48`), схема `ops` показывает `path` вместо
  `data` (`packages/cli/src/ops-list.ts:11-48`). Работает для `Images`, `Audio`, `Video`,
  `Html`; имя санитизируется, фактическое имя возвращается в `created`
  (`packages/core/src/ops/media/media.ts:88-105`).
- **MCP file:** `op_media_add` с `path`; бэкенд читает файл
  (`packages/mcp/src/tool-definitions.ts:51-66`, `:102-122`).
- **MCP live:** `path` обязан после `realpath` лежать внутри
  `<dataDir>/sessions/<sessionId>` (`packages/server/src/agent-bridge/bridge.ts:372-407`).
  Агент работает в этой папке (`packages/server/src/agents/manager.ts:390-397`), поэтому
  скачанный туда файл добавить можно; произвольный путь снаружи — нельзя. Важно:
  `readSessionFile` вызывает `realpath(filePath)` без `resolve` от папки сессии
  (`packages/server/src/agent-bridge/bridge.ts:381-405`), то есть относительный `path`
  разрешается от cwd **серверного** процесса, а не от папки агента. По коду это даёт
  `media.pathNotFound`/`media.pathOutsideSession`; live-прогоном не проверено. Надёжный
  вариант — абсолютный путь внутри папки сессии.
- **UI:** тот же `media.add`, но байты передаются base64 через протокол
  (`apps/web/src/backend/in-process.ts:218-237`).

### 8.2 URL

- Пакет умеет хранить **внешнюю ссылку** в содержимом: `question.setContent` с
  `{type:"image", value:"https://…", external:true}`; без `external:true` будет
  `op.paramNotAllowed` (`packages/core/src/ops/question/content.ts:52-66`). Это ссылка,
  а не скачанный файл.
- Скачивания по URL в ops/CLI/MCP нет: нет `media.addUrl`, нет HTTP-клиента в core.
  Агент может скачать файл сам в папку сессии и затем вызвать `media.add path`
  (в live — только внутри сессии).
- Валидатор: `media.missing` — ссылка на отсутствующий файл; `media.externalWithQuality` —
  внешняя ссылка в пакете с `quality=true` (error)
  (`packages/core/src/validate/rules.ts:22-30`).
- Ограничения и расширения: `Images` 1 MB (jpg/jpeg/png/gif/webp/avif), `Audio` 5 MB
  (mp3/opus), `Video` 10 MB (mp4), `Html` 10 MB (html)
  (`packages/core/src/validate/limits.ts:9-21`); превышение — `media.tooLarge`
  (`packages/core/src/validate/rules.ts:36-40`).
- Прочитать байты обратно агент не может: `media.get` есть только в UI-протоколе
  (`apps/web/src/media/MediaPreview.tsx:23-54`), в CLI/MCP такого инструмента нет;
  `get_media` отдаёт только имя, размер и использования
  (`packages/core/src/queries/media-list.ts:69-93`).

Итог: **по пути — да** (CLI и MCP, с ограничением live-папкой), **по URL как файл — нет**;
по URL можно только сослаться, и это запрещено для quality-пакетов.

## Дыры по приоритету

### Блокирует агента

1. **Пошаговое создание пакета упирается в валидацию.** `op` не пишет файл при error, а
   пустой пакет/раунд/тема всегда дают error; нужен `--force` на каждом шаге или один
   большой batch. Доказательство — walkthrough, шаг `round.add` (exit 1,
   «Файл не изменён»). Код: `packages/cli/src/cli.ts:265-288`.
2. **CLI не отдаёт путь созданного/изменённого узла.** В `--json` только `{id}`; путь
   надо получать повторным `tree` или угадывать. MCP отдаёт `{id,path}`. Код:
   `packages/cli/src/ops-transport.ts:58-79`, `packages/core/src/ops/types.ts:16-31`,
   `packages/mcp/src/refs.ts:22-64`.
3. **Нет live-режима в CLI.** Агент с обычным терминалом не может править документ,
   открытый в приложении; `mcp --live` — только транспорт для процесса, запущенного
   приложением. Код: `packages/cli/src/cli.ts:492-522`,
   `packages/server/src/agent-bridge/bridge.ts:215-224`.
4. **Undo/redo/revert-group/history недоступны вне UI.** Ни CLI, ни MCP не умеют
   откатить свою правку или ход; это ломает «агент может всё, что человек». Код:
   `packages/server/src/documents/document-service.ts:228-307`,
   `apps/web/src/store/store.ts:259-320`; в CLI/MCP соответствующих команд нет.
5. **Созданные в одном batch узлы нельзя адресовать по id.** Нет символических ссылок;
   приходится знать канонический путь (`r1.t1`) заранее. Для сценария «создай тему и
   пять вопросов одной командой» это реальный барьер. Код: `packages/cli/src/ops-transport.ts:54-79`.

### Неудобно

6. **Все мутации — только сырой JSON.** Нет `siqraft round add`, `question add` и т. п.;
   help `op` не упоминает `ops`, `@file`, stdin и `media.add path`. Код:
   `packages/cli/src/cli.ts:434-444`, `packages/cli/src/ops-input.ts:31-53`.
7. **`ops` неудобен для чтения.** 31 op одной JSON-строкой, нет `ops <name>`, нет
   примеров; агенту нужен внешний JSON-парсер. Код: `packages/cli/src/ops-list.ts:20-54`.
8. **Ошибки не ведут к следующему шагу.** Нет «смотри `siqraft ops X`», нет примеров;
   `show` при ошибке не подсказывает существующие пути; сырой Zod-JSON в сообщении.
   Код: `packages/cli/src/errors.ts:28-60`, `packages/cli/src/cli.ts:80-95`.
9. **Флаги чтения уже схем.** `tree` не умеет `--under`; `search` не умеет `--in/--limit`
   и по умолчанию режет на 50, тогда как UI просит 1000; `media` не умеет `--category`;
   `show` не умеет `--id`. Код: `packages/cli/src/cli.ts:157-215`,
   `packages/core/src/queries/search.ts:10-15`, `apps/web/src/store/store.ts:228-236`.
10. **Нет `save`/`open`/`close`/`doc list` в CLI/MCP как явных операций.** `op` пишет
    по умолчанию, MCP `save` не принимает путь, live `save` нет; «сохранить как» в MCP
    отсутствует. Код: `packages/cli/src/cli.ts:265-288`,
    `packages/mcp/src/server.ts:168-194`.
11. **Нет чтения/просмотра медиа.** Человек видит превью через `media.get`; агент — только
    имя/размер/использования. Код: `apps/web/src/media/MediaPreview.tsx:23-54`,
    `packages/core/src/queries/media-list.ts:69-93`.
12. **Live `media.add` не разрешает относительный путь от папки сессии.** Мост вызывает
    `realpath(filePath)` без `resolve` от `sessions/<id>`, поэтому относительный `path`
    разрешается от cwd серверного процесса; надёжен только абсолютный путь внутри
    сессии. Код: `packages/server/src/agent-bridge/bridge.ts:381-405`.
13. **Нет pack/unpack/export/import в MCP.** Агент через MCP не может собрать папку или
    обменяться JSON-экспортом; в CLI это есть. Код: `packages/cli/src/cli.ts:452-490`.
14. **Несогласованные имена.** `node` в info-ops против `round/theme/question` в
    структурных; `media.add` — `data` в core и `path` на транспорте; `newName` в
    `media.rename`; `setTypeParams` против `setAnswerType`. Код: `packages/core/src/ops/**`.
15. **Нет `--dry-run`/diff.** `op` сразу пишет файл; проверить «что изменится» можно
    только копией файла и `--json` с id. Код: `packages/cli/src/cli.ts:265-288`.
16. **`--force` перегружен.** Это и «перезаписать существующий файл» в `new`, и «писать
    несмотря на ошибки» в `op`, и «игнорировать ошибки» в MCP `save`; семантика разная.
    Код: `packages/cli/src/cli.ts:358-360`, `:441`, `packages/mcp/src/server.ts:174`.
17. **Внутренние ops доступны через `op`.** `_media.rename` и т. п. скрыты из `ops`, но
    `Registry.apply` их принимает; это недокументированный обход публичных правил.
    Код: `packages/core/src/ops/registry.ts:34-39`, `:41-66`,
    `packages/cli/src/ops-transport.ts:68-70`.
18. **Нет машинного guide для CLI.** MCP отдаёт `siqraft://guide`; CLI-агенту остаётся
    только `--help` и `ops`. Нет команды `siqraft guide`/`docs`.
19. **Нет `--quiet`/компактного JSON.** Большие ответы (полный `show`, `tree`) удобны, но
    NDJSON/`--compact` нет; для длинных пакетов вывод объёмный.

### Косметика

20. **Смешанный язык.** Help и ошибки — английский, успешные сообщения и `tree/stats` —
    русский; `LANG` влияет только на `validate`. Код: `packages/cli/src/format.ts:13-215`,
    `packages/cli/src/cli.ts:260`, `:284`.
21. **Устаревшее описание CLI.** `program.description('Read and validate SIGame .siq
    packages')` не упоминает редактирование. Код: `packages/cli/src/cli.ts:350`.
22. **`--json` описан как «print the raw query result»** даже у мутаций. Код:
    `packages/cli/src/cli.ts:127`.
23. **Нет shell completion и алиасов** (`siqraft r add`, `q add` и т. п.); для агента не
    критично, для человека — удобство.
24. **Имена MCP-инструментов с camelCase** (`op_question_setPrice`) — единообразно по
    правилу, но не по регистру; стоит выровнять в CLI v2.
25. **`new` не печатает итоговый абсолютный путь** в `--json` (только переданный), а
    human-вывод не сообщает, что файл уже записан. Код: `packages/cli/src/cli.ts:252-263`.

## Открытые вопросы

1. Должен ли CLI v2 получить live-протокол (endpoint+token discovery) или достаточно
   оставить live только через MCP, а CLI считать file-only инструментом? Это решение
   владельца, в R-CLI не выбрано.
2. Нужны ли отдельные эргономичные команды (`round add`, `question add`) или достаточно
   `op` + `ops --example`? От этого зависит объём CLI v2.
3. Должны ли undo/redo/revert быть в ops-реестре (тогда они автоматически попадут в CLI
   и MCP) или остаться методами DocumentService/UI? Сейчас это единственный крупный
   разрыв паритета.
