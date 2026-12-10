# content.xml — формат пакета SIGame (v5)

Норматив для чтения и записи `content.xml`, совпадающих с SIPackages.
Ссылки вида `src/...:N` — путь от корня репозитория SI и номер строки на SHA ниже.
Тесты цитируются как `test/...`.

## 1. Источник

| Параметр | Значение |
| --- | --- |
| Репозиторий | `https://github.com/VladimirKhil/SI`, лицензия MIT (`LICENSE`) |
| SHA | `5bf9de66301c08d9a8bb35726d741bf15f2b4cbc` (2026-12-06, `SIQuester: handle new round and question types`) |
| Проект | `src/Common/SIPackages/SIPackages.csproj`, `net10.0` |
| Версия NuGet `SIPackages` | `7.13.12` — `Directory.Build.props:6` (`$(SIGameVersion)`) |
| Версия формата | `5.0` — константы `src/Common/SIPackages/Package.cs:20`, потолок `Package.cs:25` |

Пакет `.siq` — zip. `content.xml` лежит в корне архива
(`src/Common/SIPackages/SIDocument.cs:20`), рядом `Texts/authors.xml`
(`SIDocument.cs:21`), `Texts/sources.xml` (`SIDocument.cs:22`), маркер `quality.marker` (`SIDocument.cs:23`) и
каталоги медиа `Images`, `Audio`, `Video`, `Html`
(`src/Common/SIPackages/CollectionNames.cs:18,23,28,33`).
Авторы и источники v4 живут в отдельных файлах и при загрузке переносятся
в `global` (`SIDocument.cs:302-322`, `SIDocument.cs:335-355`).

## 2. Корень `package`

Корень пишется с пространством имён
`https://github.com/VladimirKhil/SI/blob/master/assets/siq_5.xsd`
(`Package.cs:383`); оно объявляется в самом элементе и попадает
в конец списка атрибутов (так записан `test/Common/SIPackages.Tests/SIGameTestNew.siq`).
Читатель namespace не проверяет — сравнение по `LocalName` (`Package.cs:308`).

| Атрибут | Тип | Обяз. | По умолчанию при чтении | Как пишется |
| --- | --- | --- | --- | --- |
| `name` | string | да, всегда | `""` (`Package.cs:239`) | всегда, даже пустой (`Package.cs:384`) |
| `version` | double | да, всегда | `5.0` (`Package.cs:30`, `Package.cs:243-251`) | `Math.Max(5.0, Version)` (`Package.cs:385`); `>5` → исключение (`Package.cs:245-248`) |
| `id` | string | нет | `""` (`Package.cs:35`) | если непустой (`Package.cs:387-390`) |
| `restriction` | string | нет | `""` (`Package.cs:37`) | если непустой (`Package.cs:392-395`) |
| `date` | string (произвольная) | нет | `""` (`Package.cs:160`) | если непустой (`Package.cs:397-400`) |
| `publisher` | string | нет | `""` (`Package.cs:58`) | если непустой (`Package.cs:402-405`) |
| `contactUri` | string | нет | `""` (`Package.cs:78`) | если непустой (`Package.cs:407-410`) |
| `difficulty` | int 0..10 | нет | `5` (`Package.cs:98`) | если `>0` (`Package.cs:412-415`), т. е. по умолчанию пишется `difficulty="5"` |
| `logo` | string | нет | `""` (`Package.cs:117`) | если непустой (`Package.cs:417-420`); значение может быть ссылкой `@файл` (`Package.cs:140-158`) |
| `language` | string | нет | `""` (`Package.cs:179`) | если непустой (`Package.cs:422-425`) |

Чтение атрибутов — `Package.cs:239-291`, пустой элемент обрабатывается
отдельно (`Package.cs:293-297`). Порядок атрибутов при записи — как в таблице
(`Package.cs:384-425`), он же виден в `SIGameTestNew.siq`.

## 3. Дерево элементов

Порядок записи — сверху вниз (`Package.cs:427-465`). Элементы-контейнеры
(`tags`, `rounds`, `themes`, `questions`, `authors`, `sources`) пишутся только
при непустом содержимом; читатель их отдельно не разбирает, а спускается к
дочерним элементам.

