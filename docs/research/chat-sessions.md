# R-SESSIONS — продолжение сессии агента после перезапуска

Спайк к тикету R-SESSIONS. Вопрос владельца: «а сессия агента куда-то записывается? её можно
восстановить?». Код продукта не менялся.

**Итог: можно. Закреплённый OpenCode 2.4.6 объявляет `loadSession: true` и умеет `session/load`:
он проигрывает сохранённую историю теми же `session/update`, что и живой ход, и возвращает
`configOptions`. Сессии лежат в SQLite OpenCode под `<dataDir>/agent/data/opencode/opencode.db`,
поэтому переживают перезапуск и Siqraft, и самого ACP-процесса. У Siqraft уже есть папка сессии,
но нет записи о том, какому документу она принадлежит, и нет вызова `session/load`.**

## 1. Стенд

- Бинарник: `/home/ruslan/.cache/siqraft/opencode/2.4.6/opencode-linux-x64.tar.gz`,
  sha256 архива `fea03236…0fa9` — совпадает с `apps/desktop/opencode.lock.json`.
- Распакованный бинарник: sha256 `0ca5e1a5…2971`, `opencode v2.4.6` — совпадает с
  `packages/server/src/agents/opencode-lock.ts:6,9` и локом.
- Один запуск `opencode acp` во временной папке, свой `HOME`/`XDG_*`/`TMPDIR` по образцу
  `packages/server/src/agents/environment.ts:59-92`, без ключей. Отправлен только `initialize`,
  ответ прочитан, процесс погашен. Модель не вызывалась.

## 2. Объявляет ли 2.4.6 `loadSession`

Да. Ответ на `initialize` (`protocolVersion: 1`, `clientCapabilities: {}`):

```json
{"agentCapabilities":{
  "loadSession":true,
  "mcpCapabilities":{"http":true,"sse":false},
  "promptCapabilities":{"embeddedContext":true,"image":true},
  "sessionCapabilities":{"additionalDirectories":{},"close":{},"delete":{},
                         "fork":{},"list":{},"resume":{}}}}
```

Это не случайность сборки: та же константа в исходниках версии —
`packages/cli/src/acp/service.ts:146,149` (OpenCode v2.4.6). Siqraft сейчас читает из ответа только
`promptCapabilities` и выбрасывает `loadSession`
(`packages/server/src/agents/manager.ts:531-541`).

## 3. Что делает `session/load`

Ссылки вида `packages/cli/...` и `services/...` ниже — исходники OpenCode v2.4.6, а не этого репозитория.

| Что | Факт | Источник |
| --- | --- | --- |
| Параметры | `sessionId`, `cwd`, `mcpServers`, при необходимости `additionalDirectories` | `packages/cli/src/acp/service.ts:174-190`; `services/site/src/docs/content/cli/acp.mdx:124-127` |
| `sessionId` | id OpenCode (`ses_…`), а не UUID папки Siqraft | `packages/cli/src/acp/service.ts:175-177` |
| `cwd` | обязан совпадать с папкой сессии или быть папкой того же проекта | `packages/cli/src/acp/service.ts:96-108`; `cli/acp.mdx:125-127` |
| Ответ | `{ configOptions }`, без истории в теле ответа | `packages/cli/src/acp/service.ts:186-188` |
| История | до ответа агент шлёт `session/update`: `user_message_chunk`, `agent_message_chunk`, `agent_thought_chunk`, `tool_call`/`tool_call_update`, `compaction_update` | `packages/cli/src/acp/replay.ts:15-41,43-129`; `cli/acp.mdx:124,292-294` |
| Порядок | сообщения читаются страницами по 200, `order: "asc"` | `packages/cli/src/acp/replay.ts:21-28` |
| `resume` | то же, но **без** проигрывания истории | `packages/cli/src/acp/service.ts:241-248`; `cli/acp.mdx:124` |
| `list` | до 100 сессий на страницу, фильтр `cwd`, `cursor`; подсессии помечены `_meta` | `packages/cli/src/acp/service.ts:191-235`; `cli/acp.mdx:128-129` |

Для Siqraft это удачно: `ChatStore` уже умеет `user_message_chunk`, `agent_message_chunk`,
`agent_thought_chunk`, `tool_call` и `tool_call_update`
(`apps/web/src/chat/chat-store.ts:497-520`). После `session/load` `promptEcho` пуст, поэтому
воспроизведённые реплики пользователя не подавляются (`chat-store.ts:527-535`).

## 4. Где OpenCode хранит сессии

- Данные: `$XDG_DATA_HOME/opencode` (`packages/util/src/global.ts:12-27`,
  `packages/util/src/global-roots.ts:5-17`). Siqraft задаёт `XDG_DATA_HOME=<dataDir>/agent/data`
  (`packages/server/src/agents/environment.ts:79`), значит база —
  `<dataDir>/agent/data/opencode/opencode.db`.
- В прогоне `initialize` создались `agent/data/opencode/opencode.db` (401 КБ) и
  `agent/data/opencode/log/opencode.log`; папка `cwd` осталась пустой, потому что сессии ещё не было.
- Сессии и сообщения живут в этой SQLite; отдельной папки «сессия» у OpenCode нет. Поэтому перезапуск
  ACP-процесса историю не теряет, а `session/load` в новом процессе её достаёт.

## 5. Что сейчас делает Siqraft

- `start` генерирует свой UUID, создаёт `<dataDir>/sessions/<uuid>/` и пишет туда `agent.log`
  (`packages/server/src/agents/manager.ts:439-443`).
- В той же папке оказываются вложения: `<sessionDir>/attachments/`
  (`packages/server/src/agents/attachments.ts:149,158`). Больше Siqraft туда ничего не кладёт.
