# Архитектура Siqraft

Документ фиксирует устройство системы и принятые решения. Что делать и в каком
порядке — [plan.md](plan.md). Что должно быть верно всегда — [invariants.md](invariants.md).

## Картина целиком

```
                        ┌───────────────────────── web UI (React) ─────────────────────────┐
                        │ дерево · редактор вопроса · медиа · история · проверка · чат     │
                        └──────────────┬──────────────────────────────────┬────────────────┘
                                       │ Backend API (типизированный)     │
                     InProcessBackend  │                                  │  RemoteBackend (WebSocket JSON-RPC)
                     (Web-режим)       ▼                                  ▼
                        ┌──────────── core ────────────┐     ┌──────────── server (Node) ─────────────┐
                        │ model · ops · journal · undo │◄────┤ DocumentService (единственный писатель)│
                        │ siq read/write · validate    │     │ AgentManager (ACP-клиент)               │
                        └──────────────────────────────┘     │ MCP live endpoint (local socket/pipe)  │
                                       ▲                     └───────┬───────────────────▲────────────┘
                                       │                             │ spawn (stdio ACP)  │ MCP (stdio → socket)
                            CLI `siqraft …`                          ▼                    │
                            MCP `siqraft mcp --file`         внешний агент ──► `siqraft mcp --live`
                                                             (Claude Code adapter / OpenCode / Gemini / …)

 Desktop = Electron: main-процесс поднимает тот же server на 127.0.0.1 и открывает окно с web UI.
 Local   = `siqraft serve`: тот же server, UI открывается в обычном браузере.
 Web     = статическая сборка UI с InProcessBackend, без server и без агента.
```

## Пакеты репозитория

Монорепо на npm workspaces, TypeScript strict, Node 22 LTS.

| Пакет | Что внутри | Может зависеть от |
| --- | --- | --- |
| `packages/core` | модель, чтение/запись `.siq`, ops, журнал, undo, валидатор, канонический JSON-дамп | только чистые JS-библиотеки (`fflate`, `saxes`, `zod`); без `node:*`, DOM, Electron |
| `packages/protocol` | типы и zod-схемы Backend API (запросы, события) | `core` |
| `packages/server` | DocumentService, WebSocket JSON-RPC, AgentManager (ACP), MCP live endpoint, раздача статики UI | `core`, `protocol`, `mcp`, ACP SDK, `node:*` |
| `packages/mcp` | MCP-сервер поверх реестра ops: file-бэкенд и live-бэкенд | `core`, MCP SDK |
| `packages/cli` | бинарь `siqraft`: команды, `serve`, `mcp` | `core`, `server`, `mcp` |
| `apps/web` | React UI (Vite), два бэкенда: InProcess и Remote | `core`, `protocol`; без `node:*` |
| `apps/desktop` | Electron: запуск server, окно, меню, ассоциация `.siq`, упаковка | `server` |
| `tools/oracle` | консольное .NET-приложение на SIPackages: дамп и проверка `.siq` | NuGet SIPackages (не поставляется пользователю) |
| `fixtures/` | эталонные `.siq` + `manifest.json` | — |

Границы проверяет dependency-cruiser в `make check` (INV-M6).

## Модель и формат

### Модель
`core` хранит пакет как дерево обычных объектов: `Package → Round[] → Theme[] → Question[]`,
плюс `Info` (авторы, источники, комментарий), теги, медиа-хранилище. Поля модели
покрывают **весь** формат v5 (все типы вопросов и параметры), даже если UI их ещё
не редактирует: открыть-сохранить не теряет данные (INV-F3).

Каждый узел получает `id` при загрузке. `id` живёт в памяти, в файл не пишется.
Для адресации между процессами есть ещё путь: `r1.t3.q2` (индексы с 1).
Инструменты принимают `{id}` или `{path}` и всегда возвращают оба.

Неизвестные XML-элементы и атрибуты не хранятся: SIPackages их тоже теряет
(решение в [format/content-xml.md](format/content-xml.md) §12 п. 9).

### Формат `.siq`
Правила формата пишем не по памяти и не по сторонним описаниям, а по исходникам
SIPackages ([docs/format/](format/), тикеты R1, R2). Норматив поведения — SIPackages;
спорные места решает oracle.

Известные заранее зоны риска (проверяются в R1/R2, не принимаются на веру):
экранирование имён записей ZIP, BOM и форма `content.xml`, сжатие медиа
и `content.xml`, вид булевых значений и самозакрывающихся тегов, секции с хешами,
служебные файлы (`[Content_Types].xml`, маркеры), апгрейд v4 → v5.