| Элемент | Атрибуты | Дочерние (порядок записи) | Когда опускается |
| --- | --- | --- | --- |
| `tags` → `tag` | нет | текст | нет тегов (`Package.cs:427-437`) |
| `global` | нет | `Authors`, `Sources` | нет ни авторов, ни источников (`Package.cs:439-444`) |
| `global/Authors` → `Author` | `id` | `Name`, `SecondName`, `Surname`, `Country`, `City` | пустой список (`GlobalData.cs:70-73`) |
| `global/Sources` → `Source` | `id` | `Author`, `Title`, `Year`, `Publish`, `City` | пустой список (`GlobalData.cs:75-78`) |
| `files` → `file` | `name`, `hash` | нет | нет хешей (`Package.cs:446-449`) |
| `info` | нет | `authors`, `sources`, `comments`, `showmanComments` | все четыре пусты (`Serializers/InfoSerializer.cs:84-91,127-128`) |
| `info/authors` → `author` | нет | текст | нет авторов (`InfoSerializer.cs:93-103`) |
| `info/sources` → `source` | нет | текст | нет источников (`InfoSerializer.cs:105-114`) |
| `info/comments` | нет | текст | пустой текст (`InfoSerializer.cs:117-120`) |
| `info/showmanComments` | нет | текст | нет или пусто (`InfoSerializer.cs:122-125`, имя тега `InfoSerializer.cs:12`) |
| `rounds` → `round` | `name`, `type` | `info`, `themes` | нет раундов (`Package.cs:453-463`) |
| `round/themes` → `theme` | `name` | `info`, `questions` | нет тем (`Round.cs:122-132`) |
| `theme/questions` → `question` | `price`, `type` | `info`, `script`, `params`, `right`, `wrong` | нет вопросов (`Theme.cs:87-97`) |
| `question/script` → `step` | `type` | `param` | `Script == null` (`Question.cs:250-255`) |
| `step/param` | `name`, `type`, `isRef` | значение по типу | нет шагов (`Script.cs:73-81`) |
| `question/params` → `param` | `name`, `type`, `isRef` | значение по типу | не опускается: пишется всегда (`Question.cs:257-262`) |
| `param/item` | `type`, `isRef`, `placement`, `duration`, `waitForFinish` | текст | — (`ContentItem.cs:220-254`) |
| `param/numberSet` | `minimum`, `maximum`, `step` | нет | нет значения (`StepParameter.cs:347-351`) |
| `question/right` → `answer` | нет | текст | не опускается (`Question.cs:264-271`) |
| `question/wrong` → `answer` | нет | текст | нет неверных ответов (`Question.cs:273-283`) |

Детали:

- `Author`/`Source` пишутся с пустыми дочерними элементами, если поле `null`
  (`Serializers/AuthorInfoListSerializer.cs:99-104`, `SourceInfoList.cs:105-110`).
- `Year` — `int`, всегда пишется (`SourceInfoList.cs:108`); `Source.id` —
  обязательный атрибут при записи (`SourceInfoList.cs:105`), при чтении отсутствие даёт `null`
  (`SourceInfoList.cs:39`).
- Автор в `info` — строка; ссылка на `global` имеет вид `@<id>` или
  `@<id>#хвост` (`SIDocument.cs:842`, `Core/LinkExtensions.cs:14-64`).
  `SaveXml` разворачивает ссылки в текст, `Save` — нет (`SIDocument.cs:502-525`).
- `files/file@name` — ключ `коллекция/имя`, хеш — SHA-256 в верхнем hex
  (`SIDocument.cs:1053`, `SIDocument.cs:1094-1103`); файлы сортируются по `name`
  (`FileHashInfoList.cs:62`).

## 4. Типы вопросов

Тип — атрибут `type` у `question`; пустая строка — тип по умолчанию
(`Core/QuestionTypes.cs:11`). При записи атрибут опускается, если тип пуст
(`Question.cs:243-246`).

| `type` | Константа | Параметры в `params` (v5) | Источник |
| --- | --- | --- | --- |
| `""` (нет атрибута) | `Default` | `question` | `QuestionTypes.cs:11` |
| `stake` | `Stake` | нет обязательных; цена — атрибут `price` | `QuestionTypes.cs:33` |
| `stakeAll` | `StakeAll` | нет обязательных | `QuestionTypes.cs:38` |
| `secret` | `Secret` | `theme`, `price` (`numberSet`), `selectionMode` | `QuestionTypes.cs:49`, `Question.cs:375-386` |
| `secretPublicPrice` | `SecretPublicPrice` | `theme`, `price` (`numberSet`), `selectionMode` | `QuestionTypes.cs:54`, `Question.cs:375-386` |
| `secretNoQuestion` | `SecretNoQuestion` | `price` (`numberSet`), `selectionMode` | `QuestionTypes.cs:59`, `Question.cs:360-370` |
| `noRisk` | `NoRisk` | нет обязательных | `QuestionTypes.cs:76` |
| `forAll` | `ForAll` | нет обязательных; возможен `completionMode` | `QuestionTypes.cs:87`, `QuestionParameterNames.cs:60` |
| `simple` (только чтение) | `Simple` | нет | `QuestionTypes.cs:16` |

