# CLI v2 — полный интерфейс агента к редактору

Решение владельца: у агента полный, очень качественный CLI к редактору. Агент может
сделать всё, что человек в UI, и никогда не упирается в «не могу». Основание —
аудит `docs/research/cli-audit.md` (R-CLI): 5 блокирующих дыр, 14 неудобств.

## Принципы

1. **Один реестр команд — три интерфейса.** Новый пакет `packages/commands`: каждая
   команда описана один раз (имя, краткое описание, zod-схема параметров, примеры,
   обработчик над `CommandBackend`). Из реестра строятся CLI (`siqraft <noun> <verb>`),
   MCP-инструменты (`<noun>_<verb>`) и справка. Паритет по построению, тест его
   проверяет (INV-K1).
2. **Команды поверх ops, а не вместо.** Мутирующая команда — тонкая обёртка: собирает
   один op или `batch` из реестра `core/ops`. Модель меняют только ops (INV-M1).
3. **Два бэкенда, одно поведение.** `file` — пакет в `.siq` на диске; `live` — документ,
   открытый в приложении (через agent-bridge). Команды не знают, какой бэкенд.
4. **Каждая мутация отвечает, что сделала:** `changed[]` и `created` как `{id, path}`,
   новые проблемы валидации. Агенту не нужно угадывать путь (дыра 2).
5. **Ошибка всегда говорит, что делать дальше:** `{code, message, hint, see}`.
   `see` — команда справки (`siqraft help question set-type`); для «узел не найден» —
   ближайшие существующие пути (INV-K3).
6. **Человеку — текст, агенту — `--json`.** Язык текста — `--lang` или локаль,
   один на весь вывод (сейчас RU/EN вперемешку).

## Цель команды (бэкенд)

| Как выбран | Бэкенд | Кто так работает |
| --- | --- | --- |
| env `SIQRAFT_LIVE` + `SIQRAFT_TOKEN` | live: открытый в приложении документ | встроенный агент (env задаёт приложение при запуске агента) |
| `--file <path>` или `SIQRAFT_FILE` | file | агент в терминале, скрипты |
| ничего | ошибка с подсказкой | — |

Live имеет приоритет; `--file` при активном live — ошибка `target.ambiguous`.
Токен живёт ровно столько, сколько сессия агента; автор правок — `agent:<sessionId>`,
все команды одного хода — одна группа журнала (INV-M4).

Старые позиционные формы (`siqraft tree pack.siq`) остаются как алиасы до 0.2.

### Запись в file-режиме (дыра 1)
Мутирующая команда в file-режиме **всегда** пишет файл атомарно и печатает новые
проблемы. Пустой раунд или тема — нормальное промежуточное состояние, а не отказ.
`--strict` возвращает старое поведение (не писать при error). Гейт качества — `validate`
(exit 1 при error). `--dry-run` у любой мутации: применить в памяти, показать ответ,
ничего не писать.

## Адресация

- `<ref>` — путь (`r1`, `r1.t2`, `r1.t2.q3`, `final`) или id (`#n42`). Пути 1-based, как
  в дереве; позиции во флагах (`--at`) тоже 1-based — одна система для агента.
- В `batch` узел можно назвать (`"as": "pres"`) и сослаться дальше `"$pres"` (дыра 5).

## Команды

Глобальные флаги: `--file`, `--json`, `--lang ru|en`, `--dry-run` (мутации), `--strict`
(file), `--debug`.

### Документ
| Команда | Что делает | Live |
| --- | --- | --- |
| `new <path> [--name] [--overwrite]` | создать пакет | — |
| `info`, `stats` | метаданные, счётчики, распределение цен и типов | да |
| `validate [--level error\|warning]` | проблемы с кодами и путями; exit 1 при error | да |
| `save [--as <path>] [--allow-errors]` | записать файл | да: через диалог разрешения пользователя |
| `undo`, `redo` | шаг журнала | да |
| `history [--limit] [--author]` | журнал: seq, автор, группа, что изменено | да |
| `revert <group>` | откатить группу (ход) целиком | да |
| `guide` | правила формата и рабочий процесс (тот же текст, что `get_guide`) | да |
| `help [<command>] [--json]` | справка с примерами; `--json` — схемы всех команд | да |

`--force` больше не используется: `--overwrite` и `--allow-errors` — разные вещи (дыра 16).
В file-режиме `undo/redo/history/revert` отвечают `history.fileMode` с подсказкой
(журнала между вызовами нет).

### Чтение
`tree [--under <ref>] [--depth 1..3]`, `show <ref>`, `search <text> [--in …] [--limit]`,
`media list [--category]`, `media get <name> --out <path>` (байты медиа в файл, дыра 11).

