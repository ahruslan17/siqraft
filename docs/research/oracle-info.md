# R-ORACLE-INFO — `<info>` после `<global>` и типизированный script-step в SIPackages

Спайк по [R-ORACLE-INFO](../tickets/R-ORACLE-INFO.md). Код продукта не менялся,
процессы и данные владельца не трогались. Дата проверки: 2026-12-10.

Источник SI — клон `~/.cache/siqraft/SI-r2`, SHA
`5bf9de66301c08d9a8bb35726d741bf15f2b4cbc` (SIPackages 7.13.12). Ссылки на код
даны как `SI:<путь>:<строка>`. Проверки: `make oracle`, `make oracle-smoke`,
`oracle dump/check/play`, временные `.siq` в `~/.cache/siqraft/roracle.*`;
точечно `vitest` по `packages/core/src/xml/read.test.ts` (32 теста) и временный
repro-тест нашего читателя (2 теста, удалён после прогона).

## Краткий вывод

1. **`<info>` сразу после непустого `<global>` — баг чтения SIPackages.**
   Наш писатель не нарушает формат: он пишет элементы в том же порядке, что и
   `Package.WriteXml`, и XSD это допускает. Но для типового текстового пака с
   global-авторами и плашкой (`global` есть, `<files>` нет) наш вывод попадает
   ровно в триггер, и настоящий SIGame теряет весь `package.info`: авторов,
   комментарии (включая плашку), источники. Это касается реальных игроков.
2. **Типизированный `script-step` — тоже баг SIPackages.** Любой `<step>` с
   атрибутом `type` (включая явный `type="showContent"`) заставляет читатель
   съесть остаток документа. Наш писатель воспроизводит это только для
   импортированных скриптов: ни одна продуктовая операция скрипты не создаёт.
   Безопасного обхода на нашей стороне нет.
3. **Тест R-CREDIT-1 не ошибается в ожиданиях, но сужает покрытие.** Он честно
   обходит оба дефекта (финальный раунд, пустой `global`), поэтому не проверяет
   самый частый вид пака с плашкой. Это пробел покрытия, а не ложное утверждение.
4. **Для пункта 1 есть безопасный обход форматом** — текстовый разделитель
   между `</global>` и `<info>`. Атомарный тикет — в §4. Для пункта 2 обхода нет;
   его нужно оставить как дефект SIPackages.

## 1. Минимальные воспроизведения

### 1.1. `<info>` сразу после непустого `<global>`

Минимальный `content.xml` (одна строка, без пробелов между `</global>` и
`<info>`; хвост с раундом нужен, чтобы показать: вопросы при этом не теряются):

```xml
<?xml version="1.0" encoding="utf-8"?><package name="Repro" version="5" xmlns="https://github.com/VladimirKhil/SI/blob/master/assets/siq_5.xsd"><global><Authors><Author id="a1"><Name>Имя</Name></Author></Authors></global><info><authors><author>@a1</author></authors><comments>Сделано в Siqraft</comments></info><rounds><round name="R"><themes><theme name="T"><questions><question price="100"><params><param name="question" type="content"><item>Вопрос</item></param></params><right><answer>Ответ</answer></right></question></questions></theme></themes></round></rounds></package>
```

`oracle dump` (сокращено; полный дамп — `siqraft-dump/1`):

```json
{
  "package": {
    "global": {
      "authors": [{ "id": "a1", "name": "Имя", "secondName": "", "surname": "", "country": "", "city": "" }],
      "sources": []
    },
    "info": { "authors": [], "sources": [], "comments": "", "showmanComments": "" },
    "rounds": [{ "name": "R", "themes": [{ "name": "T", "questions": [{ "price": 100, "right": ["Ответ"] }] }] }]
  }
}
```

`oracle check` — `{"ok":true,"errors":[]}`; `oracle play --rules simple` —
`ok: true`, `questionsPlayed: 1`, `questionsTotal: 1`. То есть oracle сообщает
«всё хорошо», хотя `info` уже потерян: проверка идёт по тому же усечённому
дереву.

Наш читатель этот файл читает полностью: `info.authors = ["@a1"]`,
`info.comments = "Сделано в Siqraft"`, один вопрос. Временный repro-тест на
`readPackage` прошёл; постоянный тест на совместное чтение
`global`/`files`/`info` — `packages/core/src/xml/read.test.ts:386-393`.