Устаревшие имена, встречающиеся во входных файлах: `auction`, `cat`,
`bagcat`, `sponsored` (`QuestionTypes.cs:28,44,65,71`), `withButton` (`QuestionTypes.cs:22`),
`forYourself` (`QuestionTypes.cs:82`).

Значения параметров типов задаются константами `StepParameterValues`:
`selectionMode` ∈ `any`, `highest`, `allPossible`, `exceptCurrent`
(`Core/StepParameterValues.cs:55-70`); `stakeVisibility` ∈ `visible`, `hidden`
(`StepParameterValues.cs:75,80`); `completionMode` = `firstCorrect` (`StepParameterValues.cs:30`). Иных значений по
умолчанию SIPackages не подставляет: отсутствующий параметр означает
поведение движка, а не значение из этого проекта (`Question.cs:84-227` не
содержит веток с defaults для типов v5).

При апгрейде v4 умолчания задаются кодом: `knows`=`after`, `self`=`false`,
то есть `selectionMode="exceptCurrent"` (`Question.cs:344-354`), а для
`secretNoQuestion` режим выбора тоже выводится из `self`
(`Question.cs:360-370`). Дополнительные параметры вопросов v5, не привязанные
к типу: `answerType` (`text`, `number`, `point`, `select`), `answerOptions`,
`answerDeviation`, `answerDuration`, `completionMode`
(`Core/QuestionParameterNames.cs:16-60`, `Core/StepParameterValues.cs:95-115`).

## 5. Содержимое вопроса

Содержимое хранится в `params`: `question` — тело, `answer` — ответ
(`Core/QuestionParameterNames.cs:11,26`); скрипт — в `script` (`Question.cs:54`).
Значение параметра — один из четырёх видов (`Core/StepParameterTypes.cs:11-29`):

| `type` параметра | Представление | Источник |
| --- | --- | --- |
| `simple` (по умолчанию, атрибут опускается) | текст внутри `param` | `StepParameter.cs:15,306-309,354-356` |
| `content` | список `item` | `StepParameter.cs:320-330` |
| `group` | вложенные `param` | `StepParameter.cs:332-339` |
| `numberSet` | один `numberSet` с атрибутами | `StepParameter.cs:341-352` |

`param@isRef="True"` означает, что текстовое значение — ссылка на параметр
данных (`StepParameter.cs:311-315`), а не простой текст.

Атрибуты `item` (`ContentItem.cs:220-254`):

| Атрибут | По умолчанию | Когда пишется | Значения |
| --- | --- | --- | --- |
| `type` | `text` (`ContentItem.cs:16`) | если не `text` | `text`, `image`, `audio`, `video`, `html` (`Core/ContentTypes.cs:11-31`) |
| `isRef` | `false` (`ContentItem.cs:17`) | если `true` | `True` |
| `placement` | `background` для `audio`, иначе `screen` (`ContentItem.cs:112`) | если явно задан и не равен умолчанию, либо всегда для `audio` (`ContentItem.cs:234-241`) | `screen`, `replic`, `background` (`Core/ContentPlacements.cs:11-21`) |
| `duration` | `00:00:00` (`ContentItem.cs:18`) | если не ноль | `TimeSpan.ToString()`, напр. `00:00:05` |
| `waitForFinish` | `true` (`ContentItem.cs:19`) | только если `false` | `False` |

Текст элемента `item` — либо сам текст, либо (при `isRef`) имя файла внутри
пакета (`ContentItem.cs:60-75`). Имя файла равно имени zip-записи без
каталога коллекции: коллекция выбирается по типу
(`CollectionNames.cs:40-47`), запись создаётся как
`<Collection>/<Uri.EscapeUriString(имя)>`
(`Containers/ZipSIPackageContainer.cs:109-120`), при чтении имя
раскодируется (`ZipSIPackageContainer.cs:27-42`). Внешняя ссылка хранится как значение `item` без `isRef` — так же устроен
`logo` с URL (`Package.cs:149-157`); в v4 это `atom` с URL
(`test/Common/SIPackages.Tests/SIGameTest.siq`, `scenario/atom type="image"`).

