# Контейнер `.siq`: ZIP по исходникам SIPackages

## 1. Шапка

| Параметр | Значение |
| --- | --- |
| Репозиторий | `https://github.com/VladimirKhil/SI` (MIT) |
| SHA | `5bf9de66301c08d9a8bb35726d741bf15f2b4cbc` (ветка `master`, клон `--depth 1`, 2026-12-08) |
| Версия SIPackages | 7.13.12 (`Directory.Build.props:6`, подставляется в `src/Common/SIPackages/SIPackages.csproj:7`) |
| ZIP-слой | пакет `VKhil.ZipUtils` 1.1.1 (`src/Common/SIPackages/SIPackages.csproj:31`), исходников в репозитории нет |

Пути: файлы SIPackages — относительно `src/Common/SIPackages/`, все остальные —
от корня репозитория.

Ключевые классы:

| Класс | Файл | Роль |
| --- | --- | --- |
| `SIDocument` | `SIDocument.cs` | документ: имена служебных записей, чтение, запись, хеши |
| `ZipSIPackageContainer` | `Containers/ZipSIPackageContainer.cs` | ZIP-контейнер: карта имён, экранирование, сжатие |
| `FolderSIPackageContainer` | `Containers/FolderSIPackageContainer.cs` | тот же контейнер поверх папки (игра, распаковка) |
| `ISIPackageContainer` | `Containers/ISIPackageContainer.cs` | контракт контейнера |
| `DataCollection` | `DataCollection.cs` | коллекция медиа одной категории |
| `CollectionNames` | `CollectionNames.cs` | имена категорий: `Images`, `Audio`, `Video`, `Html`, `Texts` |
| `FileHashInfoList` | `FileHashInfoList.cs` | секция `<files>` внутри `content.xml` |
| `Quality`, `PackageLimits` | `Models/Quality.cs`, `Models/PackageLimits.cs` | лимиты качества и лимиты разбора |
| `ZipExtractorExtensions` | `Helpers/ZipExtractorExtensions.cs` | распаковка `.siq` в папку перед загрузкой движком |

## 2. Записи архива

`.siq` — обычный ZIP без пароля. Запись верхнего уровня адресуется полным именем,
запись медиа — парой «категория / имя» (`Containers/ISIPackageContainer.cs:12-42`).

| Запись | Точное имя, регистр | Пишет | Читает | Обязательна | Сжатие новой записи |
| --- | --- | --- | --- | --- | --- |
| Контент | `content.xml` — `SIDocument.cs:20` | `SIDocument.cs:366` | `SIDocument.cs:283` | формально нет, фактически да (см. ниже) | `Optimal` (`Containers/ZipSIPackageContainer.cs:107`) |
| Авторы v4 | `Texts/authors.xml` — `SIDocument.cs:21` | `SIDocument.cs:372-377` | `SIDocument.cs:302-311` | нет | `Optimal` |
| Источники v4 | `Texts/sources.xml` — `SIDocument.cs:22` | `SIDocument.cs:383-388` | `SIDocument.cs:313-322` | нет | `Optimal` |
| Маркер качества | `quality.marker` в корне — `SIDocument.cs:23` | `SIDocument.cs:394-403` | `SIDocument.cs:324-329` | нет | `Optimal` |
| Картинки | `Images/<имя>` — `CollectionNames.cs:18,42` | `DataCollection.cs:85-95` | `DataCollection.cs:53,66` | нет | `NoCompression` (`Containers/ZipSIPackageContainer.cs:112,129`) |
| Аудио | `Audio/<имя>` — `CollectionNames.cs:23,43` | то же | то же | нет | `NoCompression` |
| Видео | `Video/<имя>` — `CollectionNames.cs:28,44` | то же | то же | нет | `NoCompression` |
| HTML | `Html/<имя>` — `CollectionNames.cs:33,45` | то же | то же | нет | `NoCompression` |
| Тексты | `Texts/<имя>` — `CollectionNames.cs:13` | только `authors.xml`/`sources.xml` | то же | нет | `Optimal` |
| Типы OPC | `[Content_Types].xml` в корне | никто в SIPackages | никто в SIPackages | нет | как есть |

- Отсутствие `content.xml` — не ошибка: `LoadData` не находит поток и возвращает
  пустой пакет (`SIDocument.cs:283-300`). Ошибку «это не `.siq`» выдаёт не
  SIPackages, а наш читатель.
