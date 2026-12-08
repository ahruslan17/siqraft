# K09 — приёмка CLI v2 и MCP: walkthrough без блокеров

Приёмка по тикету `docs/tickets/K09.md` на `main`, коммит `e47abcd`. Сценарий R-CLI
(`docs/research/cli-audit.md`) повторён двумя путями: CLI v2 в терминале и MCP-инструменты
через `siqraft mcp --file`, как их видит агент без файлов и shell. Дополнительно проверен
live-режим (`SIQRAFT_LIVE` + `SIQRAFT_TOKEN`) через CLI и MCP.

Сборка: `npx tsc -b` (Node.js 22.23.5). Продуктовый код не менялся. Временные пакеты,
транскрипты и тестовый HTTP-сервер лежат вне репозитория: `/tmp/k09/`.

## Итог

- **Блокеров нет.** Оба пути проходят сценарий без остановок: пакет «Столицы Европы»,
  2 раунда и финал, 6 тем по 5 вопросов, 30 вопросов, метаданные, медиа, правки и поиск.
  Невыполним только шаг «дублировать тему», потому что такой команды нет и в UI (5.4).
- **CLI:** `validate` даёт 0 ошибок и 5 предупреждений. Предупреждения разобраны в
  разделе «Новые проблемы»; два из них создаёт сам сценарий K09 (финал 2×5).
- **MCP:** `validate` даёт те же 0 ошибок и 5 предупреждений. `save` пишет файл, `info`
  подтверждает 3 раунда, 6 тем, 30 вопросов и 1 медиафайл.
- **Live:** `history`, `revert` группы хода, `undo`, `redo` работают и в CLI, и в MCP.
- Найдено 4 новых проблемы уровня medium и выше. Блокером ни одна не является: у всех
  есть обходной путь, сценарий не останавливается. Самая опасная — нестабильные `id`
  в file-режиме (high, раздел 5.1).
- Один шаг сценария не выполнен: «дублировать тему». Команды нет ни в CLI, ни в UI
  (5.4). Это пробел сценария, а не регрессия паритета, поэтому в блокеры не записан;
  решение нужно от владельца.

## 1. CLI: пошаговый walkthrough

Пакет: `/tmp/k09/cli/capitals.siq`. Все команды запускались без `--force`; в file-режиме
мутация пишет файл, даже если валидатор видит промежуточные предупреждения.