**Пишет ли такое наш писатель.** Да, для обычного пака с авторами в `global` и
без медиа. `writePackage` выводит `global`, затем `files` (только при непустых
хешах), затем `info` и `rounds`, без каких-либо разделителей:
`packages/core/src/xml/write.ts:151-205`, `writeInfo` —
`packages/core/src/xml/write.ts:248-268`. Порядок совпадает с SIPackages
(`SI:src/Common/SIPackages/Package.cs:439-451`), а XSD разрешает произвольный
порядок (`xs:all`, `SI:assets/siq_5.xsd:7`). То есть это не нарушение формата,
а именно попадание в баг читателя.

Точный триггер проверен вариантами одного файла:

| Файл | `global` | `<files>` | `<info>` | `oracle dump` |
| --- | --- | --- | --- | --- |
| `a-tight` | непустой | нет | непустой | `info` потерян |
| `a-ws` | непустой | нет | непустой | `info` сохранён (`\r\n` между `</global>` и `<info>`) |
| `a-files` | непустой | есть | непустой | `info` сохранён |
| `a-info-only` | нет | нет | непустой | `info` сохранён |
| `c-global-rounds-tight` | непустой | нет | нет | оба раунда и оба вопроса сохранены |

Отсюда видно: теряется не «всё после `global`», а ровно тот элемент, который
стоит следующим и требует отдельной ветки разбора. `rounds` выживают, потому
что `Package.ReadXml` обрабатывает не только контейнер `rounds`, но и элементы
`round` (`SI:src/Common/SIPackages/Package.cs:337-359`).

**Причина по исходникам SI.** `GlobalData.ReadXml` на `</global>` сам делает
`reader.Read()` и возвращается (`SI:src/Common/SIPackages/GlobalData.cs:55-59`).
Ветка `global` в `Package.ReadXml` не сбрасывает флаг `read`
(`SI:src/Common/SIPackages/Package.cs:323-326`), поэтому цикл
(`Package.cs:301`) делает ещё один `reader.Read()`. Если следующим узлом был
`<info>`, он пропускается как элемент; его дочерние узлы не разбираются.
Если медиа есть, `<files>` обычно стоит между `global` и `info`, и `info`
выживает; пропуск `<files>` при чтении не виден, потому что хеши пересчитываются
из медиа при сохранении. Поэтому потеря `info` — это сценарий «global + `info`
без `files`». У `pack4-07.siq` из SI `files` нет: `<info>` идёт сразу после
`</global>`, и oracle теряет автора пакета `gray` (это уже зафиксировано в
`packages/core/src/compat/oracle.test.ts:120-125`).

### 1.2. Типизированный `script-step`

Минимальный `content.xml` (первый вопрос со скриптом, второй — обычный):

```xml
<?xml version="1.0" encoding="utf-8"?><package name="Repro" version="5" xmlns="https://github.com/VladimirKhil/SI/blob/master/assets/siq_5.xsd"><rounds><round name="R"><themes><theme name="T"><questions><question price="100"><script><step type="accept"><param name="answer" type="content"><item>Scripted</item></param></step></script><params /><right><answer>A</answer></right></question><question price="200"><params><param name="question" type="content"><item>Second</item></param></params><right><answer>B</answer></right></question></questions></theme></themes></round></rounds></package>
```

`oracle dump` (сокращено):

```json
{
  "questions": [
    {
      "price": 100,
      "script": [
        {
          "type": "accept",
          "params": [
            { "name": "answer", "kind": "content", "items": [{ "value": "Scripted" }] },
            { "name": "question", "kind": "content", "items": [{ "value": "Second" }] }
          ]
        }
      ],
      "params": [],
      "right": [""]
    }
  ]
}
```

Второго вопроса нет; параметр `question` второго вопроса «приклеился» к первому
шагу; `right` первого вопроса тоже потерян. `oracle check` — ok, `oracle play
--rules simple` — `ok: true`, `questionsTotal: 1` (хотя в файле два вопроса).
Потеря снова невидима для `check`/`play`.

Наш читатель сохраняет два вопроса, `right` первого (`["A"]`) и типизированный
шаг. Временный repro-тест прошёл; постоянное покрытие скриптов —
`packages/core/src/xml/read.test.ts:200-215`.

**Причина по исходникам SI.** `Step.ReadXml` вызывает
`reader.MoveToAttribute("type")` (`SI:src/Common/SIPackages/Step.cs:80-85`).
После этого `reader.LocalName` — имя атрибута `type`, а не элемента `step`.
`StepParameters.ReadXml` запоминает `parentTagName = reader.LocalName`
(`SI:src/Common/SIPackages/StepParameters.cs:25`) и выходит только на
`EndElement` с этим именем (`StepParameters.cs:61-66`). `</type>` не существует,
поэтому чтение идёт до конца документа, собирая все встреченные `<param>` в
один шаг. Поэтому `type="showContent"`, записанный явно, тоже ломает чтение:
`MoveToAttribute` находит атрибут, даже если значение совпадает с умолчанием.

