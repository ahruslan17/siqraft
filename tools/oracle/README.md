# oracle — эталон SIPackages

Консольное приложение на библиотеке SIPackages. Служит автоматическим эталоном
совместимости для `core` (INV-F1, INV-F3, C04, C07).

## Команды

```
oracle dump <file.siq>              # канонический дамп в stdout, docs/format/dump.md
oracle check <file.siq>             # JSON {ok, errors[]}; exit 0 — ok, 1 — ошибки
oracle play <file.siq> [--rules simple|classic|all] [--trace]
                                    # прогон движком SIGame, JSON; exit 0 — ok, 1 — ошибки
oracle reemit <in.siq> <out.siq>    # загрузить SIDocument и сохранить в новый файл
oracle content-xml <file.siq>       # сырые байты content.xml из архива
```

`check` обходит всё дерево пакета и проверяет только внутренние ссылки на медиа
(`isRef="True"`). Отсутствующая запись даёт ошибку:

```json
{"ok":false,"errors":[{"code":"media.missing","path":"rounds[0].themes[0].questions[0].params.question.items[0]","value":"missing.png"}]}
```

Путь узла — индексы от корня пакета; `package.logo` — логотип пакета.

## play

`play` проходит пакет движком SIGame (`SIEngine` + `SIEngine.Core`) от начала до
конца и пишет отчёт JSON:

```json
{"ok":false,"results":[{"rules":"simple","rounds":2,"questionsPlayed":22,"questionsTotal":24,
"unsupported":["rounds[0].themes[0].questions[9]"],"finalPlayed":true,
"missingMedia":["sample-boat-400x300.png"],"errors":[],"stepLimitHit":false}]}
```

- `--rules simple` — `WellKnownGameRules.Simple` (`Sequential`, без тем игры).
- `--rules classic` — `WellKnownGameRules.Classic` (`SelectByPlayer`, с темами игры).
  Это единственный классический набор в `WellKnownGameRules`; `Quiz` и `TurnTaking`
  задают другие типы вопросов и для этой проверки не подходят.
- `--rules all` (по умолчанию) — оба набора в одном отчёте.

Движок играет с `PlaySpecials = true`. Обработчики-автоматы выбирают первый
доступный вопрос, в финале удаляют темы до одной, а содержимое вопроса
«докручивают» без ожидания таймеров. Защита от бесконечного цикла — лимит шагов
`50 × questionsTotal + 1000`; если движок не дошёл до `None`, ставится
`stepLimitHit`.

Поля отчёта:

- `rounds` — сколько раундов движок начал играть;
- `questionsPlayed` — сколько вопросов дошло до `OnQuestionStart`;
- `questionsTotal` — сколько вопросов с ценой не `-1` есть в пакете;
- `unsupported` — пути вопросов, тип которых движок не поддерживает (нет скрипта);
- `finalPlayed` — был ли сыгран вопрос финального раунда (`final`/`themeList`);
- `missingMedia` — значения ссылок, для которых `TryGetMedia` вернул `null` (только
  `ContentItem`, реально отданные обработчику: содержимое вопроса, ответа и
  вариантов ответа; логотип пакета не проверяется);
- `errors` — исключения движка;
- `stepLimitHit` — сработала ли защита от бесконечного цикла.

`ok` истинно, только если во всех прогонах пусты `unsupported`, `missingMedia`,
`errors` и `stepLimitHit` ложно. `questionsPlayed < questionsTotal` нормально:
финал играет один вопрос одной темы, а темы без имени или без вопросов
пропускаются.

Если у вопроса нет скрипта и его тип не поддерживается, он попадает в
`unsupported` и всё равно играется скриптом по умолчанию для раунда — чтобы
проверить остаток пакета, медиа и финал. Такой прогон остаётся `ok: false`.

## play --trace

`--trace` заменяет отчёт трассой шагов движка:

```json
{"ok":true,"traces":[{"rules":"classic","ok":true,"steps":[
{"kind":"package","name":"Пример пакета","rounds":3},
{"kind":"roundStart","roundIndex":0,"name":"Разминка","type":"standart","strategy":"SelectByPlayer"},
{"kind":"questionSelected","roundIndex":0,"themeIndex":0,"questionIndex":0},
{"kind":"questionType","questionType":"simple","isDefault":true},
{"kind":"content","phase":"question","last":true,
 "items":[{"type":"text","placement":"screen","value":"Столица Франции?"}]},
{"kind":"ask","mode":"button","duration":0},
{"kind":"rightAnswerShown","text":"Париж"},
{"kind":"content","phase":"answer","last":true,
 "items":[{"type":"text","placement":"screen","value":"Париж"}]}
]}]}
```

Правило `--rules` то же, что у отчёта (`all` по умолчанию). Порядок шагов —
порядок `MoveNext` и колбэков `ISIEnginePlayHandler` /
`IQuestionEnginePlayHandler`.

Обработчик трассы выбирает минимальную доступную клетку (сначала меньший
индекс темы, затем вопроса). Поэтому вопросы идут как в предпросмотре — тема за
темой, вопрос за вопросом, — и порядок не зависит от перебора `HashSet` в
`SelectByPlayerStrategy`. Для трассы включён `ShowRight = true` (в отчёте
`play` — `false`): видны текст правильного ответа и пачки `answer`. Без
`answer` движок подставляет первый правильный ответ текстом.

Шаги (`kind`):