- ACP-сессия создаётся через `session/new` и её id хранится только в памяти
  (`manager.ts:547-551,563`).
- `agent.list` отдаёт только живые сессии из `Map`, без прошлых и без документа
  (`manager.ts:401-407`, `packages/server/src/agents/methods.ts:26`); UI его не вызывает.
- `stop`/`close` удаляют запись из `Map` и гасят процесс, но папку, вложения и данные OpenCode
  не трогают: `rm`/`unlink` в `packages/server/src/agents` нет (`manager.ts:736-756`).
- Лента чата живёт в `ChatStore` и очищается при `newChat`
  (`apps/web/src/chat/chat-store.ts:33-36,259-295`); после перезапуска она пустая.

## 6. План: 4 атомарных тикета

### S1. Реестр сессий на диске (server, хранилище)

Файлы: новый `packages/server/src/agents/session-index.ts`; вызовы в
`packages/server/src/agents/manager.ts:439-443,545-563`; тест `session-index.test.ts`.
Реестр — вне `cwd` агента (иначе `docId` станет виден агенту, INV-A2,
`docs/invariants.md:80`) и без ключей (INV-A1).

Приёмка:
1. `start` атомарно пишет `{sessionId, acpSessionId, docId, cwd, createdAt, updatedAt}` в
   `<dataDir>/agent-sessions/<sessionId>.json` до возврата из `start`.
2. `stop`/выход процесса обновляют `updatedAt`, но файл не удаляют.
3. Тест: две сессии двух документов → список по `docId` возвращает обе, в файлах нет ключей и `.siq`.

### S2. Методы протокола `agent.sessions` и `agent.load` (server)

Файлы: `packages/protocol/src/methods.ts:239-248`; `packages/server/src/agents/methods.ts:24-31`;
`packages/server/src/agents/manager.ts` (чтение `loadSession`, вызов `session.load`);
`packages/server/src/http/backend.ts:300`; `apps/web/src/backend/remote.ts:190` и
`apps/web/src/backend/in-process.ts:273`; `apps/web/src/chat/types.ts:151-166`.

Приёмка:
1. `agent.sessions {docId}` возвращает записи реестра, новые первыми; подсессии OpenCode
   (`_meta["opencode/child-session"]`) отфильтрованы.
2. `agent.load {sessionId}` поднимает процесс, делает `initialize` + `session/load` с
   `{sessionId: acpSessionId, cwd, mcpServers:[siqraft live]}` и отдаёт историю через уже
   существующий канал `agent.update` до ответа метода.
3. Контрактный тест с фейковым агентом: `cwd` и `mcpServers` дошли, replay-апдейты получены,
   запроса к модели нет.

### S3. Список прошлых сессий в чате (web, только чтение)

Файлы: `apps/web/src/chat/chat-store.ts` (состояние `sessions`, загрузка при открытии панели);
`apps/web/src/components/ChatPanel.tsx:1107-1115` (меню рядом с «+»); `apps/web/src/i18n/ru.ts`.

Приёмка:
1. В шапке чата есть список сессий текущего документа: заголовок (или дата) и время, новые первыми.
2. Пустой список не показывает пустой блок; ошибка загрузки — штатная ошибка чата, панель жива.
3. Выбор строки пока ничего не грузит: только отмечает выбранную (S4 добавляет загрузку).

### S4. «Продолжить»: загрузка и продолжение (web + wiring)

Файлы: `apps/web/src/chat/chat-store.ts` (`openSession`, очистка `items`/`permissions` перед replay);
`apps/web/src/components/ChatPanel.tsx` (клик по строке, disabled при `thinking`);
`apps/web/src/chat/chat.test.tsx`.

Приёмка:
1. Клик по прошлой сессии очищает ленту, вызывает `agent.load`, наполняет её из `agent.update` и
   оставляет `sessionId` рабочим для следующего `send`.
2. Повторный клик по той же сессии не дублирует сообщения; во время `thinking` список недоступен.
3. Ошибка загрузки показывает сообщение и не ломает текущую сессию.

## 7. Открытые вопросы (решение нужно до S1)

1. **Область списка.** Я исхожу из «сессии одного документа» (`docId` в реестре). Альтернатива —
   глобальный список всех сессий приложения; тогда `docId` нужен только для фильтра.
2. **Срок жизни.** Папки `<dataDir>/sessions/<id>` с логами и вложениями сейчас копятся вечно.
   Варианты: не чистить; удалять папку при удалении сессии из списка; автоочистка старше N дней.
3. **Кто владеет историями.** Реестр Siqraft дублирует `session/list` OpenCode. Можно не хранить
   `acpSessionId`, а брать его из `session/list` по `cwd`; тогда реестр — только `cwd → docId`.
   Мой план хранит оба id: меньше связанности с форматом id OpenCode.

## 8. Решения (планировщик)

1. **Область списка — файл пакета.** `docId` живёт только до перезапуска, поэтому реестр хранит путь
   `.siq` (`DocHandle.path`) и имя пакета; список фильтруется по пути текущего документа. Путь и имя
   обновляются при каждом `prompt` — сессия, начатая на несохранённом паке, привяжется к файлу после
   первого сохранения. Несохранённый пак без сессий с путём — список пуст. Путь в реестре агенту не
   виден (реестр вне `cwd`, INV-A2).
2. **Срок жизни — не чистим** в этой итерации (как сейчас). Очистка — отдельный бэклог.
3. **Храним оба id** (`sessionId` Siqraft и `acpSessionId`), `session/list` OpenCode не используем.
4. **Заголовок** — первые 80 символов текста первого запроса пользователя.
5. S2 из плана режется на два тикета: менеджер (сервер) и протокол/бэкенды. Итог — X36–X40.