**Пишет ли такое наш писатель.** Только если в модели уже есть скрипт:
`write.ts:295-302` пишет `<script>` при `question.script !== null` и опускает
`type` только для `showContent`. Продуктовые операции создают вопросы с
`script: null` (`packages/core/src/ops/structural.ts:354`); операций, создающих
скрипты, нет. Значит, паки, собранные Siqraft с нуля, дефектом №2 не страдают.
Он проявляется при открытии и пересохранении чужого пака со скриптами — но
такой пак SIGame не прочитает и в исходном виде. Если все шаги скрипта —
`showContent`, наш писатель опускает `type`, и такой файл oracle читает; любой
другой тип шага оставляет дефект.

## 2. Вердикт: SIPackages, писатель или тест

| Вопрос | Вердикт | Основание |
| --- | --- | --- |
| `<info>` после `</global>` | **Баг SIPackages**, не формата и не писателя | `GlobalData.cs:55-59` + `Package.cs:301-326`: лишний `reader.Read()`; наш порядок совпадает с `Package.cs:439-451`, XSD — `xs:all` |
| Типизированный script-step | **Баг SIPackages** | `Step.cs:80-85` + `StepParameters.cs:25,61-66`: имя родителя берётся у атрибута |
| Почему тест R-CREDIT-1 выглядит «зелёным» | **Не ошибка теста, а узкое покрытие** | `package.oracle.test.ts:215-235` убирает `global` и первый раунд; оба дефекта обойдены, а не проверены |

Наш писатель не является первопричиной: он повторяет вывод SIPackages. Но
именно его типовой вывод (global-авторы, `info` без медиа) попадает в триггер
№1, поэтому «писатель не виноват» не означает «игроки не пострадали».

## 3. Кого это касается

**SIGame desktop — да, подтверждено.** Пакет читается через
`SIDocument.Load` (`SI:src/SIGame/SIGame.ViewModel/PackageSources/PackageProvider.cs:22`),
дальше SICore берёт `Package.Info.Authors` и `Package.Info.Comments`:
`SI:src/SICore/SICore/Clients/Game/GameController.cs:4256`,
`GameController.cs:4314-4317`, а также авторов в итогах игры —
`GameController.cs:138`. Если `info` потерян, игроки не увидят авторов пакета,
комментарии и плашку «Сделано в Siqraft» (она лежит в `info.comments`).
Вопросы при дефекте №1 не теряются.

**SIGame Online — не подтверждено.** Клиент отправляет `.siq` на сервер
(`SIOnlineViewModel.cs:780-829`), серверная часть и SIContent вне этого
репозитория. Если сервер разбирает пакет тем же SIPackages, потеря будет той
же; проверять это по доступному коду нельзя.

**SIQuester — тот же SIPackages.** Редактор использует `SIDocument.Load`
(`SI:src/SIQuester/SIQuester.ViewModel/Workspaces/MainViewModel.cs:444`), поэтому
при открытии и сохранении пака с global-авторами и `info` без медиа он также
потеряет `info`. Это не только про игроков.

**Что есть в фикстурах:**

| Фикстура | Что с ней | Затронута |
| --- | --- | --- |
| `~/.cache/siqraft/fixtures-external/src/SIGame/SIGame/Data/pack4-07.siq` | официальный пак из SI: непустой `global`, сразу за ним `<info><authors><author>gray</author></authors></info>`, `<files>` нет | да, №1; oracle теряет `package.info`, тест уже терпит это в `oracle.test.ts:120-125` |
| `fixtures/si/ScriptTest.xml`, `~/.cache/siqraft/fixtures-built/ScriptTest.siq` | первый шаг — явный `type="showContent"`, второй — `type="accept"` | да, №2; read/roundtrip пропущены в `oracle.test.ts:108-119` |
| `fixtures/si/GlobalDataTest.xml`, `fixtures-built/GlobalDataTest.siq` | есть `global`, но нет `info` | нет: `info` нечего терять |
| `fixtures/si/test.siq` | нет пары `global` + `info` | нет |
| Паки, собранные нашим писателем в фикстурах | пары `global` + `info` без медиа нет | **не покрыто** |