| # | Шаг | Команда (сокращённо) | Результат | Оценка |
|---|---|---|---|---|
| 1 | Новый пакет | `new capitals.siq --name "Столицы Европы" --json` | `{ok:true,path:"/tmp/k09/cli/capitals.siq"}` | ок |
| 2 | Метаданные | `package set --name … --difficulty 5 --language ru-RU --publisher … --date … --restriction … --tag европа --tag столицы` | `changed: [{id:"n1",path:""}]` | ок |
| 3 | Три раунда | `round add "Раунд 1. Запад"`, `round add "Раунд 2. Север"`, `round add "Финал" --final` | `created: r1`, `r2`, `r3` | ок, валидация не блокирует пустой пакет |
| 4 | Тема r1.t1 | `theme add r1 "Западная Европа"` | `created: r1.t1`, warning `theme.empty` | ок |
| 5 | Пять вопросов r1.t1 | `question add r1.t1 --price … --text … --answer … --wrong …`, типы `stake` и `no-risk` | `created: r1.t1.q1…q5` | ок |
| 6 | Тема r1.t2 одним `apply` | `apply --steps "$(cat r1t2-steps.json)"`: `theme add` + 5 `question add` + `theme set-info` + `question set-info` + `set-text`, адресация `$north`, `$n1` | `created: r1.t2.q5`; в `steps[]` 9 шагов, `issues: []` | ок |
| 7 | Две темы r2 одним `apply` | 16 шагов, включая `question set-type secret` и `for-all` | `created: r2.t2.q5`, `issues: []` | ок |
| 8 | Финал 2×5 одним `apply` | 13 шагов; цены не заданы, финальный раунд ставит 0 | `created: r3.t2.q5`; warnings `final.extraQuestions`, `theme.duplicatePrice` | ок с оговоркой: сценарий конфликтует с форматом финала |
| 9 | Локальная картинка | `media add fixtures/examples/media/flag.png --category Images` | `created: {category:"Images",name:"flag.png"}`, 135 байт | ок |
| 10 | Картинка в вопрос | `question set-content r1.t1.q1 --image flag.png --text "Флаг какой страны изображён?…"` | `changed: r1.t1.q1` | ок |
| 11 | Логотип | `package set --logo flag.png` | `changed: [{path:""}]` | ок |
| 12 | Чтение медиа | `media get flag.png --out roundtrip-flag.png` | `{size:135,out:"roundtrip-flag.png"}`; байты совпали с фикстурой | ок |
| 13 | Переименовать тему | `theme rename r1.t2 "Северная Европа и Балтика"` | `changed: r1.t2` | ок |
| 14 | Переместить тему | `theme move r2.t2 --to-round r1 --at 3`, затем `theme move r1.t3 --to-round r2 --at 2` | тема вернулась в `r2.t2`; `changed[]` содержит три узла | ок |
| 15 | Дублировать вопрос | `question duplicate r1.t1.q1 --at 6`, `question set-text r1.t1.q6 …`, `question remove r1.t1.q6` | `created: {id:"n41",path:"r1.t1.q6"}` | ок по пути; `id` из ответа неверен (5.1) |
| 16 | Удалить тему | `theme add r1 "Временная тема"`, `theme remove r1.t3` | `created r1.t3`, затем `changed: r1` | ок |
| 17 | Переместить вопрос | `question move r1.t2.q5 --to-theme r1.t1 --at 6`, затем обратно | вопрос вернулся в `r1.t2.q5` | ок |
| 18 | Поиск | `search "столица" --in question --in answer --limit 3 --json` | 3 совпадения с `path` и `snippet` | ок |
| 19 | Валидация | `validate capitals.siq --json` | 0 ошибок, 5 предупреждений, exit 0 | ок |
| 20 | Метаданные и статистика | `info --json`, `stats --json` | 3 раунда, 6 тем, 30 вопросов, 1 медиафайл; цены по раундам | ок |
| 21 | Сохранение в file-режиме | `save --file savefile.siq --json`; `history --file … --json` | `{saved:true}`; `history.fileMode` с подсказкой про live | ок |

`apply` с `$ref` закрывает дыру 5: одна тема с пятью вопросами создаётся одним вызовом,
ошибка в любом шаге не меняет файл. Проверено и на ошибочном шаге: `question set-text
r1.t2.n5` вернул `node.notFound` с ближайшими путями, файл остался прежним.

## 2. MCP: пошаговый walkthrough

Пакет: `/tmp/k09/mcp-out/capitals.siq`. Клиент — `@modelcontextprotocol/client` поверх
stdio, сервер — `siqraft mcp --file … --create`. Агент не использовал файловые пути для
сборки: картинка добавлена по `http://127.0.0.1:8799/flag.png` с локального тестового
HTTP-сервера.