### Oracle
`tools/oracle` — .NET-консоль на пинованной версии SIPackages:

- `oracle dump <file.siq>` — канонический JSON-дамп пакета (схема [format/dump.md](format/dump.md), пишется после R1);
- `oracle check <file.siq>` — открывается ли пакет, список ошибок;
- `oracle play <file.siq>` — прогон пакета движком SIGame (SIEngine): все раунды,
  темы и вопросы, включая специальные и финал, без UI и сети; отчёт JSON с ошибками
  движка (T02b, способ запуска выясняет R5).

Совместимость с официальной игрой — цель номер один (spec.md), поэтому эталонов два:
SIPackages отвечает «файл прочитан верно», SIEngine — «игра это сыграет» (INV-G1).

`core` умеет тот же дамп. Дифференциальный тест: для каждой фикстуры и для каждого
пакета, который записал `core`, дамп `core` == дамп oracle. Это главный автоматический
критерий совместимости (INV-F1). Oracle гоняется в CI (`dotnet` есть на раннерах)
и локально на хосте через `make oracle-test`.

### Чтение недоверенных файлов
`.siq` приходят из интернета. Чтение защищено: лимиты на размер распакованного
содержимого и число записей, запрет `..` и абсолютных путей в именах, XML без DTD
и внешних сущностей (INV-S1–S3).

## Операции (ops)

Любое изменение модели — операция из реестра `core/ops`:

```ts
defineOp({
  name: "question.setPrice",
  description: "Set the price of a question",   // идёт в описание MCP-инструмента
  params: z.object({ question: NodeRef, price: z.number().int().min(0) }),
  apply(model, params) → { model, inverse: Op, changed: NodeRef[] },
});
```

- Один реестр порождает: методы Backend API, команды `siqraft op`, MCP-инструменты
  (INV-C2, INV-A5).
- `apply` атомарна: невалидные параметры или нарушение правил → ошибка, модель
  не изменилась (INV-M2).
- Каждая операция возвращает обратную; `undo(apply(x)) == x` (INV-M3).
- Журнал: `{seq, op, inverse, author, group}`. `author` ∈ `user`, `cli`,
  `agent:<sessionId>`. `group` склеивает операции одного действия пользователя
  или одного хода агента (INV-M4).
- Читающие запросы (дерево, вопрос, поиск, статистика, проверка) — отдельные функции
  `core/queries`, тоже из одного реестра.

Состав ops (черновик, уточняется в C09/C10): `package.setMeta`, `round.add|remove|move|rename|setType`,
`theme.add|remove|move|rename|setComment`, `question.add|remove|move|setPrice|setType|setTypeParams|setContent|setAnswers|setInfo`,
`media.add|remove|rename`, `batch` (несколько ops как одна группа).

## Server

Один процесс Node держит открытые документы. Писатель у документа один —
DocumentService (INV-M1): UI, MCP live и CLI-команды внутри server идут в него
через одну очередь.

- **Транспорт к UI:** WebSocket JSON-RPC на `127.0.0.1`, случайный порт, токен
  сессии. UI получает токен из фрагмента URL, server проверяет токен и `Origin` (INV-S4).
  События: `doc.changed {seq, changed[]}`, `agent.update`, `agent.permission`.
- **Файлы:** открытие и сохранение — только через server. Сохранение атомарное:
  временный файл рядом → fsync → rename (INV-F8). Перед записью server сверяет
  хеш файла на диске с хешем при открытии: файл изменили снаружи → не перезаписываем
  молча, спрашиваем (INV-F10).
- **Автосохранение для восстановления:** журнал несохранённых изменений в каталоге
  данных приложения; после сбоя — предложение восстановить. Сам `.siq` без команды
  пользователя не пишется (INV-F11).

## Агент

### Как подключается
Протокол между редактором и агентом — ACP (Agent Client Protocol): JSON-RPC по stdio,
редактор — клиент, агент — дочерний процесс. Протокол между агентом и пакетом — MCP.

```
UI «Новый чат»
 → AgentManager: spawn профиля агента (cwd = рабочая папка сессии)
 → ACP initialize
 → ACP session/new { cwd, mcpServers: [{ name: "siqraft",
        command: <путь к siqraft>, args: ["mcp", "--live", <endpoint>, "--token", <одноразовый токен>] }] }
 → пользователь пишет → ACP session/prompt (+ контекст: выделенный узел, краткое дерево)
 ← session/update: текст, план, вызовы инструментов → чат-панель
 агент → MCP-инструмент `question.add` → siqraft mcp --live → socket/pipe → DocumentService
      → op с author = agent:<sessionId>, group = текущий ход → doc.changed → дерево в UI
 ← конец хода → группа закрыта, «откатить ход» доступно
```