Отдельно: в R-CREDIT-1 пак для oracle собирается без global-авторов и только из
финального раунда (`packages/core/src/compat/package.oracle.test.ts:215-235`).
Поэтому самый частый вид пака с плашкой — обычный раунд, global-авторы,
`info.comments` с плашкой, без медиа — oracle-тестом не проверяется.

## 4. Тикет на фикс пункта 1

**R-ORACLE-INFO-FIX — разделитель между `</global>` и `<info>` в писателе**

**Проблема.** SIPackages на пине `5bf9de6` пропускает элемент сразу после
`</global>` из-за лишнего `reader.Read()` (`GlobalData.cs:55-59`,
`Package.cs:301-326`). Наш писатель для пака с global-авторами и `info` без
медиа выдаёт `</global><info>` без разделителя, поэтому SIGame и SIQuester
теряют `package.info`. Это ломает плашку и метаданные авторов у реальных
игроков.

**Scope.** `packages/core/src/xml/write.ts`, `write.test.ts`,
`write.oracle.test.ts`, `packages/core/src/compat/package.oracle.test.ts`,
`docs/format/content-xml.md` (§8 или §12). Модель, читатель, операции и
валидатор не меняются.

**Изменение.** Если `global` непустой, `info` непустой и `fileHashes` пуст,
поставить один текстовый разделитель `\r\n` между `</global>` и `<info>`
(или сразу после `</global>`, если следом идёт `info`). Во всех остальных
случаях вывод не меняется. В коде — комментарий со ссылкой на
`GlobalData.cs:55-59` и этот документ.

**Приёмка.**

- [ ] Пакет с непустыми `global.authors`, `info.comments` (плашка), одним
      обычным раундом и типизированными вопросами без `script` (например,
      `stake`/`noRisk`) и без медиа пишется как
      `...</global>\r\n<info>...`; остальные байты не меняются.
- [ ] `oracle dump` этого файла содержит `package.global.authors` и
      `package.info.comments` с плашкой; `dumpDifferences(dumpPackage(pkg),
      oracleDump(file))` пуст.
- [ ] `oracle check` — ok, `oracle play --rules all` — `ok: true`, без
      `unsupported`, `missingMedia`, `errors`, `stepLimitHit`.
- [ ] R-CREDIT-1 oracle-тест перестаёт убирать `global` и первый раунд: пак
      собирается с global-авторами, плашкой и обычным раундом с типизированными
      вопросами; проверяются `ru` и `en`.
- [ ] Новый unit/golden-тест фиксирует разделитель; пакеты без `global`, без
      `info` и с непустыми `files` побайтово не меняются.
- [ ] Сырой минимальный `<global><info>` без разделителя остаётся в тесте или
      документации как доказательство дефекта SIPackages: его oracle
      по-прежнему читает неверно, и это не «чинится» подгонкой фикстуры.
- [ ] `make oracle-test` и `make fmt-check` зелёные; точечный
      `vitest --maxWorkers=4` зелёный.

**Проверки после фикса.** `make oracle`, `make oracle-test`,
`make fmt-check`, точечно `packages/core/src/compat/package.oracle.test.ts` с
`SIQRAFT_ORACLE=1`, плюс `oracle dump/check/play` на собранном пакете.

**Риск и откат.** Единственное намеренное расхождение с `oracle reemit` — один
текстовый узел в случае `global` + `info` без `files`. XSD это разрешает
(`xs:all`), SIPackages и SIQuester пробельные узлы игнорируют; проверено
`oracle dump` на `a-ws` (info сохраняется). Если C04 получит фикстуру с этой
формой, тест нужно дополнить явным исключением, чтобы расхождение было видно,
а не случайно скрыто. Откат — удалить вставку разделителя и соответствующие
тесты.

**Не входит в тикет.** Дефект №2 (типизированный script-step) — обхода нет,
менять писатель нельзя без потери семантики; это отдельное решение про
предупреждение валидатора и/или issue в SI. Перестановка `info`/`global` и
изменение `KNOWN_ORACLE_DEFECTS` для `pack4-07` тоже не входят.

## 5. Открытые вопросы

- Нужен ли валидатору код предупреждения для паков с `script`, где есть шаг с
  `type` не `showContent`? Сейчас Siqraft такие паки только пересохраняет; без
  предупреждения пользователь не узнает, что SIGame 7.13.12 их не прочитает.
- Использует ли сервер SIGame Online тот же SIPackages? По доступному
  репозиторию не подтверждается.
- Сообщать ли дефекты upstream в VladimirKhil/SI; если да, приложить оба
  минимальных файла из §1.