| # | Шаг | Инструмент и аргументы | Результат | Оценка |
|---|---|---|---|---|
| 1 | Список инструментов | `tools/list` | 45 инструментов, имена snake_case; `apply` публикует только `steps` (нативный массив) | ок |
| 2 | Гайд | `get_guide` | полный текст `siqraft://guide` | ок |
| 3 | Метаданные | `package_set {name,difficulty,language,publisher,date,restriction,tags}` | `changed: [{path:""}]` | ок |
| 4 | Раунды | `round_add` ×3, третий `{final:true}` | `created: r1`, `r2`, `r3` | ок |
| 5 | Темы и вопросы | 4 вызова `apply` с `steps`; темы `$west`, `$north`, `$central`, `$south`, `$old`, `$young` | каждый вызов атомарен, `created` последнего вопроса, `issues: []` | ок |
| 6 | Типы вопросов | `question_set_type {type:"stake"}`, шаги `question set-type` для `secret` и `for-all`, `question_add {type:"no-risk"}` | типы в дереве и `show` | ок |
| 7 | Картинка по URL | `media_add {source:"http://127.0.0.1:8799/flag.png",category:"Images",name:"flag.png"}` | `created: {category:"Images",name:"flag.png"}`, 135 байт | ок |
| 8 | Содержимое с медиа и ссылкой | `question_set_content {items:[image flag.png, text, image http://… external:true]}` | три элемента в порядке; локальное имя стало ссылкой `isRef` | ок |
| 9 | Логотип и чтение медиа | `package_set {logo:"flag.png"}`, `media_list {category:"Images"}`, `media_get` | `usedBy: ["r1.t1.q1"]`; байты записаны в файл | ок |
| 10 | Переименование и перемещение тем | `theme_rename`, `theme_move` (r2.t2 → r1, затем назад) | пути обновились, дерево корректно | ок |
| 11 | Дублирование вопроса | `question_duplicate`, `show {ref:"r1.t1.q6"}`, `show {ref:"#n41"}`, `question_set_text`, два `question_move`, `question_remove` | оба `show` вернули один узел `n41 / r1.t1.q6`; после переноса и удаления дерево чистое | ок, id стабилен внутри MCP-сессии |
| 12 | Временная тема | `theme_add`, `theme_remove` | `created r1.t3`, затем `changed: r1` | ок |
| 13 | Поиск, дерево, статистика | `search {in:["question"],limit:5}`, `tree {depth:2}`, `stats` | 5 совпадений; 3 раунда, 6 тем | ок |
| 14 | Валидация и сохранение | `validate`, `save` | 0 ошибок, 5 предупреждений; `{saved:true,path:"/tmp/k09/mcp-out/capitals.siq"}` | ок |
| 15 | Контроль | `info` | 30 вопросов, 6 тем, 1 медиафайл, теги и логотип на месте | ок |

MCP-путь полностью свободен от файлов: `apply` получает `steps`, `media_add` получает URL.
Это закрывает исходный дефект H06/K10 для встроенного агента.

## 3. Live-режим

Live-документ поднимался тестовым харнессом (`DocumentService` + `AgentBridge`), токен
выдавался на сессию. В реальном приложении эти же вызовы делает AgentManager.

| Путь | Шаг | Команда/инструмент | Результат | Оценка |
|---|---|---|---|---|
| CLI | Правки | `round add`, `theme add`, `question add` с `SIQRAFT_LIVE`/`SIQRAFT_TOKEN` | `created` с путями, автор `agent:k09-session` | ок |
| CLI | История | `history --json` | seq 1–5, группы `g1…g3`, затем `turn-demo` с меткой | ок |
| CLI | Откат хода | `revert turn-demo --json` | тема «Ход агента» и её вопрос исчезли из `tree` | ок |
| CLI | Undo/redo | `round add "Отменить меня"`, `undo`, `redo` | раунд появляется, исчезает, возвращается | ок |
| CLI | Dry-run | `round add "Черновик" --dry-run` | `dryRun:true`, в `history` записи нет | ок |
| CLI | Медиа по относительному пути | `media add flag.png --category Images` из рабочего каталога | байты дошли через мост, `created: Images/flag.png` | ок |
| CLI | Валидация | `validate --json` | только `media.unused` | ок |
| CLI | Save | `save --as /tmp/k09/live/live-out.siq` | `save.denied`, файл не создан: нет диалога разрешения | ок по контракту |
| MCP | Инструменты live | `tools/list` | те же 45 инструментов | ок |
| MCP | История и откат | `history`, `revert {group:"mcp-turn"}`, `tree` | группа хода откатана, дерево совпало | ок |
| MCP | Undo/redo | `undo`, `redo` после `round add` | раунд отменён и возвращён | ок |
| MCP | Валидация | `validate` | `issues: []` | ок |

## 4. Статус дыр аудита R-CLI