Точные имена пакетов ACP SDK, команды запуска агентов и поддержка `mcpServers`
в каждом агенте проверяет R3. Если агент не принимает `mcpServers` из ACP,
профиль кладёт конфиг MCP в рабочую папку сессии в формате этого агента.

### Встроенный агент (вместо профилей)
Профилей и выбора агента больше нет: AgentManager запускает вшитый OpenCode v2 в
изолированном окружении со сгенерированным конфигом; модель — свой OpenAI-совместимый
API и/или подписка OpenCode; ключи — в хранилище секретов ОС, агенту только через env.
Подробно — `docs/harness.md` (D-12). Описание ниже про ACP/MCP остаётся в силе.

### Границы агента
- Пакет агент меняет только через MCP-инструменты (INV-A2). Путь к `.siq` агенту
  не передаётся; `cwd` агента — рабочая папка сессии в каталоге данных приложения.
- Файлы для медиа агент кладёт в рабочую папку и передаёт в `media.add` путь;
  server принимает пути только из этой папки или выбранные пользователем.
- `save` в live-режиме — только после разрешения пользователя в диалоге (INV-A6).
- `session/request_permission` → диалог в UI; без ответа — отказ.
- Агентские запросы `fs/*` и `terminal/*` к редактору: в MVP возможности не объявляем,
  агент пользуется своими средствами внутри своей папки.
- Падение или отключение агента не ломает документ: сделанная часть хода остаётся
  группой и откатывается (INV-A3).

### Подсказки для агента
MCP-сервер отдаёт инструмент `get_guide` и ресурс `siqraft://guide`: как устроен пакет, правила хорошего
вопроса, ограничения формата, как адресовать узлы. Готовые задания чата — MCP prompts
и шаблоны в UI.

## Web UI

React + Vite, TypeScript, без SSR. Состояние документа — зеркало модели, которое
обновляется событиями `doc.changed`; UI сам модель не меняет, а шлёт ops.
`Backend` — интерфейс с двумя реализациями:

- `RemoteBackend` — WebSocket к server (Desktop, Local);
- `InProcessBackend` — `core` прямо в браузере, файлы через File System Access API
  или скачивание (Web-режим). Без агента.

Перед версткой — макет экранов (D00), его утверждает владелец. Приёмка UI-тикетов —
по скриншотам из `Artifacts/<ticket>/`, не только по тестам.

## Desktop

Electron. `main` поднимает server в своём процессе на `127.0.0.1` и открывает
`BrowserWindow` на его URL. `contextIsolation: true`, `nodeIntegration: false`,
preload только для нативных диалогов и меню. Встроенный бинарь `siqraft`
(для `mcp --live`) — тот же Electron-бинарь в режиме Node (`ELECTRON_RUN_AS_NODE`)
или отдельный скрипт-обёртка; выбор в A02.

Упаковка — electron-builder: `.deb` и AppImage (Ubuntu 22.04+), NSIS на пользователя
(Windows 10/11). Ассоциация `.siq`, MIME `application/x-siq`. Подписи кода нет:
предупреждение SmartScreen описано в README (решение о сертификате — за владельцем).

Известные грабли, закрываются тикетами этапа P/W:
- Ubuntu 24.04 ограничивает user namespaces через AppArmor — песочница Chromium
  в AppImage не стартует; `.deb` ставит `chrome-sandbox` с SUID, для AppImage нужен
  профиль AppArmor или задокументированный обход.
- AppImage требует FUSE (`libfuse2` / `libfuse2t64`).
- Windows: агенты ставятся как `.cmd`-шимы → запуск через `cross-spawn`; local socket →
  named pipe; длинные пути; перевод строки в `content.xml` не зависит от ОС (всегда `\r\n` в тексте, см. content-xml.md §13).

## Публикация

- GitHub: публичный репозиторий, MIT, CI на GitHub Actions. Релиз по тегу `vX.Y.Z`:
  сборка, e2e на упакованном приложении, черновик релиза с артефактами.
- itch.io: `butler push` из CI в каналы `linux`, `windows`, позже `html` (Web-режим).
  Ключ `BUTLER_API_KEY` — секрет репозитория, его заводит владелец.