### Структура
`round add <name> [--at N] [--final]`, `round rename <ref> <name>`, `round move <ref> --to N`,
`round remove <ref>`, `round set-type <ref> standard|final`, `round set-info <ref> …`;
`theme add <round> <name> [--at N]`, `theme rename|move|remove|set-info`;
`question add <theme> [--price] [--type] [--text] [--answer …] [--wrong …] [--at N]`,
`question duplicate <ref>`, `question move <ref> [--to-theme <ref>] [--at N]`,
`question remove <ref>`.

### Вопрос
`question set-price <ref> <price|empty>`, `question set-type <ref> <type> [params…]`,
`question set-text <ref> <text>`, `question set-content <ref> --item … | --items @file.json`,
`question set-answers <ref> --right … [--wrong …]`, `question set-answer-type <ref> …`,
`question set-info <ref> [--author …] [--source …] [--comment …]`.
Типы вопросов — человеческими именами (`stake`, `secret`, `no-risk`, `for-all`, …) и
списком в `help question set-type`.

### Пакет и медиа
`package set [--name] [--author] [--difficulty] [--language] [--tag …] [--logo <media>] …`,
`package set-info …`;
`media add <path|url> [--category] [--name]` (URL скачивает CLI-процесс; в live байты идут
через мост, а не путём — дыра 12), `media rename <name> <new>`, `media remove <name> [--unused-only]`.

### Batch
`apply <script.json|->` — массив шагов `{cmd, args, as?}`; атомарно: ошибка → ничего не
изменилось. Один вызов создаёт тему с пятью вопросами.

### Сырой уровень
`op <name> <json>` и `ops` (список операций) остаются для полноты; схема и примеры конкретной
операции — через `help <cmd>` / `help --json`. Внутренние ops (`_…`) отклоняются (дыра 17).

## MCP

Инструменты строятся из того же реестра: `round_add`, `question_set_price`, `undo`,
`history`, `media_get`, `save`, `get_guide` и т. д. (snake_case, дыра 24). Старые `op_*`
удаляются: релиза с ними не было. В live `save` требует разрешения пользователя
(INV-A6 меняется: «агент не пишет файл без явного согласия пользователя»).

## Встроенный агент

Встроенный OpenCode (`docs/research/opencode-embed.md`) получает реестр команд как
MCP-инструменты — это тот же CLI по построению (INV-K1), с той же справкой и примерами.
Shell у агента выключен целиком: белый список «только `siqraft …`» в shell — лишняя
поверхность атаки при нулевом выигрыше. `SIQRAFT_LIVE`/`SIQRAFT_TOKEN` нужны для внешнего
агента в терминале и для тестов. Набор скиллов агента ссылается на команды этого документа.

## Новые инварианты

| № | Инвариант | Проверка |
| --- | --- | --- |
| INV-K1 | Каждая команда реестра есть в CLI и как MCP-инструмент с той же схемой; каждое действие UI из матрицы R-CLI покрыто командой | тест паритета по реестру + матрица |
| INV-K2 | Каждая мутация возвращает `changed[]`/`created` как `{id, path}` в CLI `--json` и MCP | контракт-тест |
| INV-K3 | Каждая ошибка команды имеет `code`, `hint`, `see`; «не найдено» перечисляет ближайшие пути | тест ошибок |
| INV-K4 | У каждой команды в `help` есть хотя бы один пример, и он проходит как тест | тест: прогон примеров на фикстуре |
| INV-K5 | Команда даёт одинаковый результат в file и live бэкендах | тест: одна сессия на двух бэкендах, дамп равен |

## Тикеты

| № | Тикет | Зависит |
| --- | --- | --- |
| K01 | `packages/commands`: реестр, `CommandBackend` (file), формат ответа и ошибок, CLI-роутинг из реестра, `help/guide`, чтение (`info/stats/tree/show/search/media list/validate`) | — |
| K02 | Структура: round/theme/question add/rename/move/remove/set-type/duplicate, `created {id,path}`, `--dry-run`, запись file-режима | K01 |
| K03 | Вопрос и пакет: set-price/type/text/content/answers/answer-type/info, package set/set-info | K02 |
| K04 | Медиа: add (path/url), rename, remove, get; мост — байты вместо пути | K02 |
| K05 | `apply` с `as`/`$ref`, атомарно | K03 |
| K06 | Live-бэкенд: env, history/undo/redo/revert, save с разрешением | K03 |
| K07 | MCP из реестра команд, удалить `op_*`, guide и prompts под новые имена, тесты паритета INV-K1/K2 | K05, K06 |
| K08 | Качество: ошибки с hint/see и ближайшими путями, примеры в help + тест INV-K4, единый язык вывода | K07 |
| K09 | Приёмка: повторить walkthrough R-CLI на CLI v2 и через MCP — ноль блокеров | K08 |