- `quality.marker` — маркер наличия, содержимое не читается: проверяется только
  длина потока, `0` валиден (`SIDocument.cs:324-329`). Создаётся пустым
  (`SIDocument.cs:396-399`), удаляется при снятом флаге (`SIDocument.cs:400-403`).
- `[Content_Types].xml` — остаток OPC-упаковки старого SIQuester; есть в фикстурах
  `test/Common/SIPackages.Tests/test.siq` и `SIGameTest.siq`, нет в
  `SIGameTestNew.siq`. Никто его не читает и не пишет; при распаковке в папку он
  отбрасывается фильтром (`Helpers/ZipExtractorExtensions.cs:39-53`).
- Неизвестные записи не читаются, не удаляются и переживают сохранение: `SaveAs`
  копирует исходный архив целиком (`Containers/ZipSIPackageContainer.cs:170-192`),
  а `SaveCore` трогает только перечисленные записи (`SIDocument.cs:362-406`).
  Это опора для INV-F3.

## 3. Имена записей

### 3.1. Запись (writer)

Единственная функция экранирования при записи медиа — `Uri.EscapeUriString`
(`Containers/ZipSIPackageContainer.cs:111` и `:128`; в коде помечена TODO
«do not escape after everyone updates to the new version»).

- `CreateStream(category, name)` → запись `"{category}/{Uri.EscapeUriString(name)}"`
  (`Containers/ZipSIPackageContainer.cs:109-120`); `CreateStreamAsync` — то же
  (`:122-140`).
- Служебные записи пишутся без экранирования: `content.xml` через
  `CreateStream(name)` (`:107`), `Texts/authors.xml` и `Texts/sources.xml` — через
  категорию, но их имена экранирование не меняет.
- Экранируется только имя файла внутри категории; вложенных папок писатель не
  создаёт.

`Uri.EscapeUriString` — метод BCL (RFC 2396), его таблица символов из кода
SIPackages не следует. Подтверждено фикстурами (✅) и контрактом метода (⚠️):

| # | Имя файла (значение ссылки в `content.xml`) | Категория | Имя записи в ZIP | Статус |
| --- | --- | --- | --- | --- |
| 1 | `sample-3s.mp3` | Audio | `Audio/sample-3s.mp3` | ✅ `SIGameTestNew.siq` |
| 2 | `sample-boat-400x300.png` | Images | `Images/sample-boat-400x300.png` | ✅ `SIGameTest.siq` |
| 3 | `videoplayback (8)_2 (1).mp4` | Video | `Video/videoplayback%20(8)_2%20(1).mp4` | ✅ `test.siq`: пробел → `%20`, скобки не экранируются |
| 4 | `[alliance]  King of Baking Kim Tak Goo E17-0-47-21-574.jpg` | Images | `Images/[alliance]%20%20King%20of%20Baking%20Kim%20Tak%20Goo%20E17-0-47-21-574.jpg` | ✅ `test.siq`: `[` `]` не экранируются, два пробела → два `%20` |
| 5 | `test.html` | Html | `Html/test.html` | ✅ `SIGameTestNew.siq` |
| 6 | `вопрос 1.png` | Images | `Images/%D0%B2%D0%BE%D0%BF%D1%80%D0%BE%D1%81%201.png` | ⚠️ не-ASCII → UTF-8 percent-encoding, прогоном не проверено |
| 7 | `a+b.mp3` | Audio | `Audio/a+b.mp3` | ⚠️ `+` зарезервирован, остаётся; не проверено |
| 8 | `a#b.png` | Images | `Images/a#b.png` | ⚠️ `#` зарезервирован, остаётся; не проверено |
| 9 | `A B.MP3` | Audio | `Audio/A%20B.MP3` | ⚠️ регистр букв и расширения сохраняется; не проверено |
| 10 | `100%.png` | Images | `Images/100.png`: SIQuester вырезает `%` до записи (`src/SIQuester/SIQuester.ViewModel/Workspaces/Sidebar/MediaStorageViewModel.cs:692`); что делает `Uri.EscapeUriString` с одиночным `%`, не установлено | см. вопрос 1 |