`duration` и `waitForFinish` — независимые атрибуты: в v4 `atom@time="-1"`
означал «не ждать», в v5 это `waitForFinish="False"`
(`Question.cs:431-435`).

### 5.1 Имена медиафайлов (X03)

Имя записи — `<коллекция>/<Uri.EscapeUriString(имя)>`: пробел кодируется как
`%20`, кириллица — как UTF-8 `%XX` (примеры в `container.md` §3.1). В `item`
и в `<files name>` пишется исходное имя без экранирования
(`SIDocument.cs:1053`), поэтому `Images/%20.png` на диске и `" .png"` в модели —
это один и тот же файл.

SIPackages на пине SI пробельные имена принимает. Проверено oracle на пакете
siqraft с файлом `Images/%20.png` (ссылка в вопросе и `logo="@ .png"`):
`oracle check` — `ok`, `oracle play` — `ok` для `simple` и `classic`,
`oracle dump` показывает `"value": " .png"` и `"logo": "@ .png"`,
`oracle reemit` сохраняет запись как `Images/%20.png`, а `<files>` — как
`<file name="Images/ .png" ... />`. То же для имени из двух пробелов и для
пробела внутри имени (`pic .png`). Поэтому генератор C13 оставляет такие имена,
а валидатор не считает их ошибкой; чинить нормализацию имён не требуется.

Дефект X03 был не в именах, а в отмене `package.setMeta`: принудительное
удаление медиа (`media.remove { force: true }`) оставляет `logo="@имя"` без
файла — это допустимое состояние, валидатор сообщает `media.missing`. Обратная
операция `package.setMeta` восстанавливала прежний логотип через публичную
проверку ссылки и падала с `media.notFound`. Теперь логотип восстанавливается
сырой внутренней операцией `_package.setLogo` (как `_round.setType` для типа
раунда), а проверка ссылки остаётся только у публичного вызова. Контрпример
fast-check (`seed -419899939`) закреплён в
`packages/core/src/testing/package.regression.test.ts`.

## 6. Раунды

`round@name` пишется всегда (`Round.cs:113`). `round@type` опускается для
`standart` (`Round.cs:115-118`). Значения (`Core/RoundTypes.cs:11-28`):

| Значение | Смысл |
| --- | --- |
| `standart` (по умолчанию) | обычный раунд, атрибут не пишется |
| `final` | финальный раунд; в темах по одному вопросу с `price="0"` |

При чтении `table` → `standart`, `themeList` → `final`
(`Round.cs:102-107`). Отдельного признака «финальный» кроме `type` нет; в
эталонном пакете цена вопроса финала — `price="0"`
(`test/Common/SIPackages.Tests/ThemeDeserializationTests.cs:87-110`), но сам
писатель значение не навязывает (`Question.cs:241`).

## 7. Сериализация

Пишет `SIDocument.SaveCore` → `Package.WriteXml` (`SIDocument.cs:366-370`);
XML-писатель создаётся без настроек: `XmlWriter.Create(stream)`
(`SIDocument.cs:368`, `SIDocument.cs:522`). Отсюда поведение:

| Свойство | Значение | Подтверждение |
| --- | --- | --- |
| Кодировка | UTF-8 с BOM `EF BB BF` | байты `SIGameTestNew.siq` (content.xml) |
| Декларация | `<?xml version="1.0" encoding="utf-8"?>`, затем сразу корень | там же |
| Отступы | нет; форматирующих переводов строк нет — документ пишется одной строкой (переводы строк возможны только внутри значений) | `XmlWriter.Create` без `Indent`; `SIGameTestNew.siq` |
| Переводы строк | `\r\n` (default `NewLineHandling.Replace`) | в `SIGameTestNew.siq` все `\n` парные `\r\n` |
| Порядок атрибутов | порядок вызовов `WriteAttributeString`; `xmlns` — последним | `Package.cs:384-425`, `SIGameTestNew.siq` |
| Булевы | `True` / `False` (`bool.ToString()`) | `ContentItem.cs:231,250` |
| Числа | `int.ToString()`; `version` — `double.ToString()` без `CultureInfo` | `Package.cs:385,414`, `Question.cs:241` |
| Даты | строкой как есть, формат не навязывается | `Package.cs:397-400` |
| Длительность | `TimeSpan.ToString()` → `00:00:05` | `ContentItem.cs:245` |
| Пустые элементы | самозакрывающиеся `<param name="…" />` | `XmlWriter.WriteEndElement` при пустом содержимом |
| Текст и атрибуты | экранируются `XmlWriter` (`&amp;`, `&lt;`, `&quot;`) | `WriteValue`/`WriteElementString`, напр. `ContentItem.cs:253` |

