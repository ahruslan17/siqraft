# R-CREDIT — плашка «Сделано в Siqraft» на стартовом экране пака

Спайк по [R-CREDIT](../tickets/R-CREDIT.md). Код продукта не менялся, сборки,
vitest, Playwright и приложение не запускались. Дата проверки: 2026-12-10.

Источники (клоны вне репозитория, `/tmp/si-credit-3jLw/`):

| Репозиторий | SHA | Что смотрим |
| --- | --- | --- |
| [VladimirKhil/SI](https://github.com/VladimirKhil/SI) | `5bf9de66301c08d9a8bb35726d741bf15f2b4cbc` | SIGame desktop, SIPackages, SICore |
| [VladimirKhil/SIOnline](https://github.com/VladimirKhil/SIOnline) | `65868528b38d4e52e6280cf43f8ab32a79bcf55b` | веб-клиент SIGame Online |
| [VladimirKhil/SIContentService](https://github.com/VladimirKhil/SIContentService) | `f3f0d883346ec475c182854d78541e4d83656693` | загрузка и хранение `.siq` |

Ссылки на код ниже даны как `SI:<путь>:<строка>` и `SIOnline:<путь>:<строка>`.

## 1. Какие поля пакета видны на старте и кому

Порядок показа задаёт `GameController.OnPackage(package, stage)`:
`SI:src/SICore/SICore/Clients/Game/GameController.cs:4248-4345`. Стадии идут
`authors → name/logo → sources/date → comments → restriction`; начало —
`SI:src/Common/SIEngine/GameEngine.cs:232` и
`SI:src/SICore/SICore/Clients/Game/PlayHandler.cs:249`.

Сообщения о пакете на старте (`PACKAGE`, `PACKAGE_AUTHORS`, `PACKAGE_COMMENTS`,
`PACKAGE_SOURCES`, `PACKAGE_RESTRICTIONS`) уходят на
`NetworkConstants.Everybody`: `SI:src/SICore/SICore/Clients/Game/GameActions.cs:42`.
Игроки, ведущий и зрители получают одно и то же; «только ведущему» эти поля не
отправляются.

| Поле | SIGame desktop | SIGame Online | Кто видит |
| --- | --- | --- | --- |
| `name` | большой экран вместе с логотипом, `GameController.cs:4271-4295` | `ClientController.onPackage`, `SIOnline:src/logic/ClientController.ts:1053-1069` | все |
| `logo` | картинка на большом экране, `GameController.cs:4279-4295`; при `quality.marker` внешняя ссылка запрещена, `GameController.cs:517-522` | картинка на экране, `ClientController.ts:1056-1065` | все |
| `info/authors` | чат/лог, `ViewerHumanLogic.cs:2146-2150` | полноэкранная заставка «presents», `ClientController.ts:1071-1081` | все |
| `publisher` | не показывается в игре; поле есть только в редакторе/хранилище, `SI:src/Common/SIPackages/Package.cs:58-76` | не показывается в игре; только редактор SIQuester, `SIOnline:src/state/siquesterSlice.ts:463-464` | никто в игре |
| `contactUri` | вкладка «ℹ» панели чата, `ViewerHumanLogic.cs:1854-1871`, `SI:src/SIGame/SIGame/View/GameChat.xaml:349-356`; плюс отчёт статистики, `GameController.cs:139` | панель сведений об игре/комнате, `ClientController.ts:792-798`, `SIOnline:src/components/game/GameMetadataView/GameMetadataView.tsx:49-52` | все технически, но не на старте |
| `info/comments` | чат/лог, `GameController.cs:4312-4320`, `ViewerHumanLogic.cs:2158-2162` | полноэкранный текст + строка в чате, `ClientController.ts:1083-1087` | все |
| `info/sources` | чат/лог, `GameController.cs:4298-4304`, `ViewerHumanLogic.cs:2152-2156` | только чат, `ClientController.ts:1097-1098` | все |
| `info/showmanComments` (пакет) | не отправляется вообще; в игре используются только `showmanComments` вопроса, `GameController.cs:5358-5361` | не отправляется | никто |
| `tags` | не отправляются: в списке сообщений `SI:src/SICore/SICore/Messages.cs:355-388` их нет | не отправляются | никто |
| `restriction` | сообщение уходит, `GameController.cs:4327-4332`, но SIGame его не обрабатывает: дефолтная пустая реализация `SI:src/SICore/SICore/Clients/Viewer/IPersonController.cs:329`; SImulator только пропускает стадию, `SI:src/SImulator/SImulator.ViewModel/Controllers/GameController.cs:216-219` | строка в чате, `ClientController.ts:1093-1095` | все, кто читает чат |

Ключевой вывод: **на стартовом экране игры гарантированно видны только `name`
и `logo`**. Остальные поля — это либо чат/лог (desktop), либо полноэкранный
текст (Online для authors/comments), либо вообще не показываются. `publisher`,
`tags` и пакетный `showmanComments` в игре не видны.

В desktop `info/comments` попадают в панель чата: `Viewer.OnPackageComments`
вызывает `UnescapeNewLines` (`SI:src/SICore/SICore/Clients/Viewer/Viewer.cs:792-800`),
дальше `ViewerHumanLogic.OnSpecialReplic` добавляет строку в протокол
(`SI:src/SIGame/SIGame.ViewModel/ViewModel/Logic/ViewerHumanLogic.cs:1806-1810`).
Панель чата — `Expander` в игровом экране, по умолчанию раскрыта:
`SI:src/SIGame/SIGame/View/Studia.xaml:343-345`,
`SI:src/SIGame/SIGame.ViewModel/ViewModel/GameViewModel.cs:561`. Внутри неё первая
вкладка — сообщения (`SI:src/SIGame/SIGame/View/GameChat.xaml:34-72`), поэтому
комментарий виден всем в чате, но не на игровом столе.

В Online комментарий не только пишется в чат, но и показывается на столе:
`showText(comments)` переводит стол в `TableMode.Text`
(`SIOnline:src/state/tableSlice.ts:163-168`), рендер — `TableText`
(`SIOnline:src/components/gameTable/TableText/TableText.tsx:19-24`).

## 2. Как отображается текст

### Переносы строк

Модель хранит `\n`. При записи `content.xml` писатель превращает `\n` в `\r\n`
(`packages/core/src/xml/write.ts:460-485`), читатель снова нормализует к `\n`
(`packages/core/src/xml/read.test.ts:406-411`). В протоколе SIGame перевод строки
экранируется: `EscapeNewLines` заменяет `\n` на литерал `\n`
(`SI:src/Common/Notions/StringExtensions.cs:427`), потому что разделитель
аргументов сообщения — тоже `\n` (`SI:src/SICore/SIData/Message.cs:13-18`).
Получатель снимает экранирование (`Viewer.cs:799`).

В Online стол рендерит текст с `white-space: pre-line`
(`SIOnline:src/components/gameTable/GameTable/GameTable.css:165-171`), поэтому
переносы видны. В desktop `GameChat.AddMessage` вставляет текст в `TextRange` и
нормализует только `\r\n` → `\r`
(`SI:src/SIGame/SIGame/View/GameChat.xaml.cs:51-97`); отдельной замены `\n` там
нет. Без запуска приложения нельзя утверждать, что WPF покажет каждый `\n` как
перенос, а не склеит строки — **это нужно проверить глазами** (см. §8).

### Длина и обрезка

- `PackageLimits.TextLength = 350` (`SI:src/Common/SIPackages/Models/PackageLimits.cs:46`).
- Ограничение применяется только если вызывающий передал `PackageLimits`:
  `InfoSerializer` режет через `LimitLengthBy(limits?.TextLength)`
  (`SI:src/Common/SIPackages/Serializers/InfoSerializer.cs:49-51`,
  `SI:src/Common/SIPackages/Helpers/TextHelper.cs:5-6`).
- `SIDocument.Load` по умолчанию `limits = null`
  (`SI:src/Common/SIPackages/SIDocument.cs:205`), и все найденные вызовы в SI
  пределы не передают: например,
  `SI:src/SIGame/SIGame.ViewModel/PackageSources/PackageProvider.cs:22`,
  `SI:src/SIQuester/SIQuester.ViewModel/Workspaces/QDocument.cs:2044`.
- Наш валидатор сам предупреждает о тексте > 350
  (`packages/core/src/validate/validate.ts:41`, `551-552`), но не обрезает.
- Клиенты текст не обрезают: desktop прокручивает `RichTextBox`
  (`GameChat.xaml:63-70`), Online подгоняет кегль через `AutoSizedText`
  (`TableText.tsx:19-24`).

**Сервер SIGame Online.** Публичного кода игрового сервера нет: в SI есть только
контракт и клиент (`src/Common/SI.GameServer.Contract`,
`src/Common/SI.GameServer.Client`), реализации в публичных репозиториях
VladimirKhil не найдено. SIContentService не парсит `.siq`: он проверяет размер,
распаковывает ZIP и хранит файлы
(`SIContentService:src/SIContentService/Services/StorageService.cs:42-66`,
`SIContentService:src/SIContentService/Services/PackageService.cs:202-237`).
Поэтому «сервер режет текст до 350» **не подтверждено**; публичные читатели
SI пределы не передают. Практический вывод: держать плашку заметно короче 350
символов.

### Кликабельность ссылок

Ни в desktop, ни в Online URL не кликабельны:

- desktop вставляет обычный текст в `RichTextBox`, `Hyperlink` не создаётся
  (`SI:src/SIGame/SIGame/View/GameChat.xaml.cs:51-97`);
- Online рендерит `{props.text}` как текст (`TableText.tsx:19-24`) и сообщения
  чата как `<span>` (`SIOnline:src/components/common/ChatLog/ChatLog.tsx:96`).

Ссылки остаются видимыми и копируемыми, но не открываются кликом. Это
ограничение формата показа, а не наша ошибка.

### Влияние на темп игры

Наличие непустого `info/comments` заставляет desktop задержать старт:
`baseTime = GetReadingDurationForTextLength(length)`
(`GameController.cs:4312-4320`), где
`10 * length / readingSpeed` (`GameController.cs:2879-2883`), а планировщик
трактует единицу как 0,1 с (`GameController.cs:1683-1693`). При дефолтной
скорости чтения 20 (`SI:src/SICore/SIData/AppSettingsCore.cs:12`,
`SI:src/SICore/SI.Contracts/RulesSettings.cs:8`) плашка на 181 символ даёт
`10 * 181 / 20 = 90` единиц, то есть ~9 с чтения, плюс 15 единиц (~1,5 с) на
переход к стадии ограничений и ещё 10 единиц (~1 с) до `MoveNext`. Итого
комментарий задерживает старт примерно на 11 с; без него — на доли секунды.
Если комментарий в пакете уже был, добавление плашки увеличивает паузу на ~9 с
(только чтение); если комментария не было — появляется вся цепочка, ~11 с. Это
заметная цена; её нужно учитывать в приёмке.

## 3. Кандидаты на поле

| Кандидат | Видимость на старте | Риск задеть данные | Совместимость |
| --- | --- | --- | --- |
| (a) `info/comments` | desktop — чат/лог, панель раскрыта; Online — большой экран + чат | дописываем чужой текст; надо уметь снимать; возможен выход за 350 и пауза на чтение | штатный элемент формата; SIPackages читает/пишет; игра не ломается |
| (b) `publisher` | нет: в игре не отображается | перезапись метаданных без пользы | формат позволяет, но смысла нет |
| (c) `contactUri` | нет на старте: только вкладка «ℹ»/сведения о комнате; один URI, не три ссылки | подмена контакта автора | формат позволяет, но не решает задачу |
| (d) комбинация | (a) даёт старт, (c) — только справочную вкладку | два поля вместо одного, больше риска | совместимо, но лишнее |

Водяной знак на логотипе и лишний раунд/тема/вопрос уже отвергнуты тикетом.
Добавлять текст в `authors`, `sources` или `tags` тоже нельзя: авторы/логотип
защищены продуктовыми рамками, `sources` — семантически чужие данные, `tags`
в игре не показываются.

**Рекомендация по полю: только `info/comments`.** `contactUri` не трогаем:
выигрыша на старте нет, а поле принадлежит автору.

## 4. Идемпотентность и маркер

### Блок

Плашка — обычный текст в `info.comments`, ровно четыре строки, без завершающего
перевода строки. Маркер — первая строка и весь блок целиком.

RU (181 символ):

```
Сделано в Siqraft — редакторе пакетов SIGame.
GitHub: https://github.com/ahruslan17/siqraft
itch.io: https://ruslan-akhmetzyanov.itch.io/siqraft
Boosty: https://boosty.to/ahruslan17
```

EN (179 символов):

```
Made with Siqraft, a SIGame package editor.
GitHub: https://github.com/ahruslan17/siqraft
itch.io: https://ruslan-akhmetzyanov.itch.io/siqraft
Boosty: https://boosty.to/ahruslan17
```

`package.language`: `ru` или `ru-*` (без учёта регистра) → RU; всё остальное,
включая пустую строку, → EN. Проверять через `/^ru(?:-|$)/i.test(language)`.

### Правила распознавания

- «Наша плашка» — только **точное** совпадение всего блока (RU или EN),
  включая текст первой строки и все три URL.
- `applyCredit(text, lang)`:
  0. если `isEditedCredit(text)` и точного блока нет — вернуть текст без
     изменений (не плодить второй маркер);
  1. удалить из текста все точные блоки RU и EN вместе с одним разделителем
     `\n\n`, который мы сами добавляли;
  2. если после удаления текст пуст — вернуть блок;
  3. иначе убрать завершающие пустые строки и вернуть
     `очищенный текст + "\n\n" + блок`.
- `removeCredit(text)`: удалить только точные блоки и **один** соседний
  разделитель `\n\n` — тот, что стоит перед блоком; если блок в начале текста,
  то следующий за ним. Примеры: `user\n\nBLOCK` → `user`;
  `BLOCK\n\nuser` → `user`; `a\n\nBLOCK\n\nb` → `a\n\nb` (второй разделитель
  принадлежит пользователю). Пользовательский текст вернуть без изменений
  (допустимо убрать только завершающие пустые строки, которые остались от
  разделителя).
- Плашка всегда стоит **в конце** комментария. Так начало пользовательского
  текста не сдвигается, а при возможной обрезке до 350 символов первой
  пострадает плашка, а не данные автора.
- Если в тексте есть строка, начинающаяся с `Сделано в Siqraft` или
  `Made with Siqraft`, но блок не совпадает точно, считаем, что пользователь
  отредактировал плашку руками: **ничего не удаляем и второй блок не добавляем**.
  Чекбокс показывает «включено» с пометкой «подпись изменена вручную»; снятие
  галочки удаляет только точный блок, отредактированный текст остаётся.
- Смена языка: если точный блок есть, `package.setMeta` с новым `language`
  заменяет его на блок нового языка. Если блок отредактирован — не трогаем.
- Повторное применение (`applyCredit` дважды) даёт тот же текст — это и есть
  идемпотентность.

Разделитель — ровно одна пустая строка (`\n\n`), не больше. Это важно, чтобы
повторные сохранения не накапливали пустые строки.

### Пользовательский текст

Пользовательский текст не теряется: удаляется только точный блок и один
разделитель. Если автор дописал свой текст после плашки, блок остаётся точным
и снимается, а текст автора остаётся. Если автор изменил хотя бы один символ
внутри блока, блок больше не «наш» и автоматически не трогается.

## 5. Где это делать в нашем коде

### Запись `.siq` не должна добавлять плашку «на лету»

`INV-F2` требует `read(write(m)) == m` для любой валидной модели
(`docs/invariants.md:20`). Если добавлять плашку только в `writePackage` или в
`coreCodec.write`, то после сохранения в файле будет текст, которого нет в
модели; `read(write(m))` вернёт уже другой `comments`, и инвариант сломается.
Плюс `INV-M1` говорит, что модель меняет только `applyOp`
(`docs/invariants.md:59`). Поэтому плашка должна быть **обычным содержимым
модели**, а не украшением на записи.

Писатель остаётся чистым: `packages/core/src/xml/write.ts:39-51` сериализует
`info.comments` как есть (`write.ts:245-283`). Никаких изменений в
`writePackage` не нужно.

### Операция и модель

Добавить в `packages/core/src/ops/package/package.ts` операцию
`package.setCredit { enabled: boolean }`:

- `enabled: true` — `applyCredit(pkg.info.comments, pkg.language)`;
- `enabled: false` — `removeCredit(pkg.info.comments)`;
- обратная операция — `package.setInfo { comments: <точный прежний текст> }`,
  чтобы undo возвращал ровно то же состояние, включая пользовательский текст
  (`INV-M3`, `docs/invariants.md:61`);
- регистрация в `packageOps` (`package.ts:216-221`) автоматически даёт команду
  `siqraft op package.setCredit` и MCP-инструмент (`INV-C2`).

Синхронизацию языка сделать в существующей `package.setMeta`
(`package.ts:52-116`): если меняется `language` и в `comments` есть точный блок,
заменить его на блок нового языка. Обратная операция должна вернуть и прежний
`language`, и прежний `comments` (batch из `package.setMeta` и
`package.setInfo`).

Создание пакета: добавить в `createEmptyPackage` опцию
`{ credit?: boolean }` (по умолчанию `false`, чтобы не менять тесты и
восстановление старых документов). Пользовательские пути создания передают
`credit: true`:

- `packages/server/src/documents/document-service.ts:280-284` (`newDoc`);
- `packages/server/src/documents/document-service.ts:770-772` (восстановление
  документа, созданного как новый);
- `packages/commands/src/package-file.ts:52-62` (`siqraft create`);
- `packages/commands/src/backend.ts:240-247` (создание при `--create`);
- `apps/web/src/backend/in-process.ts:71-74` (`doc.new` в Web-режиме).

Пакет, созданный в Siqraft, получает плашку сразу; это и есть «по умолчанию
включена» для новых пакетов. Язык на момент создания пустой → EN; если
пользователь затем ставит `language = ru`, `package.setMeta` заменит блок на RU.

### Автосохранение и CLI/MCP

Отдельного хука сохранения не нужно. `DocumentService` пишет текущую модель через
`codec.write` (`packages/server/src/documents/document-service.ts:480`), а
автосохранение запускается после операций (`document-service.ts:953-975`).
Если плашка уже в модели, она попадёт в файл при любом сохранении — ручном,
автосохранении, закрытии, без отдельной ветки кода.

CLI и MCP идут через тот же реестр операций: `packages/core/src/ops/registry.ts:79`,
`packages/cli/src/cli.ts:114`, `packages/commands/src/package-file.ts:52-66`,
`packages/mcp/src/backend.ts`. Новая операция автоматически появляется в
`siqraft op` и MCP; отдельный CLI-флаг `--credit` не обязателен. Для сценария
«создать пакет из CLI» достаточно, чтобы `siqraft create` создавал пакет с
плашкой.

### Импорт чужого пакета

Предложение: **не добавлять плашку при открытии и не добавлять её при
сохранении без действий пользователя**. В модели импортированного пакета блока
нет, значит чекбокс «Добавлять подпись Siqraft» снят; включение — одно действие
пользователя, после него `package.setCredit` добавит блок и автосохранение
запишет файл. Это осознанное отступление от буквального «по умолчанию
включена»: брендировать чужой пакет без действия пользователя — ровно тот риск,
от которого предостерегает тикет.

Если владелец всё же хочет «включено для всех, включая импорт», это уже другое
решение: нужен флаг в настройках приложения (рядом с `editor.autosave`,
`packages/server/src/settings/types.ts:18-22`, `store.ts:14-15`) и операция
`package.setCredit` при первом сохранении/первой правке. Тогда состояние
«выключено» для конкретного пакета придётся хранить отдельно (по id пакета в
данных приложения), иначе после переоткрытия оно снова станет «включено».
В рамках `INV-F2` хранить этот флаг в самом `.siq` нельзя, кроме нештатного
файла-маркера в контейнере; это расширение формата, которого тикет не просит.

### UI

Чекбокс — в свойствах пакета, рядом с комментарием:
`apps/web/src/editor/PackageEditor.tsx:226-238`. Состояние — `hasCredit`
(точный блок) или `isEditedCredit` (маркер есть, блок изменён); по клику шлёт
`package.setCredit` с группой `package:credit`. Текст — i18n-ключи в
`apps/web/src/i18n/ru.ts` и `en.ts` (рядом с `publisher`, `comment`). Если блок
отредактирован вручную, показывать подсказку «подпись изменена вручную», не
удалять её автоматически; снятие галочки в этом состоянии удаляет только точный
блок, а изменённый текст оставляет.

## 6. Рекомендация

1. Поле — только `info/comments`, блок в конце текста.
2. Текст — ровно блоки из §4 (181/179 символов, три ссылки, две языковые
   версии).
3. Маркер — точное совпадение всего блока; удаление/обновление только по
   точному совпадению; отредактированный блок считается пользовательским.
4. Состояние «включено» — наличие точного блока в пакете. Новые пакеты Siqraft
   получают блок сразу; импортированные — только после явного включения.
5. `publisher`, `contactUri`, `tags`, `authors`, `logo` не трогаем.
6. Ссылки будут видны, но не кликабельны; это ограничение обоих клиентов.
7. Плашка добавляет ~11 с к старту desktop-игры при 181 символе и дефолтной
   скорости чтения. Если это неприемлемо, альтернативы с видимостью на старте
   без изменения защищённых полей нет — тогда нужно менять продуктовую рамку,
   а не формат.

## 7. Нарезка на тикеты

### R-CREDIT-1 — ядро: блок, операция, язык, тесты, oracle

Файлы:

- `packages/core/src/credit.ts` (новый): константы RU/EN, `applyCredit`,
  `removeCredit`, `hasCredit`, `isEditedCredit`.
- `packages/core/src/credit.test.ts` (новый).
- `packages/core/src/ops/package/package.ts`: `package.setCredit`, синхронизация
  языка в `package.setMeta`, регистрация в `packageOps`.
- `packages/core/src/ops/package/package.test.ts`.
- `packages/core/src/index.ts`: экспорт helper'ов.
- `packages/core/src/compat/package.oracle.test.ts`: пакет с плашкой проходит
  `oracle dump` (дампы совпадают) и `oracle play` (`ok`, без `unsupported`).

Приёмка:

- `applyCredit` дважды даёт тот же блок; RU/EN выбираются по `language`;
- `removeCredit` удаляет только точный блок и не трогает пользовательский
  текст, включая текст до и после блока;
- отредактированный вручную блок не удаляется и не дублируется;
- `undo(package.setCredit)` возвращает исходный `comments` побайтно;
- смена `language` заменяет точный блок, но не отредактированный;
- `package.setCredit` виден в `siqraft op` и MCP-паритетном тесте;
- oracle на пакете с плашкой: дампы `core` и SIPackages равны, `oracle play`
  зелёный.

### R-CREDIT-2 — создание пакета с плашкой по умолчанию

Зависит от R-CREDIT-1. Файлы:

- `packages/core/src/model/package.ts`: опция `credit` у `createEmptyPackage`
  (по умолчанию `false`).
- `packages/server/src/documents/document-service.ts`: `newDoc` и
  восстановление `source: 'new'` передают `credit: true`.
- `packages/commands/src/package-file.ts`, `packages/commands/src/backend.ts`,
  `apps/web/src/backend/in-process.ts`: пользовательское создание передаёт
  `credit: true`.
- тесты создания и восстановления в `packages/server/src/documents/*`,
  `packages/commands/src/*`, `apps/web/src/backend/*`.

Приёмка:

- `siqraft create` создаёт `.siq` с блоком EN (пустой `language`);
- `doc.new` в server и Web даёт тот же блок;
- восстановление нового документа возвращает блок, а журнал с
  `package.setCredit false` — убирает его;
- существующие тесты `createEmptyPackage` не меняются (по умолчанию `false`);
- импорт пакета без блока не добавляет блок при открытии и не пишет файл.

### R-CREDIT-3 — галочка в свойствах пакета

Зависит от R-CREDIT-1; для проверки «новый пакет» — от R-CREDIT-2. Файлы:

- `apps/web/src/editor/PackageEditor.tsx`: чекбокс и вызов
  `package.setCredit`.
- `apps/web/src/i18n/ru.ts`, `apps/web/src/i18n/en.ts`: подпись, подсказка,
  состояние «изменено вручную».
- `apps/web/src/editor/structure-editors.test.tsx` или новый
  `PackageEditor.test.tsx`.
- e2e: включение/выключение → автосохранение → повторное открытие.

Приёмка:

- новый пакет: галочка включена, блок виден в комментарии;
- снятие галочки удаляет точный блок; пользовательский текст остаётся;
- повторное включение не дублирует блок;
- после автосохранения (X21) файл на диске содержит/не содержит блок
  соответственно;
- отредактированный вручную блок не удаляется, показывается подсказка;
- импортированный пакет без блока: галочка снята, открытие не меняет файл.

## 8. Не подтверждено и открытые вопросы

- **Обрезка на сервере SIGame Online.** Публичного кода игрового сервера нет;
  SIContentService XML не парсит. Нужна ручная проверка на живом сервере:
  загрузить пакет с комментарием 349+ символов и посмотреть, дошли ли последние
  строки. В этом спайке приложение не запускалось.
- **Переносы строк в desktop.** Код передачи сохраняет `\n`, но WPF
  `TextRange` отдельно не проверялся. Нужен визуальный тест: четыре строки
  плашки не должны склеиться в одну.
- **Кликабельность ссылок.** По коду её нет ни в desktop, ни в Online. Если
  продукту нужны именно кликабельные ссылки, это не решается полем
  `info/comments`; придётся менять способ показа (логотип/контент), что
  запрещено рамками.
- **Скорость старта.** Комментарий с плашкой (181 символ) задерживает старт
  desktop-игры на ~11 с при `ReadingSpeed = 20`. Если это много, нужно либо
  сокращать текст (три URL уже дают ~125 символов), либо принять паузу, либо
  пересматривать продуктовую рамку.
- **Поведение при импорте.** Рекомендация — не брендировать импортированный пакет
  без действия пользователя. Это ответ на вопрос тикета, но он расходится с
  буквальным «по умолчанию включена» для чужого файла; решение за владельцем.
- **Лимит 350.** Наш валидатор выдаёт `limits.exceeded`, если комментарий с
  плашкой превышает 350. Запись не блокируется; нужно решить, показывать ли
  предупреждение в момент включения галочки.

## 9. Решение владельца (обязательно для тикетов)

Отменяет §4 «Блок» (текст) и §5 «Импорт чужого пакета» там, где они расходятся.

**Текст — две строки, без `https://`** (паузы на чтение меньше, ссылки всё равно не кликабельны):

```
Сделано в Siqraft — github.com/ahruslan17/siqraft
Поддержать: boosty.to/ahruslan17
```

```
Made with Siqraft — github.com/ahruslan17/siqraft
Support: boosty.to/ahruslan17
```

Маркер первой строки для `isEditedCredit` — `Сделано в Siqraft` / `Made with Siqraft`. Остальные правила §4
(точный блок, в конце, разделитель `\n\n`, отредактированный не трогаем, смена языка) — без изменений.

**Все паки, включая открытые чужие.** Глобальная настройка приложения «Добавлять подпись Siqraft в пакеты»
(по умолчанию включена). Для открытого пакета без блока: блок добавляется операцией `package.setCredit true`
**при первой правке** (пользователя или агента) — не при открытии: открытие без правок файл не меняет.
Отдельная запись в журнале/undo, чтобы её было видно и можно было откатить. Снятие галочки в свойствах
пакета удаляет блок и запоминает отказ для этого пакета (по `package.id`, в данных приложения рядом с
настройками), чтобы при следующем открытии и правке блок не вернулся. Повторное включение галочки снимает
отказ. Глобальная настройка выключена → ничего не добавляется автоматически (новые пакеты тоже без блока);
галочка в пакете работает вручную.

**Тикеты:** R-CREDIT-1 (ядро) → R-CREDIT-2 (новые пакеты) → R-CREDIT-3 (галочка в свойствах пакета) →
R-CREDIT-4 (глобальная настройка, авто-добавление при первой правке открытого пакета, отказ по `package.id`).