Ссылки на пункты — по разделам «Дыры по приоритету» в `docs/research/cli-audit.md`.

### Блокирующие

| # | Дыра | Статус | Доказательство |
|---|---|---|---|
| 1 | Пошаговое создание упирается в валидацию | закрыта | `round add`, `theme add`, `question add` пишут файл без `--force`; `--strict` остался опцией |
| 2 | CLI не отдаёт путь созданного узла | закрыта | `--json` содержит `created {id,path}` и `changed[]` с путями; caveat по `id` в 5.1 |
| 3 | Нет live-режима в CLI | закрыта | `SIQRAFT_LIVE` + `SIQRAFT_TOKEN`: правки, история, откат, undo/redo, медиа |
| 4 | Undo/redo/revert/history недоступны вне UI | закрыта | live-таблица; в file-режиме явная ошибка `history.fileMode` |
| 5 | Узлы одного batch нельзя адресовать | закрыта | `apply --steps` с `as` и `$ref`, в том числе `$theme.q5` |

### Неудобства

| # | Дыра | Статус | Доказательство |
|---|---|---|---|
| 6 | Все мутации — сырой JSON, help не подсказывает | закрыта | команды `round/theme/question/package/media`, у каждой пример в `help` |
| 7 | `ops` неудобен: нет `ops <name>` и примеров | осталась | `siqraft ops round.add` → `too many arguments`; `ops --example` → `unknown option`; обход — `siqraft help <cmd>` и `help --json` |
| 8 | Ошибки не ведут к следующему шагу | закрыта частично | `node.notFound` даёт `did you mean` и `see`; сырой `op` по-прежнему печатает Zod-JSON |
| 9 | Флаги чтения уже схем | закрыта | `tree --under`, `search --in/--limit`, `media list --category`, `show #id` |
| 10 | Нет явных save/open/close/doc list | закрыта частично | `save` есть; `open` заменён `--file`/`SIQRAFT_FILE`; `close` и `doc list` отсутствуют в файловой модели |
| 11 | Нет чтения медиа | закрыта | `media get --out`; байты совпали |
| 12 | Live `media.add` не берёт относительный путь | закрыта | live `media add flag.png` из рабочего каталога сработал: мост получает байты, не путь |
| 13 | Нет pack/unpack/export/import в MCP | осталась | в `tools/list` 45 инструментов, файловых команд нет |
| 14 | Несогласованные имена | закрыта частично | на транспорте `ref`, `source`, `items`; остались `set-type` против `set-answer-type` и `package set`/`set-info` |
| 15 | Нет `--dry-run`/diff | закрыта частично | `--dry-run` работает и не пишет файл; diff не появился |
| 16 | `--force` перегружен | закрыта частично | `new --overwrite`, `save --allow-errors`; у legacy `op` остался `--force` |
| 17 | Внутренние ops доступны через `op` | осталась | `op file --ops '{"op":"_media.rename",…}'` применил переименование, exit 0 |
| 18 | Нет машинного guide для CLI | закрыта | `siqraft guide` и MCP `get_guide` отдают один текст |
| 19 | Нет `--quiet`/компактного JSON | закрыта | `--quiet` молчит при exit 0; `--compact` печатает JSON одной строкой |

### Косметика

| # | Дыра | Статус | Доказательство |
|---|---|---|---|
| 20 | Смешанный язык | закрыта частично | `validate/info/мутации` локализованы, заголовок `--help --lang ru` русский, но описания команд и ошибки CLI остаются английскими |
| 21 | Устаревшее описание программы | закрыта | `siqraft --help` говорит о редактировании пакетов |
| 22 | `--json` описан как «raw query result» | закрыта частично | верхний `--help` исправлен; `op --help` и `new --help` всё ещё печатают старую фразу |
| 23 | Нет completion и алиасов | осталась | в help нет completion/алиасов |
| 24 | MCP-имена в camelCase | закрыта | все инструменты snake_case: `question_set_price`, `round_add` |
| 25 | `new` не печатает абсолютный путь | закрыта | `new --json` вернул абсолютный `/tmp/k09/cli/capitals.siq` |