`version` пишется как `Math.Max(5.0, Version).ToString()`, т. е. всегда минимум
`5` (`Package.cs:385`); при нецелой версии в текущей культуре возможна запятая.
Значение пишется через `WriteValue` даже когда оно пустое; элемент в этом
случае всё равно закрывается (`ContentItem.cs:253-254`).

## 8. Чтение: что терпит и что нет

Терпит:

- Любой namespace или его отсутствие — сравнение по `LocalName`
  (`Package.cs:308`, `Round.cs:65`, `Question.cs:111`).
- Неизвестные элементы и атрибуты — молча пропускаются (ветки `switch`
  без `default`, напр. `Package.cs:305-359`).
- Отсутствие атрибутов: `name` → `""`, `version` → `5.0`, `difficulty` → `5`,
  `price` → `0` (`Package.cs:239-291`, `Question.cs:86-87`).
- Пустые элементы `param` в `params` — пропускаются
  (`StepParameters.cs:37`), пустой `params` не читается вовсе
  (`Question.cs:143-149`).
- Порядок элементов внутри контейнера произволен, кроме `right`/`wrong`:
  `answer` попадает в `right` до первого `wrong` (`Question.cs:96,179-200`).
- Регистр значений булевых (`bool.TryParse`), но не имён элементов и
  атрибутов (`GetAttribute`, `LocalName`).
- Если верных ответов не найдено, добавляется один пустой
  (`Question.cs:215-220`).

Не терпит:

- `version > 5` — `UnsupportedPackageVersionException`
  (`Package.cs:245-248`, `Exceptions/UnsupportedPackageVersionException.cs:23`).
- Регистр имён значим: `Authors`/`Sources` в `global` — с заглавной
  (`GlobalData.cs:42,47`, `AuthorInfoListSerializer.cs:30`), а
  `authors`/`sources` в `info` — со строчной (`InfoSerializer.cs:33,41`).
  Неверный регистр не ошибка, а молча пропущенный элемент.
- Ошибка в `bool`-атрибуте не диагностируется, а даёт `false`
  (`ContentItem.cs:195-213`, `StepParameter.cs:188-191`): для
  `waitForFinish` это меняет умолчание `true` на `false`.
- Ошибка в `int`/`TimeSpan` молча даёт `0` (`Package.cs:280`,
  `Question.cs:87`, `ContentItem.cs:205-208`).
- С ограничениями `PackageLimits` тексты обрезаются с заменой последнего
  символа на `…` (`Helpers/TextHelper.cs:5-6`), а лишние элементы
  пропускаются (`Package.cs:342-351`, `Round.cs:73-82`); сами лимиты —
  `Models/PackageLimits.cs:11-51`.

Особенность контроля потока: `GlobalData.ReadXml` после `</global>` сам
вызывает `reader.Read()` (`GlobalData.cs:55-59`), а `Package.ReadXml` не
сбрасывает флаг `read` для ветки `global` (`Package.cs:323-326`), поэтому
узел, идущий сразу за `</global>`, следующим шагом цикла пропускается.
Пропускается именно следующий элемент: по порядку записи SIPackages это
`files` (`Package.cs:439-449`), но у пака с непустыми `global` и `info` без
медиа на этом месте оказывается `info` — тогда SIGame и SIQuester теряют
`package.info` целиком (авторов, комментарии, плашку). Наш писатель ставит
один текстовый разделитель `\r\n` между `</global>` и `<info>` в этом
случае (§12 п. 5); `xs:all` пробельный узел допускает, SIPackages его
игнорирует. Сырой файл без разделителя остаётся в
`packages/core/src/xml/write.oracle.test.ts` как доказательство дефекта
SIPackages: oracle по-прежнему читает его неверно (docs/research/oracle-info.md §4).

## 9. v4 → v5

Версия ниже `5.0` включает режим апгрейда при чтении раундов
(`Package.cs:345`) и после разбора поднимается до `5.0` (`Package.cs:361-364`).
Авторы и источники
из `Texts/authors.xml`, `Texts/sources.xml` переносятся в `global`
(`SIDocument.cs:302-322`, `SIDocument.cs:335-355`); для v5 `Authors`/`Sources` документа
— это `Package.Global` (`SIDocument.cs:68,73`).