- Описание и скриншоты страницы — `docs/itch-page.md`, страницу публикует владелец.

## Тестирование

| Уровень | Чем | Где |
| --- | --- | --- |
| unit | vitest | все пакеты, `make check` |
| property | fast-check: генератор моделей; roundtrip, undo, ops | `core`, `make check` |
| совместимость | дифф дампов `core` ↔ oracle на фикстурах и на записанных пакетах | `make oracle-test`, CI |
| контракт MCP | MCP-клиент SDK в процессе против file- и live-бэкенда | `mcp`, `make check` |
| контракт ACP | фейковый агент (скриптовый ACP-сервер), без LLM | `server`, `make check` |
| e2e UI | Playwright: Local-режим в Chromium + Electron (`_electron`) со скриншотами | `make e2e`, CI |
| пакет | установка `.deb` в контейнерах Ubuntu 22.04/24.04 + запуск под xvfb | `make dist-smoke`, CI |
| ручная | пакет открывается в SIGame | владелец, чек-лист релиза |

В CI нет настоящих LLM-агентов. Живой агент проверяется вручную перед релизом.

## Решения

| № | Решение | Почему | Отвергнуто |
| --- | --- | --- | --- |
| D-1 | Один web UI для всех режимов, Desktop = Electron с локальным server | владелец хочет браузерный UI и сборки-приложения; агенту нужен Node-процесс (spawn, MCP, ACP), Electron его уже содержит; Playwright умеет Electron | Tauri: нужен Node-сайдкар, выигрыш в размере съедается, e2e на Linux сложнее. PWA без server: не может запускать агентов |
| D-2 | Своё ядро на TypeScript, норматив — SIPackages + oracle | формат небольшой, инварианты наши; сторонние TS-реализации не проверены (R4 может поменять) | порт C#-кода целиком; зависимость от непроверенной библиотеки |
| D-3 | Агент подключается по ACP, пакет меняет по MCP | агент свой у пользователя, подписка работает без нашего участия; один набор инструментов для чата и терминала | свой агентский цикл с API-ключом (это Ф-9, позже) |
| D-4 | Все изменения — ops из одного реестра, один писатель на документ | undo, авторство, атомарность, паритет UI/CLI/MCP | прямые правки модели из UI и инструментов |
| D-5 | Документ — файл `.siq`; распакованная папка — только через `pack/unpack` | так ждут пользователи SIQuester; git-сценарий остаётся через CLI | папка как основной формат |
| D-6 | Только npm workspaces, без pnpm/turbo | меньше инструментов для исполнителя; worktree ставит зависимости одной командой | pnpm (симлинки ломают electron-builder без доп. настройки) |
| D-7 | ACP v1 (`protocolVersion: 1`), SDK `@agentclientprotocol/sdk` (основная точка входа, не `/experimental/v2`) | v1 стабилен, v2 в Preview (R3); контракт-тест с фейковым агентом на negotiation | v2 Preview |
| D-8 | MCP SDK v2: `@modelcontextprotocol/server` + `@modelcontextprotocol/client`, схемы на `zod` v4 (`zod/v4`), один экземпляр zod на монорепо | текущая линия SDK, Standard Schema; zod тот же, что в ops (INV-A5) | SDK v1 (только багфиксы) |
| D-9 | Профили агентов — данные (`agents.json` в server, обновляемые без кода): Claude Code через `@agentclientprotocol/claude-agent-acp` (Claude Code ≥ 2.1.328), Codex через `@agentclientprotocol/codex-acp`, `gemini --acp`, `opencode acp`, `qwen --acp`, «свой агент»; `detect` проверяет версию | команды и адаптеры меняются у вендоров (R3, риск 2) | константы в коде |
| D-10 | Ошибки бизнес-правил в MCP-инструментах — результат с `isError: true` и кодом правила; JSON-RPC ошибка — только протокольная | модель агента видит и исправляет ошибку (спека MCP) | исключения для всего |
| D-12 | Встроенный агент: вшитый OpenCode v2 с изолированным конфигом, без выбора агента; модель — свой OpenAI-совместимый API и/или подписка OpenCode; инструменты — реестр команд CLI v2 по MCP (`docs/harness.md`, `docs/cli.md`) | решение владельца после v0.1.0: пользователь не должен выбирать и ставить агента; OpenCode закрывает ACP, MCP, свой провайдер, скиллы, поиск (R-OC) | свой агентский цикл (дороже, без скиллов/компакции); выбор из внешних ACP-агентов (D-3/D-9, заменены) |