Итого: 14 закрыто, 7 закрыто частично, 4 осталось.

## 5. Новые проблемы по важности

### Высокая

**5.1. `id` из ответа CLI в file-режиме нельзя использовать: он указывает на другой узел.**
Пакеты `.siq` не хранят id узлов; при следующем запуске CLI ids нумеруются заново.
Ответ при этом обещает `{id,path}`, а `#id` принимается молча.

Воспроизведение:

```sh
cp capitals.siq idtest.siq
siqraft question duplicate r1.t1.q1 --file idtest.siq --json
# created: {"id":"n41","path":"r1.t1.q6"}

siqraft show r1.t1.q6 --file idtest.siq --json
# {"id":"n9","path":"r1.t1.q6"}

siqraft show '#n41' --file idtest.siq --json
# {"id":"n41","path":"r3.t2.q5"}  ← другой вопрос, без ошибки
```

Агент, который сохранит `id` и на следующем вызове обратится к `#n41`, изменит чужой
узел. Путь (`r1.t1.q6`) работает. MCP file-сессия этим не страдает: документ живёт в
памяти, `show #n41` вернул тот же `r1.t1.q6`. Обход: в file-режиме всегда адресовать по
пути и игнорировать `id`. Варианты решения: не отдавать `id` в file-режиме, помечать его
как session-local или сохранять ids в контейнере.

### Средняя

**5.2. `apply` принимает snake_case только для двухсловных команд.**
Подсказка обещает «both `theme add` and `theme_add` work», но MCP-имена многословных
команд не проходят:

```json
[{"cmd":"question_set_info","args":{"ref":"r1.t1.q1","comment":"…"}}]
```

→ `apply.unknownCommand: unknown command "question_set_info"`. Работает только
`question set-info` (через дефис). Агент, который копирует имена инструментов из
`tools/list`, получает отказ. Затронуты `*_set_info`, `*_set_type`, `*_set_price`,
`*_set_text`, `*_set_content`, `*_set_answers`, `*_set_answer_type`,
`*_set_answer_content` и другие имена, где после второго слова стоит дефис.
`theme_add` и `question_duplicate` проходят, потому что совпадают с CLI-именем.
Нормализация `[._]` → пробел не превращает `set_info` в `set-info`.

**5.3. Финал 2 темы × 5 вопросов противоречит формату SIGame.**
Сценарий K09 требует 2 темы × 5 вопросов «в каждом раунде», включая финал. Валидатор
отвечает `final.extraQuestions`: «В теме финала 5 вопросов; играется только первый».
Все цены финала равны 0, поэтому добавляется `theme.duplicatePrice` на каждую тему.
Ошибок нет, но пакет неиграбелен в финале в заявленном виде.

Варианты, нужно решение владельца:

- A. финал 2 темы × 1 вопрос (как в SIGame), сценарий читать как «2 раунда 2×5 плюс
  финал»; `validate` без предупреждений финала;
- B. оставить буквальные 2×5 и принять 4 предупреждения как ожидаемые для приёмки.

В отчёте выполнен вариант B, чтобы не отклоняться от текста тикета.

**5.4. Дублирования темы нет ни в CLI, ни в UI.**
Сценарий просит «дублировать тему», но в реестре есть только `question duplicate`; в
UI дублирования темы тоже нет (`docs/research/cli-audit.md`, 1.2). Шаг не выполнен.
Варианты: добавить `theme_duplicate` в реестр и UI или убрать дублирование темы из
сценария K09.

### Низкая

**5.5. `ops <name>` и `ops --example` обещаны в `docs/cli.md`, но не реализованы.**
`docs/cli.md` (раздел «Сырой уровень») говорит, что `ops [<name>] [--example]` остаются.
Фактически `ops round.add` падает с `too many arguments`, `--example` неизвестен.
Схему и примеры можно получить через `help <cmd>` / `help --json`, поэтому это
неудобство, не блокер.