| v4 | v5 | Источник |
| --- | --- | --- |
| `question/type name="auction"` | `type="stake"` | `Question.cs:326-330` |
| `type="sponsored"` | `type="noRisk"` | `Question.cs:332-336` |
| `type="bagcat"` + `theme`,`cost`,`self`,`knows` | `type="secret"`/`secretPublicPrice`/`secretNoQuestion` + `theme`,`price`(numberSet),`selectionMode` | `Question.cs:338-389` |
| `knows="never"` | `secretNoQuestion`, без `question` | `Question.cs:360-370` |
| `knows="before"` | `secretPublicPrice` | `Question.cs:372-386` |
| `self="true"` | `selectionMode="any"`, иначе `exceptCurrent` | `Question.cs:352-354` |
| `type="cat"` | как `bagcat` с `self=false`, `knows=after` | `Question.cs:344-350` |
| `type="simple"` | атрибут `type` не пишется (`Default`) | `Question.cs:391-393` |
| `type="withButton"` | читается как `simple` → `Default` | `Question.cs:230-235`, `Question.cs:391-393` |
| `type="forYourself"` | `noRisk` | `Question.cs:230-235` |
| прочие `type` (`custom`) | имя сохраняется, все `param` копируются в `params` как `simple` | `Question.cs:395-403` |
| `scenario/atom` | `params/param name="question"` с `item` | `Question.cs:406-437` |
| `atom type="say"` | `item type="text" placement="replic"` | `Question.cs:446-460` |
| `atom type="voice"` | `item type="audio" placement="background"` | `Question.cs:446-460` |
| `atom type="image"`,`video`,`html` | `item` того же типа, `placement="screen"` | `Question.cs:446-460` |
| `atom time="N"` | `duration`(N сек), `waitForFinish="True"` | `Question.cs:431-435` |
| `atom time="-1"` | `duration=0`, `waitForFinish="False"` | `Question.cs:431-435` |
| `atom type="marker"` | последующие атомы → `param name="answer"` | `Question.cs:415-425`, `Question.cs:439-442` |
| `atom` с текстом `@файл` | `item isRef="True"` с именем файла | `Question.cs:432-435`, `Core/LinkExtensions.cs:14-34` |
| `round type="table"` | `standart` | `Round.cs:102-107` |
| `round type="themeList"` | `final` | `Round.cs:102-107` |
| `package version="4"` | `version="5"` | `Package.cs:361-364`, `Package.cs:385` |

Вопрос с `price="-1"` (пустой) при апгрейде получает пустой `TypeName` и
не получает параметров (`Question.cs:318-322`). <br/>Источник примеров v4:
`test/Common/SIPackages.Tests/SIGameTest.siq` (`content.xml`).

## 10. Минимальный пример v5

Собран по порядку записи из §2, §3, §5 и §7 (не из сторонних описаний).
В реальном файле отступов и переносов нет — они добавлены только для
читаемости; порядок атрибутов и элементов точный.