- `package` — `name`, `rounds`;
- `gameThemes` — `themes` (только classic, `ShowGameThemes`);
- `roundStart` — `roundIndex`, `name`, `type`, `strategy`;
- `roundThemes` — `roundIndex`, `themes[{themeIndex, name}]` (табло classic);
- `table` — `roundIndex`, `available[{themeIndex, questionIndex}]` — доступные
  клетки перед выбором (только classic);
- `themeList` — `roundIndex`, `themes[{themeIndex, name}]`, `willPlayAllThemes`,
  `isFirstPlay` (финальный раунд);
- `themeDeleted` — `roundIndex`, `themeIndex` (финал, если тем больше одной);
- `questionSelected` — `roundIndex`, `themeIndex`, `questionIndex`;
- `questionType` — `questionType`, `isDefault`;
- `content` — `phase` (`question`/`answer`), `last`,
  `items[{type, placement, value}]`; одна пачка на каждый `waitForFinish`, как
  в `ShowContent`;
- `ask` — `mode`, `duration`;
- `rightAnswerShown` — `text` (первый правильный ответ или подпись варианта);
- `roundSkip` — `roundIndex`, `strategy` (раунд пропущен: нет играбельных вопросов);
- `roundEnd` — `roundIndex`, `reason` (`Completed`/`Timeout`/`Manual`);
- `gameEnd` — конец пакета;
- `unsupportedQuestion` — `roundIndex`, `themeIndex`, `questionIndex`
  (движок не поддерживает тип вопроса);
- `error`, `stepLimitHit` — сбой прогона; тогда `ok: false` и код выхода 1.

В simple-трассе нет `gameThemes`, `roundThemes` и `table`: движок
`SequentialStrategy` их не вызывает. Для сравнения с предпросмотром берите
`--rules classic`.

Финал: движок удаляет темы, пока не останется одна, и играет первый вопрос
первой играбельной темы. Предпросмотр показывает список всех играбельных тем и
проходит первый вопрос каждой из них (PV02: вычёркивание не симулируется).
Поэтому `themeList` перечисляет все играбельные темы, а `questionSelected`
финала — только одну. Это документированное расхождение, а не ошибка.

`rightAnswerShown` для `secretNoQuestion` не появляется: скрипт заканчивается
`Accept` без показа ответа.

## Тесты

`tools/oracle/Oracle.Tests` — xunit-проект на фикстурах
`fixtures/examples/example.siq` и `fixtures/si/test.siq`. Проверяет порядок
шагов, детерминизм, поля пачек содержимого, финальный раунд и неизменность
отчёта `play`.

```bash
tools/oracle/test.sh
```

Скрипт берёт клон SI из `SI_REPO` (по умолчанию `$HOME/.cache/siqraft/SI-r2`).
Вручную:

```bash
dotnet test tools/oracle/Oracle.Tests \
  -c Release -p:SiRepoPath="$HOME/.cache/siqraft/SI-r2"
```

## .NET SDK

Нужен .NET SDK 10 (`net10.0`). Если на хосте его нет, поставьте в домашний каталог
без sudo:

```bash
curl -sSL https://dot.net/v1/dotnet-install.sh -o /tmp/dotnet-install.sh
bash /tmp/dotnet-install.sh --channel 10.0 --install-dir "$HOME/.dotnet"
export PATH="$HOME/.dotnet:$PATH"
```

`Makefile` сам предпочитает `~/.dotnet/dotnet`, если он есть, иначе берёт `dotnet`
из `PATH`.

## SIPackages

Пин из `docs/format/container.md` §10 п. 11 — SIPackages 7.13.12 на SHA
`5bf9de66301c08d9a8bb35726d741bf15f2b4cbc`. Версии 7.13.12 в NuGet нет
(есть 7.13.7 и 7.14.0), поэтому проект ссылается на исходники клона SI:

```xml
<ProjectReference Include="$(SiRepoPath)/src/Common/SIPackages/SIPackages.csproj" />
```

`SiRepoPath` по умолчанию — `$HOME/.cache/siqraft/SI-r2`. Другой клон задаётся
свойством MSBuild:

```bash
dotnet build -c Release tools/oracle -p:SiRepoPath=/path/to/SI
make oracle SI_REPO=/path/to/SI
```

Клон должен быть на SHA `5bf9de66301c08d9a8bb35726d741bf15f2b4cbc`.

## Сборка и смоук

```bash
make oracle            # dotnet build -c Release tools/oracle
make oracle-smoke      # dump + check + reemit + сравнение дампов
make oracle-play-smoke # play на test.siq, SIGameTest*.siq и испорченной копии
```

Смоук берёт `.siq` из клона SI:
`test/Common/SIPackages.Tests/SIGameTestNew.siq`. Другой файл задаётся переменной
`ORACLE_SMOKE_FILE`, другой клон — `SI_REPO`.

`oracle-play-smoke` пишет отчёты в
`/home/ruslan/personal/siqraft/Artifacts/T02b/` (переопределяется
`PLAY_ARTIFACTS_DIR`). `test.siq` должен дать `ok: true`. `SIGameTest.siq` и
`SIGameTestNew.siq` из SI содержат вопрос типа `custom` без скрипта, поэтому дают
`ok: false` с `unsupported: ["rounds[0].themes[0].questions[9]"]`; смоук проверяет
именно это. Испорченная копия получается удалением из ZIP одного медиа,
на которое ссылается вопрос, и должна дать `missingMedia`.