**5.6. `package.unpackedTooLarge` срабатывает на маленьком текстовом пакете.**
Сразу после `new` и `package set` пустой пакет даёт warning: `unpacked 1388` против
`package 293`. Предупреждение повторяется после каждой мутации и маскирует реальные
проблемы. Причина — оценка распакованного `content.xml` против сжатого `.siq`; для
текстовых пакетов соотношение >2 нормально.

**5.7. Внутренние ops всё ещё принимаются через `op` (дыра 17).**
`op internal.siq --ops '{"op":"_media.rename",…}'` вернул `ok:true` и переименовал
`Images/flag.png` в `renamed.png`. `docs/cli.md` обещает отклонять имена `_…`.

**5.8. Локализация неполная.**
`--lang ru` переводит `validate`, `info`, успешные сообщения и заголовок help, но
описания команд в help и ошибки CLI остаются английскими:

```text
siqraft show r9 --file probe.siq --lang ru
siqraft: Node not found: r9. Did you mean: r1, r2, r3?
hint: Nearest existing paths: r1, r2, r3.
```

**5.9. `changed[]` дублирует один и тот же узел.**
`question add` в CLI возвращает два одинаковых элемента `{id,path}` на один вопрос:
создание и заполнение полей. Контракт не нарушен, но потребителю нужно дедуплицировать.

**5.10. Старое описание `--json` у legacy-команд.**
`siqraft op --help` и `siqraft new --help` печатают «print the raw query result as JSON»,
хотя верхний help и `docs/cli.md` обещают машиночитаемый вывод и для мутаций.

## 6. Решения, которые нужны

1. Финал: 2×1 (вариант A) или буквальные 2×5 с предупреждениями (вариант B, выполнен).
2. Дублирование темы: добавить команду или убрать шаг из K09.
3. Семантика `id` в file-режиме: скрыть, пометить как временный или стабилизировать.
4. `ops <name>`/`--example`: реализовать или убрать обещание из `docs/cli.md`.
5. Внутренние ops: запретить в `op` или задокументировать как аварийный выход.

## 7. Воспроизведение и артефакты

Временные артефакты (вне репозитория):

- `/tmp/k09/cli/capitals.siq` — пакет, собранный CLI;
- `/tmp/k09/cli/r1t2-steps.json`, `r2-steps.json`, `final-steps.json` — шаги `apply`;
- `/tmp/k09/mcp-out/capitals.siq` — пакет, собранный только через MCP;
- `/tmp/k09/mcp-out/transcript.jsonl` — все вызовы MCP с аргументами и ответами;
- `/tmp/k09/run-mcp.mjs` — MCP-клиент для walkthrough;
- `/tmp/k09/live-transcript.txt` — вывод live CLI;
- `/tmp/k09/live-mcp-transcript.txt` — вывод live MCP;
- `/tmp/k09/run-live.mjs`, `/tmp/k09/run-live-mcp.mjs` — live-харнессы;
- `/tmp/k09/http/flag.png` — файл для тестового HTTP-сервера на `127.0.0.1:8799`.

Проверенные команды:

```sh
npx tsc -b
node packages/cli/dist/main.js --help
node packages/cli/dist/main.js help --json
node packages/cli/dist/main.js new /tmp/k09/cli/capitals.siq --name "Столицы Европы" --json
node packages/cli/dist/main.js apply --steps "$(cat /tmp/k09/cli/r1t2-steps.json)" --file /tmp/k09/cli/capitals.siq --json
node packages/cli/dist/main.js media add fixtures/examples/media/flag.png --category Images --file /tmp/k09/cli/capitals.siq --json
node packages/cli/dist/main.js validate /tmp/k09/cli/capitals.siq --json
node packages/cli/dist/main.js op /tmp/k09/cli/internal.siq --ops '{"op":"_media.rename","params":{"category":"Images","name":"flag.png","newName":"renamed.png"}}' --json
node /tmp/k09/run-mcp.mjs
node /tmp/k09/run-live.mjs
node /tmp/k09/run-live-mcp.mjs
```