```xml
<?xml version="1.0" encoding="utf-8"?><package name="Demo" version="5" id="11111111-1111-1111-1111-111111111111" date="01.01.2026" difficulty="5" language="ru-RU" xmlns="https://github.com/VladimirKhil/SI/blob/master/assets/siq_5.xsd">
<tags><tag>demo</tag></tags>
<global><Authors><Author id="a1"><Name>Имя</Name></Author></Authors><Sources><Source id="s1"><Author>Автор</Author><Title>Книга</Title><Year>2020</Year></Source></Sources></global>
<files><file name="Images/pic.png" hash="AABBCC" /></files>
<info><authors><author>@a1</author></authors><sources><source>@s1</source></sources><comments>Комментарий</comments></info>
<rounds>
<round name="Раунд"><themes><theme name="Тема"><questions>
<question price="100"><params><param name="question" type="content"><item>Текст</item><item type="image" isRef="True" waitForFinish="False">pic.png</item><item type="audio" isRef="True" placement="background">s.mp3</item><item type="video" isRef="True" duration="00:00:10">v.mp4</item><item type="html" isRef="True">h.html</item></param><param name="answer" type="content"><item type="image" isRef="True">ans.png</item></param></params><right><answer>Ответ</answer></right><wrong><answer>Неверно</answer></wrong></question>
<question price="200" type="stake"><params><param name="question" type="content"><item>Ставка</item></param></params><right><answer>Ответ</answer></right></question>
<question price="300" type="stakeAll"><params><param name="question" type="content"><item>Все ставят</item></param></params><right><answer>Ответ</answer></right></question>
<question price="400" type="secret"><params><param name="theme">Новая тема</param><param name="price" type="numberSet"><numberSet minimum="100" maximum="500" step="100" /></param><param name="selectionMode">exceptCurrent</param><param name="question" type="content"><item>Секрет</item></param></params><right><answer>Ответ</answer></right></question>
<question price="500" type="secretPublicPrice"><params><param name="theme">Тема 2</param><param name="price" type="numberSet"><numberSet minimum="500" maximum="500" step="0" /></param><param name="selectionMode">any</param><param name="question" type="content"><item>Цена известна</item></param></params><right><answer>Ответ</answer></right></question>
<question price="600" type="secretNoQuestion"><params><param name="price" type="numberSet"><numberSet minimum="600" maximum="600" step="0" /></param><param name="selectionMode">current</param></params><right><answer /></right></question>
<question price="700" type="noRisk"><params><param name="question" type="content"><item>Без риска</item></param></params><right><answer>Ответ</answer></right></question>
<question price="800" type="forAll"><params><param name="question" type="content"><item>Для всех</item></param><param name="completionMode">firstCorrect</param></params><right><answer>Ответ</answer></right></question>
<question price="900"><script><step type="showContent"><param name="content" type="content"><item>Из скрипта</item></param></step><step type="accept"><param name="answer" type="content"><item>Принять</item></param></step></script><params /><right><answer>Ответ</answer></right></question>
</questions></theme></themes></round>
<round name="Финал" type="final"><themes><theme name="Тема финала"><questions>
<question price="0"><params><param name="question" type="content"><item>Вопрос финала</item></param></params><right><answer>Ответ</answer></right></question>
</questions></theme></themes></round>
</rounds></package>
```

Откуда взяты формы: `question@price`/`@type` — `Question.cs:241-246`;
`numberSet` — `StepParameter.cs:347-351`; параметры `secret*` —
`Question.cs:360-386`; `item` — `ContentItem.cs:220-254`; `script/step` —
`Script.cs:73-81`, `Step.cs:89-97`; безымянный `params` — `Question.cs:257-262`;
финальный раунд — `Round.cs:110-135`.

## 11. Открытые вопросы

1. Значения по умолчанию `XmlWriterSettings` (BOM, `\r\n`, отсутствие
   отступов) выведены из `XmlWriter.Create` без настроек
   (`SIDocument.cs:368,522`) и подтверждены байтами `SIGameTestNew.siq`, но
   прогоном тестов на этом SHA не проверялись: в рабочем окружении нет
   .NET SDK. Для C01 запись стоит сравнить с эталоном побайтово.
2. `Info.Extension` (`Info.cs:52`) не имеет XML-представления: ни один
   элемент не читает и не пишет это поле (`InfoSerializer.cs:20-129`).
   Ожидается ли `<ext>` в формате — по коду установить нельзя.
3. `Package.WriteXml` пишет `version` через `double.ToString()` без
   `CultureInfo` (`Package.cs:385`), тогда как чтение использует
   `InvariantCulture` (`Package.cs:243`). Для 5.0 расхождения нет, для нецелых версий
   в русской культуре была бы запятая. Считать ли это дефектом формата или
   допустимым поведением — не решено.
4. Смысл и допустимые значения параметров типов (`theme`, `price`,
   `selectionMode`, `stakeVisibility`, `completionMode`) задаются движком,
   а не SIPackages; в проекте есть только константы
   (`Core/StepParameterValues.cs:15-115`). Какие значения обязательны для
   каждого типа — открыто.
5. Пропуск узла после `</global>` (`GlobalData.cs:55-59`,
   `Package.cs:323-326`) выведен из контроля потока, но не воспроизведён
   запуском. Нужно ли C01 повторять это поведение — вопрос к C01.
6. Кроме `content.xml` SIPackages пишет `Texts/*.xml` и `quality.marker`
   (`SIDocument.cs:20-23`), но `[Content_Types].xml` в коде не создаётся,
   хотя присутствует в `SIGameTest.siq`. Обязателен ли он для `.siq` — не
   установлено.
7. Чтение `atom`/`type`/`param` в v5-файле поддерживается тем же кодом, что
   и v4 (`Question.cs:118-177`), но SIPackages такого не пишет. Нужно ли
   C01–C04 поддерживать такие файлы на запись — не определено.

## 12. Решения siqraft (норматив для C01–C04)