Символы `/` и `\` в имени медиа недопустимы: первый создаст вложенный путь,
который читатель схлопнет (см. 3.2), второй останется мусором в имени записи.
Валидации в SIPackages нет.

### 3.2. Чтение (reader)

Карта имён строится один раз при открытии архива
(`Containers/ZipSIPackageContainer.cs:25-43`): полное имя делится на два сегмента
по первому `/` (`:27`); записи без `/` в карту не попадают (`:29-32`), поэтому
`content.xml` и `quality.marker` ищутся только точным именем через
`ZipArchive.GetEntry` (`:75`, `:200`), без декодирования; ключ карты —
`Uri.UnescapeDataString(entry.Name)` (`:35`), значение — сырое `entry.Name`
(`:42`); категория — первый сегмент пути (`:34`).

- Карта сравнивает ссылку с **декодированным** именем файла, поэтому читатель
  одинаково понимает экранированные записи (новый писатель) и неэкранированные
  (старые пакеты): `UnescapeDataString` от неэкранированного имени — то же имя.
- Берётся только последний сегмент (`entry.Name`), значит запись
  `Images/sub/a.png` видна как файл `a.png` категории `Images`. При совпадении
  имён в карте остаётся последняя запись архива (`:42`), а какую из них вернёт
  `ZipArchive.GetEntry` — не определено (см. вопрос 3).
- Поиск по ссылке — два прохода (`SIDocument.cs:814-832`): сначала ссылка как
  есть, затем `Uri.EscapeUriString(link)`. Первый проход закрывает ZIP-контейнер,
  второй — папочный контейнер, где карта построена по сырым (экранированным)
  путям архива (`Helpers/ZipExtractorExtensions.cs:33-37`,
  `Containers/FolderSIPackageContainer.cs:141-148`).
- Значение ссылки в `content.xml` — неэкранированное имя файла: в `test.siq`
  записи `Video/videoplayback%20(8)_2%20(1).mp4` соответствует
  `<item type="video" isRef="True">videoplayback (8)_2 (1).mp4</item>`.
- Ловушка `%`: файл, в имени которого буквально есть `%20`, после экранирования
  и декодирования даст другое имя, и поиск промахнётся. Поэтому SIQuester вырезает
  `%` при добавлении (`src/SIQuester/SIQuester.ViewModel/Workspaces/Sidebar/MediaStorageViewModel.cs:692`)
  и при переименовании — только в имени будущей записи (`:300`), а ссылку в
  `content.xml` обновляет непреобразованной (`:305`). Наш писатель должен либо
  запрещать `%`, либо повторять вырезание; выбор — за C05.
- Имена уникализируются суффиксом `_0`, `_1`, … в SIQuester
  (`src/SIQuester/SIQuester.ViewModel/Helpers/FileHelper.cs:18-32`); сам
  SIPackages уникальность не проверяет.

## 4. Сжатие

| Что | Метод | Ссылка |
| --- | --- | --- |
| Служебные записи (`content.xml`, `quality.marker`, `Texts/*`) | `CompressionLevel.Optimal` (deflate) | `Containers/ZipSIPackageContainer.cs:107` |
| Медиа (`Images`, `Audio`, `Video`, `Html`) | `CompressionLevel.NoCompression` (stored) | `Containers/ZipSIPackageContainer.cs:112,129` |

- Метод задаётся при создании записи и не меняется при перезаписи: `SaveCore`
  усекает существующую запись и пишет в неё заново
  (`Containers/ZipSIPackageContainer.cs:82-89`, `SIDocument.cs:408-424`). Значит
  `content.xml`, пришедший в архиве сжатым иначе, сохранит свой метод.
- Медиа не пережимаются и не перекодируются: «заменить байты на месте» нет.
  Переименование = прочитать поток, создать новую запись, удалить старую
  (`DataCollection.cs:118-132`): байты те же, метод — снова `NoCompression`.
- INV-F4 требует именно этих методов для новых записей; проверять — юнит-тестом
  «какой метод у записи каждого вида».

## 5. Порядок, время, атрибуты, комментарии

Порядок записей = порядок вставки в `ZipArchive`; SIPackages его не сортирует.
При `SaveAs` архив копируется байтами целиком
(`Containers/ZipSIPackageContainer.cs:170-192`), поэтому порядок исходного файла
сохраняется, а новые записи добавляются в конец. Порядок новых записей зависит от
сценария: в созданном с нуля документе медиа попадает в контейнер до первого
`Save()`, значит `content.xml` окажется не первым. Порядок `content.xml →
Texts/authors.xml → Texts/sources.xml → quality.marker` получается только при
`SaveAs` в новый поток (`SIDocument.cs:463-481`).

Время записи SIPackages не задаёт: в вызовах `CreateEntry` передаются только имя и
уровень сжатия (`Containers/ZipSIPackageContainer.cs:107,112,129`), то есть
используется значение .NET по умолчанию (текущее локальное время), и два
сохранения одной модели дают разные `LastWriteTime`. Внешние атрибуты, Unix-права
и комментарии архива не задаются и не читаются: обращений к
`ExternalAttributes`, `Comment`, `LastWriteTime` в коде нет. Для INV-F9
(байтовая детерминированность) этого недостаточно — см. вопрос 2.

## 6. Хеши и секция `<files>`

- Хеши лежат в `content.xml`, в секции `<files>` с `<file name="..." hash="..." />`;
  секция пишется между `<global>` и `<info>` (`Package.cs:328-339` — чтение,
  `Package.cs:446-449` — запись, `FileHashInfoList.cs:25-31` — разбор,
  `:58-71` — запись).
- Ключ — `"{Категория}/{имя файла}"`, имя неэкранированное (`SIDocument.cs:1053`).
- Значение — SHA-256 содержимого в верхнем hex (`SIDocument.cs:1094-1103`);
  считается по потоку до записи (`SIDocument.cs:364`, `:1055-1092`).
- Пересчёт — только для файлов, которых нет в словаре (`SIDocument.cs:1077-1080`);
  добавление, переименование и удаление файла инвалидируют или переносят хеш
  (`SIDocument.cs:114-119`, `:1105-1117`); закреплено тестами
  `test/Common/SIPackages.Tests/FileHashTests.cs:14-31,63-91`.
- Порядок элементов — сортировка по ключу `StringComparer.Ordinal`
  (`FileHashInfoList.cs:62`), то есть байтовая, а не «человеческая».
- Подписей, сертификатов и отдельных файлов с хешем нет. Никто в SIPackages не
  сверяет хеш при чтении. Если изменить байты медиа в архиве, не пересчитав
  `<files>`, пакет откроется, но хеш станет ложью (им пользуются внешние
  потребители, например сервер SIGame Online). Наш `core` обязан пересчитывать
  секцию при любом изменении медиа.

## 7. Лимиты и проверки

### 7.1. Что делает SIPackages

| Проверка | Значение | Ссылка |
| --- | --- | --- |
| Число раундов при разборе | 50 | `Models/PackageLimits.cs:16` |
| Тем в раунде / вопросов в теме | 30 / 30 | `Models/PackageLimits.cs:21,26` |
| Шагов скрипта, параметров, элементов контента | 30 / 30 / 30 | `Models/PackageLimits.cs:31,36,41` |
| Длина текста / значения контента | 350 / 1500 | `Models/PackageLimits.cs:46,51` |
| Число элементов коллекции (теги, авторы и т. п.) | 10 | `Models/PackageLimits.cs:11` |

- Лимиты применяются, только если вызывающий передал `PackageLimits`
  (`SIDocument.cs:205-206`, `Package.cs:236-239`); по умолчанию `limits == null`
  и ограничений нет. SIQuester открывает файл без лимитов
  (`src/SIQuester/SIQuester.ViewModel/Workspaces/MainViewModel.cs:441-444`).
- Лимитов ZIP нет: число записей, размер записи и суммарный распакованный размер
  не проверяются. Ограничение есть только в пути «распаковать в папку» —
  `maxAllowedDataLength` со значением по умолчанию `long.MaxValue`
  (`SIDocument.cs:222-237`, `Helpers/ZipExtractorExtensions.cs:18-31`).
- Расширения и размеры медиа заданы, но применяются только к пакетам с
  `quality.marker` (`Package.cs:198-204`): картинки ≤ 1 МБ, аудио ≤ 5 МБ, видео и
  HTML ≤ 10 МБ (`Models/Quality.cs:11-17`); расширения — `.jpg .jpe .jpeg .png
  .gif .webp .avif`, `.mp3 .opus`, `.mp4`, `.html` (`Models/Quality.cs:22-28`).
  Проверяют SIQuester при добавлении
  (`src/SIQuester/SIQuester.ViewModel/Workspaces/Sidebar/MediaStorageViewModel.cs:685-690,716-741`)
  и движок при выдаче медиа
  (`src/SICore/SICore/Clients/Game/GameController.cs:539-549`, `:631-649`).
- Предел размера файла пакета — 100 МБ, для пакета с контролем качества 150 МБ
  (`src/SIQuester/SIQuester.ViewModel/Workspaces/QDocument.cs:53,58`, `:2700-2715`).

### 7.2. Битые записи

- Нет `content.xml` → пустой пакет без ошибки (`SIDocument.cs:283-300`).
- Битый XML → исключение `XmlReader` (`SIDocument.cs:289-298`); своей обработки нет.
- Ссылка на отсутствующее медиа → `TryGetMedia` возвращает `null`
  (`SIDocument.cs:814-832`); движок сообщает об ошибке и подставляет
  относительный URI `Категория/имя`
  (`src/SICore/SICore/Clients/Game/GameController.cs:551-553`), то есть
  молчаливой потери нет.
- `..` и абсолютные пути SIPackages не проверяет. В папочном контейнере имя
  подставляется в `Path.Combine(category, name)` без очистки
  (`Containers/FolderSIPackageContainer.cs:39-40,49-50`), а при распаковке медиа
  имена заменяются хешами (`Helpers/ZipExtractorExtensions.cs:33-37`). INV-S2
  обязан обеспечивать наш `core`, а не SIPackages.

### 7.3. Предложение для siqraft (требует утверждения, см. вопрос 5)

| Параметр | Предложение |
| --- | --- |
| Суммарный распакованный размер | 1 ГБ (запас к 150 МБ качества) |
| Размер одной записи | 256 МБ |
| Число записей | 10 000 |
| Отношение распакованного к сжатому | 100:1 |
| Имена с `..`, `/`, `\`, абсолютным путём | отказ чтения |

## 8. Старые версии

- v4 хранил авторов и источники отдельными файлами `Texts/authors.xml` и
  `Texts/sources.xml`; читатель переносит их в `global` (`SIDocument.cs:302-322`,
  `:335-355`). При сохранении пустые файлы удаляются (`SIDocument.cs:372-392`),
  это закреплено тестом `test/Common/SIPackages.Tests/SIDocumentTests.cs:6-48`.
- `[Content_Types].xml` — наследие OPC-версии SIQuester; есть в старых фикстурах,
  игнорируется при чтении (см. §2).
- Сжатие медиа в старых пакетах — deflate: в
  `test/Common/SIPackages.Tests/SIGameTest.siq` все записи медиа имеют метод 8,
  тогда как текущий писатель кладёт медиа stored
  (`Containers/ZipSIPackageContainer.cs:112`). Читатель к методу безразличен.
- Старые пакеты обычно без `quality.marker`, то есть без контроля расширений и
  размеров (`SIDocument.cs:324-329`).
- Новый SIQuester переименовывает добавленные картинки в GUID-имена
  (`test/Common/SIPackages.Tests/SIGameTestNew.siq`: `Images/9932ea14-….jpeg`),
  поэтому опираться на смысл имени файла нельзя.
- Экранирование имён существовало и в старых пакетах: `test.siq` содержит записи
  с `%20`, а ссылки в его `content.xml` — неэкранированные.

## 9. Открытые вопросы

1. **`Uri.EscapeUriString` для `#`, `+`, `%`, не-ASCII.** Точный набор символов
   следует из BCL, а не из SIPackages; прогона .NET в рамках R2 не было. Нужен
   golden-тест в C05 на строки 6-10 таблицы §3.1 и сверка с oracle. Отдельно
   решить, что делает наш писатель с `%`: запрет или вырезание, как в SIQuester
   (`src/SIQuester/SIQuester.ViewModel/Workspaces/Sidebar/MediaStorageViewModel.cs:692`).
2. **Детерминированность ZIP (INV-F9).** SIPackages не задаёт порядок и время
   записей (§5); deflate-поток .NET и `fflate` может отличаться побайтово. Нужно
   решение: фиксированный порядок, фиксированное DOS-время и, возможно, `store`
   для `content.xml`. Это меняет норматив, а не только реализацию.
3. **Дубликаты имён.** Совпадение имён после декодирования сейчас решается
   «последняя запись побеждает» (`Containers/ZipSIPackageContainer.cs:42`);
   поведение `ZipArchive.GetEntry` при двух одинаковых полных именах в коде не
   зафиксировано. Нужен тест и явное правило нашего читателя.
4. **Неизвестные записи.** INV-F3 требует их сохранения, но путь «распаковать в
   папку → сохранить» их теряет: фильтр распаковки пропускает только известные
   папки (`Helpers/ZipExtractorExtensions.cs:39-53`). Нужно решить, считается ли
   такой round-trip допустимым.
5. **Числа лимитов (INV-S1).** SIPackages лимитов ZIP не задаёт; предложение в
   §7.3 требует утверждения владельцем архитектуры.
6. **`\` и вложенные пути в именах записей.** В коде SIPackages их не
   нормализуют и не запрещают (`Containers/ZipSIPackageContainer.cs:27`); правило
   для нашего читателя и писателя нужно задать явно (INV-S2).
7. **BOM и форма `content.xml`** — предмет `content-xml.md` (R1); здесь
   фиксируется только то, что байты `content.xml` контейнер не перекодирует.
8. **Пин SHA.** Документ снят с `master` на 2026-12-08. Oracle в CI должен
   собираться с этим же SHA, иначе утверждения о строках устареют.

## 10. Решения siqraft (норматив для C05, C06)

Ответы архитектора на открытые вопросы §9. Это норматив нашего читателя и писателя;
он не противоречит SIPackages, а уточняет то, что SIPackages не задаёт.

| № | Вопрос | Решение |
| --- | --- | --- |
| 1 | `%` и прочие опасные символы в имени медиа | При добавлении файла имя проходит `sanitizeMediaName()`: `%` вырезается (как SIQuester), `/`, `\`, управляющие символы → `_`, пустое имя → `file`; коллизия → суффикс `_0`, `_1`, … перед расширением. Ссылка в `content.xml` = санированное имя. Экранирование записи — наша реализация `Uri.EscapeUriString`, сверенная golden-тестом с oracle (строки 6–10 таблицы §3.1 — обязательные кейсы). |
| 2 | Детерминированность (INV-F9) | Наш писатель пересобирает архив целиком. Порядок: `content.xml`, `Texts/authors.xml`, `Texts/sources.xml`, `quality.marker` (если есть), медиа по категориям `Images`, `Audio`, `Video`, `Html`, внутри — по имени записи (ordinal), затем неизвестные записи в исходном порядке. Время всех записей — `1980-01-01 00:00:00` (DOS-минимум). Без комментариев и extra fields. Детерминизм — относительно нашей версии `fflate`, не побайтово с .NET. |
| 3 | Сжатие | `content.xml`, `Texts/*`, `quality.marker` — deflate; медиа — stored всегда (в т. ч. если в исходнике было deflate: байты файла те же, меняется только метод контейнера); неизвестные записи — исходный метод и исходные сжатые байты без перепаковки. |
| 4 | Дубликаты имён после декодирования | Как SIPackages: в карте побеждает последняя запись архива. Дополнительно — предупреждение валидатора `media.duplicateEntry`. При сохранении пишется одна запись. |
| 5 | Неизвестные записи | `.siq → .siq`: сохраняются (метод и байты как были). Наш `unpack`/`pack` переносит все записи, включая неизвестные (фильтр SIPackages относится к движку игры, не к нам). `[Content_Types].xml` — неизвестная запись, сохраняется. |
| 6 | `\`, `..`, абсолютные пути, вложенные папки | Читатель: такая запись не попадает в карту медиа, хранится как неизвестная (байты), никогда не распаковывается на диск по своему имени; `unpack` отказывается с ошибкой. Писатель такие имена не создаёт. Запись `Images/sub/a.png` — неизвестная (SIPackages видел бы её как `a.png`, но новый SIQuester таких не пишет); предупреждение валидатора. |
| 7 | Лимиты чтения (INV-S1) | Утверждено как в §7.3: итог 1 ГБ, запись 256 МБ, 10 000 записей; отношение распакованного к сжатому 100:1 — только для записей больше 1 МБ. Лимиты — параметры `readSiq(options)`, значения по умолчанию эти. |
| 8 | Секция `<files>` | При каждом сохранении пересчитывается целиком по фактическим байтам медиа (SHA-256, верхний hex, ключ `Категория/имя`, сортировка ordinal). Канонический дамп секцию `<files>` не включает; корректность хешей — отдельный инвариант INV-F12. |
| 9 | Нет `content.xml` | Наш читатель — ошибка `siq.notAPackage`, не пустой пакет. |
| 10 | `quality.marker` | Флаг модели `package.quality`; читается по наличию записи, пишется пустой записью. При флаге валидатор применяет лимиты `Quality.cs` как ошибки, без флага — как предупреждения. |
| 11 | Пин | Oracle и фикстуры собираются с SI на SHA `5bf9de66301c08d9a8bb35726d741bf15f2b4cbc`, SIPackages 7.13.12. Обновление пина — отдельный тикет с прогоном всего oracle-набора. |