| № | Вопрос §11 | Решение |
| --- | --- | --- |
| 1 | Форма записи | Повторяем `XmlWriter.Create` без настроек: BOM, декларация `<?xml version="1.0" encoding="utf-8"?>`, документ одной строкой, `xmlns` последним атрибутом корня, `True`/`False`, `<x />` с пробелом. Переводы строк: в модели всегда `\n`; в тексте элементов пишем `\r\n`, в значениях атрибутов — `&#xA;` (поведение `NewLineHandling.Replace`, проверяется golden-тестом). Эталон байтов — `oracle reemit` (T02): C04 сравнивает свой `content.xml` с выводом oracle побайтово на всех фикстурах. |
| 2 | `Info.Extension` | Не поддерживаем: в формате его нет. |
| 3 | `version` | Пишем всегда `5`. Читаем `version > 5` → ошибка `siq.unsupportedVersion` (как SIPackages). |
| 4 | Параметры типов | Модель хранит любые параметры как есть (generic `params`), типизированные хелперы для известных типов — в ops (C10). Обязательность по типам — из R5 (`game-rules.md`) в валидатор (C14). |
| 5 | Пропуск узла после `</global>` | Наш читатель читает документ корректно (и `global`, и `files`). Секция `files` в дамп не входит (container.md §10 п. 8), поэтому расхождение с oracle не возникает. На запись: если `global` непустой, `info` непустой, а `fileHashes` пуст, между `</global>` и `<info>` пишется один текстовый узел `\r\n` — он поглощает лишний `reader.Read()` SIPackages и сохраняет `package.info` в SIGame/SIQuester (R-ORACLE-INFO-FIX, docs/research/oracle-info.md §4). В остальных случаях вывод не меняется. |
| 6 | `[Content_Types].xml` | Не создаём; если был — сохраняем как неизвестную запись (container.md §10 п. 5). |
| 7 | `script`/`step` и v4-элементы в v5-файле | Модель поддерживает `script` (шаги с generic-параметрами) на чтение и запись — SIPackages его пишет. `scenario/atom` и v4-`type` в любом файле читаем через апгрейд (C03), пишем только v5. |
| 8 | Синтез пустого ответа | Как SIPackages: вопрос без верных ответов после чтения получает один пустой; `right` пишется всегда. |
| 9 | Неизвестные элементы и атрибуты | SIPackages их теряет при сохранении, поэтому и мы не храним (`extras` из architecture.md отменяется): дамп oracle после пересохранения их тоже не содержит, INV-F3 выполняется. |
| 10 | Битые `bool`/`int`/`TimeSpan` | Читаем как SIPackages (молча `false`/`0`) + предупреждение валидатора `xml.badValue` с путём узла. |

## 13. Наблюдения при реализации писателя (C04)

- Переводы строк в тексте пишем `\r\n` (как SIQuester на Windows). Oracle на Linux пишет `\n`
  (`Environment.NewLine`), поэтому побайтовое сравнение с oracle на Linux исключает фикстуры с
  переводами строк; совместимость проверяется сравнением дампов (C07), где переводы нормализуются.
  XmlReader при чтении нормализует `\r\n` → `\n`, SIGame читает оба варианта.
- Дефект SIPackages на пине SI: `Step.ReadXml` после `MoveToAttribute("type")` передаёт в
  `StepParameters.ReadXml` неверное имя родителя, и чтение скрипта, у первого шага которого есть
  `type`, съедает остаток документа. Затрагивает только вопросы `custom` со скриптом, которые
  siqraft не создаёт (Ф-тип вне MVP); при чтении таких пакетов мы ведём себя как спецификация,
  oracle-тесты эти фикстуры пропускают.
- Неотсортированные `fileHashes` — ошибка программиста (обычный `Error`), не код формата.

## 14. Пропуски oracle-набора (C07)

Набор `make oracle-test` пропускает с явной причиной только расхождения, вызванные дефектами
чтения SIPackages на пине SI (их же увидит SIGame), любое другое расхождение валит тест:
- `ScriptTest.*` — дефект `Step.ReadXml` (§13), фазы read и roundtrip;
- `pack4-07.siq` — узел сразу после `</global>` пропускается (§8, «Особенность контроля потока»):
  в этом файле за `global` идёт `info`, oracle теряет `package.info`. Наш писатель добавляет
  разделитель перед `info`, поэтому фаза roundtrip расходится с усечённым деревом oracle
  только в `$.package.info` и тоже помечается известным дефектом, а не подгонкой фикстуры.
Итог прогона: read 67/70, roundtrip 68/70, play 70/70 (`Artifacts/C07/summary.md`).
