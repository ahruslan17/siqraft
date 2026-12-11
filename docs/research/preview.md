# R-PREVIEW — режим предпросмотра пака «как в игре»

Спайк по [R-PREVIEW](../tickets/R-PREVIEW.md). Дата проверки: 2026-12-11.
Код приложения не менялся, сборки не запускались, процессы и данные владельца
не трогались.

Источники:

- SI (SIGame, SIEngine, SIUI): клон `~/.cache/siqraft/SI`, SHA
  `5bf9de66301c08d9a8bb35726d741bf15f2b4cbc` (2026-12-06).
- SIOnline (веб-клиент SIGame Online): клон `https://github.com/VladimirKhil/SIOnline`,
  SHA `65868528b38d4e52e6280cf43f8ab32a79bcf55b` (2026-12-07), лицензия —
  см. §2.2.
- Наш код: `packages/core`, `apps/web`, `tools/oracle`.

Ссылки на исходники даны как `SI:путь:строка` и `SIO:путь:строка`. Полные
permalink-ссылки — в §6.

Макет лежит в основном checkout: `Artifacts/R-PREVIEW/mockup.html`; там же
семь PNG 1440×900 (`01-package-start.png` … `07-final.png`). Экраны
переключаются якорем: `#start`, `#table`, `#text`, `#image`, `#answer`,
`#special`, `#final`.

## Краткий вывод

1. **Рекомендация — вариант A:** свой режим в `apps/web` на чистой модели
   сцен в `packages/core`. Данные для него уже есть: снимок пакета, дерево
   узлов, `questionContentItems`/`answerContentItems`, `media.get`. Новых
   зависимостей не нужно.
2. **Пиксельного совпадения с SIGame не будет.** SIGame и SIOnline считают
   размеры, веса и шрифты в UI, а не берут их из `.siq`. Предпросмотр может
   совпасть по составу экранов и порядку шагов. Для этого нужен отдельный
   трассировщик `oracle play --trace`, потому что текущий `oracle play`
   отдаёт только сводку.
3. **MVP:** кнопка в шапке, полноэкранный слой, старт «весь пак» или «с
   текущего узла», экран пака, заставка раунда, табло, объявление темы,
   пошаговый экран вопроса с медиа, ответ и `answer`-содержимое, бейдж
   спецвопроса, финальный список тем только для чтения, Esc назад в редактор.
   Без игроков, очков, таймеров, ставок и сети.
4. **Вариант B отпадает из-за лицензии и чужой архитектуры.** В SIOnline
   `LICENSE` — GPL-3.0, а `package.json` — MIT. Это противоречие само по
   себе риск. Компоненты завязаны на React 17, Redux и серверные сообщения,
   у нас React 19 и свой store.
5. **Вариант C не нужен.** `SIEngine` запускается без WPF, но он не рисует
   экран. Он отдаёт события, а рендер всё равно придётся писать.
   Плюс .NET-рантайм в Electron, временный `.siq` для несохранённых правок и
   упаковка под две ОС. Движок остаётся оракулом, не рантаймом предпросмотра.

## 1. Что видит игрок и ведущий

### 1.1. Общая сцена и роли

Игрок и ведущий видят одну сцену `Table`. Ведущий получает дополнительную
панель `ShowmanView` и подсказки, игрок — поле ввода ответа
(`SI:src/SIGame/SIGame/View/Studia.xaml:340`,
`SI:src/SIGame/SIGame/View/Studia.xaml:389-412`,
`SI:src/SIGame/SIGame/View/AnswerView.xaml:19-35`). В предпросмотре редактора
достаточно сцены наблюдателя: роли, очки и таймеры не моделируются.

В Online сцена устроена так же: `GameTable` выбирает режим по `TableMode`,
рисует подпись сверху и контент по центру
(`SIO:src/components/gameTable/GameTable/GameTable.tsx:33-81`,
`SIO:src/components/gameTable/GameTable/GameTable.tsx:97-206`).

### 1.2. Стартовый экран пака

Последовательность в desktop:

1. На `GameStage.Begin` игра показывает `TableStage.Sign`: логотип из
   настроек (по умолчанию логотип SIUI) и подпись «Автор игры — Владимир
   Хиль» (`SI:src/SIGame/SIGame.ViewModel/ViewModel/Logic/ViewerHumanLogic.cs:483-485`,
   `SI:src/Common/SIUI/Table.xaml:862-871`,
   `SI:src/Common/SIUI/Properties/Resources.ru-RU.resx:120-122`).
2. Затем приходит `OnPackage`: логотип пакета и имя пакета уходят на экран
   как image + text. Без логотипа показывается текстовый объект
   (`SI:src/SIGame/SIGame.ViewModel/ViewModel/Logic/ViewerHumanLogic.cs:2126-2144`).
3. `info/comments` в desktop уходит в реплику ведущего и чат
   (`SI:src/SIGame/SIGame.ViewModel/ViewModel/Logic/ViewerHumanLogic.cs:2158-2162`).
   В Online комментарии показываются отдельным полноэкранным текстом
   (`SIO:src/logic/ClientController.ts:1083-1087`), а авторы — отдельным
   экраном (`SIO:src/logic/ClientController.ts:1071-1081`).

У нас плашка «Сделано в Siqraft» / «Made with Siqraft» лежит в
`package.info.comments` (`packages/core/src/credit.ts:1-20`). Значит,
предпросмотр должен показать её на старте пака. В desktop она видна только в чате/реплике, в Online — на
большом экране. Это различие стоит показать в предпросмотре явно, иначе
владелец будет ждать не тот экран.

### 1.3. Заставка раунда и темы игры

На `GameStage.Round` игра пишет название раунда в `StageName` и ставит
`TableStage.Round`; на экране крупный текст, звучит звук начала раунда
(`SI:src/SIGame/SIGame.ViewModel/ViewModel/Logic/ViewerHumanLogic.cs:498-519`).
Табло раунда появляется после показа тем раунда. В Online темы раунда
листаются по одной с шагом 1900 мс, затем открывается табло
(`SIO:src/components/gameTable/TableRoundThemes/TableRoundThemes.tsx:15-86`).

Если правила включают темы игры, перед первым раундом показывается список
тем (`TableStage.GameThemes`), в Online он прокручивается снизу вверх
(`SI:src/Common/SIUI/Table.xaml:875-903`,
`SIO:src/components/gameTable/TableGameThemes/TableGameThemes.tsx:77-111`).

### 1.4. Табло раунда

Табло — таблица «тема × цена». В desktop тема занимает `1*` ширины, клетки
вопросов — `2*`; сетка равномерная, клетки пустые при цене `-1`
(`SI:src/Common/SIUI/Table.xaml:958-1044`). В Online строка темы и клетки
рисуются тем же принципом, активная клетка мигает
(`SIO:src/components/gameTable/RoundTable/RoundTable.tsx:86-142`).

Сыгранная клетка становится пустой сразу при выборе вопроса: SICore пишет
`Question.InvalidPrice` в `RoundInfo` до старта вопроса
(`SI:src/SICore/SICore/Clients/Game/GameController.cs:395-409`). Поэтому в
предпросмотре посещённые клетки нужно гасить, а не оставлять цену.

Пустая тема на табло видна, но выбрать её нельзя; пустые клетки не
выбираются (`docs/format/game-rules.md:225-231`). После раунда игра
показывает таблицу очков и игроков (`TableStage.Score`,
`SI:src/Common/SIUI/Table.xaml:1046-1082`,
`SI:src/SIGame/SIGame/View/Studia.xaml:184-196`); в предпросмотре MVP её нет.

### 1.5. Объявление темы

После выбора клетки игра показывает название темы крупным текстом с
анимацией (`TableStage.Theme`), затем мигает выбранная клетка и начинается
вопрос (`SI:src/SIGame/SIGame.ViewModel/ViewModel/Logic/ViewerHumanLogic.cs:1219-1226`,
`SI:src/Common/SIUI/Table.xaml:909-947`). В Online это `TableMode.Text` или
`TableMode.Object` с автоподбором кегля
(`SIO:src/components/gameTable/GameTable/GameTable.tsx:55-58`).

### 1.6. Экран вопроса

**Порядок шагов.** Скрипт обычного вопроса: `SetAnswerType → ShowContent
(question) → AskAnswer → ShowContent (answer)`
(`SI:src/Common/SIPackages/ScriptsLibrary.cs:37-47`). Движок идёт по шагам
`QuestionEngine.PlayNext`; `ShowContent` отдаёт элементы пачками, а
`waitForFinish` останавливает проход до завершения медиа
(`SI:src/Common/SIEngine.Core/QuestionEngine.cs:345-520`).

**Заголовок.** Сверху подпись «тема · цена» (`Caption`). В desktop она
рисуется отдельной полосой, в Online — `tableCaptionContent`
(`SI:src/Common/SIUI/Table.xaml:1084-1112`,
`SIO:src/components/gameTable/GameTable/GameTable.tsx:154-166`).

**Текст.** Текст растягивается на весь экран и сам подбирает кегль: в
desktop `FillManager.Fill` уменьшает шрифт до вписывания, максимум —
`50 × Zoom` (`SI:src/Common/SIUI/Table.xaml:130-142`,
`SI:src/Common/SIUI/Behaviors/FillManager.cs:12-30`,
`SI:src/Common/SIUI/Behaviors/FillManager.cs:175-210`). В Online
`AutoSizedText` делает то же через `fitElement`, минимум — 1 px
(`SIO:src/components/common/AutoSizedText/AutoSizedText.tsx:104-143`,
`SIO:src/utils/fitElement.ts:1-60`). Прокрутки нет. Очень длинный текст
формально влезает, но читается плохо; это отдельное предупреждение
предпросмотра, а не ошибка формата.

`PartialText`/`QuestionReading` печатает текст по буквам. Это настройка
показа, не формат; в MVP её можно не включать
(`SI:src/Common/SIUI/Table.xaml:578-646`,
`SIO:src/components/gameTable/PartialTextContent/PartialTextContent.tsx:1-90`).

**Картинка.** Рисуется с `Stretch=Uniform` в области контента; при включённом
частичном показе картинка открывается по таймеру
(`SI:src/Common/SIUI/Table.xaml:648-678`,
`SI:src/SIGame/SIGame.ViewModel/ViewModel/Logic/ViewerHumanLogic.cs:970-1000`).
В Online — `ImageContent` внутри `StackedContent`
(`SIO:src/components/gameTable/StackedContent/StackedContent.tsx:20-62`).

**Звук.** Звук играет в фоне. На экране нет плеера: в desktop справа снизу
крутится скрипичный ключ, в Online — `&` в центре или поверх контента
(`SI:src/Common/SIUI/Table.xaml:1150-1210`,
`SIO:src/components/gameTable/TableContent/TableContent.tsx:110-115`).
Громкость — отдельная кнопка в UI, не часть вопроса.

**Видео.** Видео занимает область контента, у него свой таймер; в Online
таймер рисуется поверх видео (`SI:src/Common/SIUI/Table.xaml:679-687`,
`SIO:src/components/gameTable/GameTable/GameTable.tsx:176-181`).

**HTML.** Desktop открывает HTML в WebView2, Online — в iframe
(`SI:src/Common/SIUI/Table.xaml:688-691`,
`SIO:src/components/gameTable/HtmlContent/HtmlContent.tsx:1-80`). Наш
`MediaPreview` HTML не умеет, поэтому в MVP его лучше не проигрывать, а
показать заглушку и предупреждение.

**Смешанное содержимое.** Элементы `question` идут в порядке файла. Каждый
текстовый элемент становится отдельной группой; картинки, видео и HTML
собираются в группы. `waitForFinish` делит показ на паузы
(`SI:src/SIGame/SIGame.ViewModel/ViewModel/Logic/ViewerHumanLogic.cs:925-1010`,
`SI:src/Common/SIEngine.Core/QuestionEngine.cs:470-505`). Веса групп и
колонки в `.siq` не хранятся: desktop считает их по длине текста, Online
получает с сервера (`SI:src/SIGame/SIGame.ViewModel/ViewModel/Logic/ViewerHumanLogic.cs:938-950`,
`SIO:src/components/gameTable/TableContent/TableContent.tsx:51-82`). Значит,
точную геометрию повторить нельзя, порядок и состав — можно.

**Ответ с выбором.** При `answerType=select` варианты рисуются отдельной
колонкой или сеткой, правильный вариант подсвечивается после ответа
(`SI:src/Common/SIUI/Table.xaml:836-858`,
`SIO:src/components/gameTable/AnswerOptions/AnswerOptions.tsx:28-104`).

### 1.7. Показ правильного ответа и `answer`-содержимого

`OnRightAnswer` ставит `TableStage.Answer` и показывает текст правильного
ответа крупно; для выбора вместо этого подсвечивает правильный вариант
(`SI:src/SIGame/SIGame.ViewModel/ViewModel/Logic/ViewerHumanLogic.cs:1153-1200`).

После этого скрипт выполняет `ShowContent` с параметром `answer`
(`SI:src/Common/SIPackages/ScriptsLibrary.cs:298-319`). Если параметра
`answer` нет, движок подставляет первый правильный ответ как текст
(`SI:src/Common/SIEngine.Core/QuestionEngine.cs:378-460`). Поэтому в
предпросмотре нужны два шага: сначала текст ответа, затем содержимое
`answer` (картинка, видео, звук). В Online `setAnswerView` очищает контент
вопроса и добавляет текст ответа, затем `showContent` показывает медиа
ответа (`SIO:src/state/tableSlice.ts:336-355`,
`SIO:src/logic/ClientController.ts:1924-1940`).

### 1.8. Спецвопросы

До вопроса движок вызывает `OnQuestionStart`, и игра показывает большой
ярлык типа, а не текст вопроса: «ВОПРОС СО СТАВКОЙ», «ВОПРОС С СЕКРЕТОМ»,
«ВОПРОС ДЛЯ СЕБЯ», «Вопрос для всех со ставкой», «Вопрос с кнопкой»
(`SI:src/SIGame/SIGame.ViewModel/ViewModel/Logic/ViewerHumanLogic.cs:1314-1405`,
`SI:src/SIGame/SIGame.ViewModel/Properties/Resources.ru-RU.resx:612-640`).
Тема текущего вопроса подсвечивается, остальные гаснут; для `secret` —
наоборот, все темы скрываются (`SI:src/SIGame/SIGame.ViewModel/ViewModel/Logic/ViewerHumanLogic.cs:1407-1432`).

Дальше идёт обычный контент вопроса по скрипту:

- `stake`/`stakeAll` — ставка, затем вопрос;
- `secret` — выбор темы и цены, затем вопрос;
- `secretPublicPrice` — цена объявляется до выбора отвечающего;
- `secretNoQuestion` — вопроса нет, сразу `Accept`;
- `noRisk`/`forYourself` — отвечающий «для себя» и умножение цены;
- `forAll` — все отвечают.

Точный порядок шагов — в `ScriptsLibrary.cs:75-157` и
`docs/format/game-rules.md:73-93`. В предпросмотре ставки, выбор игрока и
очки не симулируются: достаточно бейджа и одной строки «что произойдёт в
игре». Это совпадает с предложением тикета.

### 1.9. Финальный раунд

Финал играется по правилам `StakeAll` + `RemoveOtherThemes`
(`SI:src/Common/SIEngine/Rules/WellKnownGameRules.cs:62-86`). Сначала
показывается список тем (`TableStage.Final` / `ThemeStack`), затем игроки
по очереди вычёркивают темы, пока не останется одна
(`SI:src/Common/SIEngine/QuestionSelectionStrategies/RemoveOtherThemesStrategy.cs:68-120`,
`SIO:src/components/gameTable/ThemeStack/ThemeStack.tsx:11-70`). После этого
играется первый вопрос оставшейся темы; все вопросы — только при
`PlayAllQuestionsInFinalRound` (`docs/format/game-rules.md:95-102`).

В предпросмотре можно показать список тем и отметить, что в игре темы
вычёркиваются, а ставки делает игрок. Симуляция вычёркивания и ставок в MVP
не нужна.

### 1.10. Различия desktop и Online

| Что | SIGame desktop | SIGame Online |
| --- | --- | --- |
| Старт пака | логотип + имя, комментарии в чате | логотип + имя, авторы и комментарии отдельными экранами |
| Табло | WPF `Table`, тема `1*`, клетки `2*` | React `RoundTable`, те же роли |
| Текст | `FillManager` | `AutoSizedText` + `fitElement` |
| Звук | скрипичный ключ | `&` |
| HTML | WebView2 | iframe |
| Финальные темы | `TableStage.Final` | `ThemeStack` |

Эти различия не меняют модель сцен. Они меняют только оформление, поэтому
предпросмотр может показывать один согласованный вариант и не обещать
побитовое совпадение с двумя клиентами сразу.

## 2. Как сделать у нас: A, B или C

### 2.1. Что уже есть в продукте

- Снимок пакета `DocState.snapshot` — это `PackageJson`, без функций и
  байтов медиа (`apps/web/src/store/store.ts:42-78`,
  `packages/protocol/src/package-json.ts:18-30`).
- Дерево узлов и контекст узла: `buildIndex`, `findQuestionContext`,
  `nodeBreadcrumb` (`apps/web/src/tree/model.ts:39-95`,
  `apps/web/src/lib/breadcrumb.ts:1-40`).
- Содержимое вопроса и ответа: `questionContentItems`,
  `answerContentItems`, `answerOptionsOf`, `answerTypeOf`
  (`apps/web/src/editor/helpers.ts:1-70`).
- Медиа: `media.get` отдаёт `{ mime, base64 }`, `MediaPreview` делает object
  URL и умеет image/audio/video (`packages/protocol/src/methods.ts:169-177`,
  `apps/web/src/media/MediaPreview.tsx:1-160`).
- Проверки: `docStore.validate()` и `Issue[]` уже в store
  (`apps/web/src/store/store.ts:95-120`,
  `packages/core/src/validate/rules.ts:1-110`).

Ничего из этого не нужно переписывать. Предпросмотр — новый потребитель
тех же данных.

### 2.2. Вариант A — свой режим в `apps/web`

**Модель сцен в `packages/core`.** Чистая функция получает пакет и точку
старта, возвращает линейный список сцен. React в `core` нет.

```ts
type PreviewScene =
  | { kind: 'package'; name: string; logo: string; comments: string }
  | { kind: 'round'; roundIndex: number; name: string }
  | { kind: 'table'; roundIndex: number; played: ReadonlySet<string> }
  | { kind: 'theme'; roundIndex: number; themeIndex: number; name: string }
  | {
      kind: 'question';
      roundIndex: number;
      themeIndex: number;
      questionIndex: number;
      steps: readonly PreviewStep[];
    }
  | { kind: 'answer'; /* тот же узел, шаг ответа */ }
  | { kind: 'final'; roundIndex: number; themes: readonly string[] };
```

`PreviewStep` — либо пачка контента, либо «вопрос показан, ждём ответа»,
либо «показан ответ». Шаги строятся по тем же правилам, что в
`ScriptsLibrary`: обычный вопрос, спецвопрос, финал. `waitForFinish` режет
контент на паузы. Всё остальное — чистые данные, поэтому модель тестируется
без DOM и без Electron.

**UI в `apps/web`.** Полноэкранный слой внутри `App`, не новый маршрут:
дерево и редактор остаются смонтированными, Esc возвращает на тот же узел.
Кнопка «Предпросмотр» встаёт в `AppHeader` рядом с «Проверить». Внутри —
`PreviewStage` с режимами `package/round/table/theme/question/answer/final`,
клавиши ←/→ и клик по клетке. Медиа — через `media.get` и object URL,
как в `MediaPreview`.

**Оценка.** 8–9 атомарных тикетов по ~30–40 минут. Основная работа — не
логика, а экраны и аккуратная подгонка текста.

**Риски.** Геометрия будет приблизительной; автозапуск звука браузер
блокирует до жеста; HTML и некоторые кодеки придётся ограничить; кастомные
скрипты (`question.script`) в MVP не исполняются.

### 2.3. Вариант B — переиспользовать SIOnline

Формально код на TypeScript и React, но переносить его целиком нельзя:

- **Лицензия.** В репозитории `LICENSE` — GNU GPL-3.0, а в `package.json`
  указано `"license": "MIT"` (`SIO:LICENSE:1-2`, `SIO:package.json:26`).
  Противоречие нужно разрешать с автором. GPL-3.0 требует раскрывать
  производный код под GPL; наш проект MIT. Даже если считать `package.json`
  правильным, остаётся неопределённость, которую нельзя закладывать в
  продукт без письменного решения.
- **Стек.** React 17 и Redux, у нас React 19 и собственный store; SCSS и
  webpack, у нас Vite и CSS Modules (`SIO:package.json:40-95`,
  `apps/web/package.json:1-40`). Репозиторий занимает около 21 МБ, каталог
  `src` — около 3 МБ; размер терпимый, несовместимость важнее.
- **Связь с сервером.** Компоненты читают `state.table`, `state.room2` и
  `ClientController`, то есть завязаны на протокол SIGame Online, а не на
  наш `PackageJson`
  (`SIO:src/components/gameTable/GameTable/GameTable.tsx:97-140`,
  `SIO:src/state/tableSlice.ts:30-105`). Переиспользование превращается в
  перенос половины клиента и адаптер к чужой модели.

Итог: объём не меньше варианта A, а юридический риск выше. Для идей и
поведения SIOnline можно читать, код копировать не нужно.

### 2.4. Вариант C — запускать настоящий SIEngine

`SIEngine` и `SIEngine.Core` — библиотеки `net10.0` без WPF, прогон без UI
возможен (`docs/format/game-rules.md:111-163`). Но:

- движок не рисует экран, он вызывает `ISIEnginePlayHandler` и
  `IQuestionEnginePlayHandler`; рендер всё равно нужен свой;
- в собранном Electron-приложении появится .NET-рантайм и вторая система
  сборки под Linux/Windows;
- несохранённые правки придётся сначала записывать во временный `.siq`,
  а предпросмотр должен показывать именно текущий снимок;
- для ответа пользователя всё равно нужен UI и передача событий обратно.

Движок уже используется как оракул (`tools/oracle/Player.cs:20-70`). Для
предпросмотра он даёт эталон шагов, но не готовый экран. Вариант C не
рекомендуется.

### 2.5. Сравнение

| Вариант | Объём | Лицензия | Совместимость с нашим стеком | Риск |
| --- | --- | --- | --- | --- |
| A. Свой React-режим | 8–9 тикетов | наша | полная | средний: геометрия и медиа |
| B. Компоненты SIOnline | 20+ тикетов | GPL-3.0 / MIT, противоречие | низкая | высокий: лицензия и чужая модель |
| C. SIEngine в приложении | 6–8 тикетов + упаковка | MIT | низкая | высокий: рантайм, временные файлы, нет UI |

**Рекомендация: A.**

## 3. Скоуп MVP

### 3.1. Что входит

1. Кнопка «Предпросмотр» в шапке. Неактивна без открытого документа.
2. Полноэкранный слой внутри приложения. Esc и кнопка «Закрыть» возвращают
   в редактор на тот же узел.
3. Два старта: «весь пак с начала» и «с текущего узла». Текущий узел — раунд,
   тема или вопрос; для раунда и темы предпросмотр начинает с их табло.
4. Экран пака: имя, логотип, `info.comments` (плашка «Сделано в Siqraft»).
5. Заставка раунда, список тем раунда по одной, табло раунда. Сыгранные
   клетки пустые.
6. Объявление темы.
7. Экран вопроса по шагам содержимого: текст, картинка, звук, видео. Текст
   подбирает кегль и не прокручивается. Звук и видео реально играют.
8. Показ правильного ответа, затем содержимое `answer`.
9. Бейдж спецвопроса с кратким описанием того, что произойдёт в игре.
10. Финальный список тем только для чтения, с пометкой, что вычёркивание и
    ставки не симулируются.
11. Панель предупреждений по текущей сцене.
12. Клавиши ←/→, клик по клетке, пробел как «далее», Esc как «закрыть».

### 3.2. Чего в MVP нет

- игроков, очков, таймеров, проверки ответов;
- сети и SIGame Online;
- симуляции ставок, выбора отвечающего, вычёркивания тем;
- исполнения произвольных `question.script`;
- печати текста по буквам и частичного показа картинки;
- HTML-контента (заглушка и предупреждение);
- пиксельного совпадения с SIGame;
- редактирования пакета из предпросмотра.

### 3.3. Поправки к предложению из тикета

- **Добавить экран пака.** Без него плашка «Made in Siqraft» не видна, а
  именно про неё спрашивал владелец.
- **Добавить финальный список тем.** Он дешёвый (один экран) и отвечает на
  вопрос «как будет в игре». Симуляцию вычёркивания не делать.
- **Старт «с текущего узла» должен принимать раунд и тему**, не только
  вопрос.
- **Ответ и `answer`-содержимое — два шага.** Игра показывает их
  последовательно; склеивать в один экран нельзя.
- **HTML вынести за MVP.** `MediaPreview` его не поддерживает; sandbox для
  чужого HTML — отдельное решение по безопасности.
- **Не включать автоматическую проверку пакета на каждом шаге.** Панель
  предупреждений берёт последний `doc.issues` и добавляет проверки, которые
  зависят от сцены.

### 3.4. Нарезка на тикеты

Один тикет — один MR и один логический шаг. Оценки — по 40 минут; если
тикет не влезает, его режут по экрану, а не по слоям.

| ID | Что делает | Файлы | Зависит | ~ |
| --- | --- | --- | --- | --- |
| PV01 | Модель сцен и проход обычного раунда: пакет, раунд, табло, тема, вопрос, ответ | `packages/core/src/preview/**`, тесты | — | 40 мин |
| PV02 | Спецвопросы, финал, `answer`-содержимое, fallback на `right` | `packages/core/src/preview/**`, тесты | PV01 | 40 мин |
| PV03 | Оболочка: кнопка в шапке, полноэкранный слой, старт с узла, клавиши, i18n | `apps/web/src/App.tsx`, `components/AppHeader*`, `preview/shell*`, `i18n/*` | PV01 | 40 мин |
| PV04 | Экраны пака, раунда, табло, темы | `apps/web/src/preview/**`, CSS | PV03 | 40 мин |
| PV05 | Текстовый вопрос и текст ответа с автоподбором кегля | `apps/web/src/preview/**` | PV03 | 40 мин |
| PV06 | Медиа вопроса и ответа: image/audio/video через `media.get` | `apps/web/src/preview/**` | PV03 | 40 мин |
| PV07 | Панель предупреждений и переход к узлу | `apps/web/src/preview/**`, `i18n/*` | PV03 | 40 мин |
| PV08 | `oracle play --trace`: JSON-трасса шагов | `tools/oracle/**` | — | 40 мин |
| PV09 | Фикстуры и тест паритета TS-сцен с трассой | `packages/core/src/preview/**`, `fixtures/**` | PV02, PV08 | 40 мин |

PV08 меняет инструмент оракула, не код приложения. Без него PV09 проверяет
только собственные ожидания. С PV08 появляется эталон порядка шагов.

## 4. Предупреждения предпросмотра

### 4.1. Что уже даёт валидатор

Валидатор уже знает почти всё, что нужно показать рядом со сценой. Коды
стабильные, тексты — в `messages.ru.ts`/`messages.en.ts`
(`packages/core/src/validate/rules.ts:1-110`,
`packages/core/src/validate/messages.ru.ts:1-45`).

| Код | Где показывать | Что значит для предпросмотра |
| --- | --- | --- |
| `question.noRightAnswer` | экран ответа | правильного ответа нет, игра покажет пустоту |
| `media.missing` | сцена с медиа | файла нет, будет плашка ошибки |
| `media.badExtension` | сцена с медиа | при `quality` игра не покажет файл |
| `media.tooLarge` | сцена с медиа | при `quality` игра не покажет файл |
| `media.externalWithQuality` | сцена с медиа | внешняя ссылка запрещена |
| `question.unsupportedType` | экран вопроса | игра пропустит вопрос |
| `answer.selectTooFewOptions` | экран выбора | выбор не покажется, вопрос пойдёт без него |
| `question.emptySlot` | табло | клетка пустая, вопрос не играется |
| `theme.empty` | табло | тема видна, но не выбирается |
| `final.themeUnplayable` | финальный список | тема не играется |
| `final.extraQuestions` | финальный список | играется только первый вопрос |
| `round.unknownType` | заставка раунда | раунд пойдёт как обычный |
| `limits.exceeded` | текст вопроса | текст длиннее 350 символов; в игре он всё равно влезет, но мелко |
| `package.noPlayableQuestions` | старт | предпросмотр сразу упрётся в пустоту |

### 4.2. Что нужно добавить

Это проверки предпросмотра, а не валидатора пакета: они зависят от экрана,
браузера или сцены. Коды можно держать в `apps/web` с i18n, не добавляя в
`RULES`.

| Код | Условие | Зачем |
| --- | --- | --- |
| `preview.textOverflow` | после подгонки кегль ниже 18 px или строк больше 12 | предупредить, что в игре текст будет нечитаемым |
| `preview.noScreenContent` | в вопросе нет screen-контента, только звук или ничего | объяснить пустой экран и скрипичный ключ |
| `preview.customScript` | у вопроса есть `script`, который не входит в поддерживаемый набор | предпросмотр покажет только стандартные шаги |
| `preview.htmlUnsupported` | в вопросе есть `html` | предпросмотр не открывает чужой HTML |
| `preview.externalMediaBlocked` | внешняя ссылка не загрузилась | CORS/сеть, а не ошибка пакета |
| `preview.mediaPlaybackFailed` | браузер не смог воспроизвести файл | кодек или битый файл |
| `preview.finalNotSimulated` | финальный раунд | ставки и вычёркивание не симулируются |

### 4.3. Как показывать

Индикатор на сцене (точка у элемента) и список в правой панели. Клик по
предупреждению переводит редактор на узел, если у предупреждения есть
`nodeId` или `path`. Предупреждения не блокируют предпросмотр и не влияют
на сохранение.

Свежесть: `doc.issues` может быть старым. Варианты — вызывать
`docStore.validate()` при открытии предпросмотра или показывать «проверка
устарела». Решение за владельцем (§5).

## 5. Открытые решения для владельца

| Вопрос | Варианты | Рекомендация |
| --- | --- | --- |
| Цель предпросмотра | пиксельное совпадение / совпадение состава и порядка шагов | состав и порядок; пиксельное совпадение не обещать |
| Где открывать | новый маршрут / полноэкранный слой | слой: редактор и дерево остаются на месте |
| Старт по умолчанию | всегда с начала пака / с выбранного узла | с выбранного узла, если он есть; иначе с начала |
| Финал в MVP | только список / список + вычёркивание / не включать | список только для чтения; вычёркивание позже |
| Спецвопросы | только бейдж / бейдж + описание / симуляция ставок | бейдж + одна строка описания |
| Плашка в предпросмотре | как в desktop (чат) / как в Online (экран) / оба | экран пака с комментариями; различие подписать |
| HTML | заглушка / iframe в sandbox / не показывать | заглушка + предупреждение в MVP |
| Свежесть проверок | последний `doc.issues` / перезапуск `validate()` при открытии | перезапуск при открытии, если это быстро; иначе пометка «устарело» |
| Трасса оракула | отдельный тикет PV08 / ручные фикстуры | PV08: без трассы паритет не проверить |
| Автозапуск медиа | сразу / по кнопке | по кнопке: браузер всё равно блокирует звук без жеста |

## 6. Ссылки на исходники

Базовые URL:

- `SI` = `https://github.com/VladimirKhil/SI/blob/5bf9de66301c08d9a8bb35726d741bf15f2b4cbc/`
- `SIO` = `https://github.com/VladimirKhil/SIOnline/blob/65868528b38d4e52e6280cf43f8ab32a79bcf55b/`

| Что | Ссылка |
| --- | --- |
| Стартовый экран `Sign` | [`SI:src/Common/SIUI/Table.xaml:862-871`](https://github.com/VladimirKhil/SI/blob/5bf9de66301c08d9a8bb35726d741bf15f2b4cbc/src/Common/SIUI/Table.xaml#L862-L871) |
| `OnPackage` | [`SI:src/SIGame/SIGame.ViewModel/ViewModel/Logic/ViewerHumanLogic.cs:2126-2144`](https://github.com/VladimirKhil/SI/blob/5bf9de66301c08d9a8bb35726d741bf15f2b4cbc/src/SIGame/SIGame.ViewModel/ViewModel/Logic/ViewerHumanLogic.cs#L2126-L2144) |
| Заставка раунда | [`SI:.../ViewerHumanLogic.cs:498-519`](https://github.com/VladimirKhil/SI/blob/5bf9de66301c08d9a8bb35726d741bf15f2b4cbc/src/SIGame/SIGame.ViewModel/ViewModel/Logic/ViewerHumanLogic.cs#L498-L519) |
| Табло раунда | [`SI:src/Common/SIUI/Table.xaml:958-1044`](https://github.com/VladimirKhil/SI/blob/5bf9de66301c08d9a8bb35726d741bf15f2b4cbc/src/Common/SIUI/Table.xaml#L958-L1044) |
| Сыгранная клетка | [`SI:src/SICore/SICore/Clients/Game/GameController.cs:395-409`](https://github.com/VladimirKhil/SI/blob/5bf9de66301c08d9a8bb35726d741bf15f2b4cbc/src/SICore/SICore/Clients/Game/GameController.cs#L395-L409) |
| Экран вопроса | [`SI:src/Common/SIUI/Table.xaml:1084-1210`](https://github.com/VladimirKhil/SI/blob/5bf9de66301c08d9a8bb35726d741bf15f2b4cbc/src/Common/SIUI/Table.xaml#L1084-L1210) |
| Шаги вопроса | [`SI:src/Common/SIEngine.Core/QuestionEngine.cs:345-520`](https://github.com/VladimirKhil/SI/blob/5bf9de66301c08d9a8bb35726d741bf15f2b4cbc/src/Common/SIEngine.Core/QuestionEngine.cs#L345-L520) |
| Скрипты вопросов | [`SI:src/Common/SIPackages/ScriptsLibrary.cs:37-157`](https://github.com/VladimirKhil/SI/blob/5bf9de66301c08d9a8bb35726d741bf15f2b4cbc/src/Common/SIPackages/ScriptsLibrary.cs#L37-L157) |
| Показ ответа | [`SI:.../ViewerHumanLogic.cs:1153-1200`](https://github.com/VladimirKhil/SI/blob/5bf9de66301c08d9a8bb35726d741bf15f2b4cbc/src/SIGame/SIGame.ViewModel/ViewModel/Logic/ViewerHumanLogic.cs#L1153-L1200) |
| Спецвопросы | [`SI:.../ViewerHumanLogic.cs:1314-1405`](https://github.com/VladimirKhil/SI/blob/5bf9de66301c08d9a8bb35726d741bf15f2b4cbc/src/SIGame/SIGame.ViewModel/ViewModel/Logic/ViewerHumanLogic.cs#L1314-L1405) |
| Финал | [`SI:src/Common/SIEngine/Rules/WellKnownGameRules.cs:62-86`](https://github.com/VladimirKhil/SI/blob/5bf9de66301c08d9a8bb35726d741bf15f2b4cbc/src/Common/SIEngine/Rules/WellKnownGameRules.cs#L62-L86) |
| Вычёркивание тем | [`SI:src/Common/SIEngine/QuestionSelectionStrategies/RemoveOtherThemesStrategy.cs:68-120`](https://github.com/VladimirKhil/SI/blob/5bf9de66301c08d9a8bb35726d741bf15f2b4cbc/src/Common/SIEngine/QuestionSelectionStrategies/RemoveOtherThemesStrategy.cs#L68-L120) |
| SIOnline `GameTable` | [`SIO:src/components/gameTable/GameTable/GameTable.tsx:33-206`](https://github.com/VladimirKhil/SIOnline/blob/65868528b38d4e52e6280cf43f8ab32a79bcf55b/src/components/gameTable/GameTable/GameTable.tsx#L33-L206) |
| SIOnline табло | [`SIO:src/components/gameTable/RoundTable/RoundTable.tsx:86-142`](https://github.com/VladimirKhil/SIOnline/blob/65868528b38d4e52e6280cf43f8ab32a79bcf55b/src/components/gameTable/RoundTable/RoundTable.tsx#L86-L142) |
| SIOnline темы раунда | [`SIO:src/components/gameTable/TableRoundThemes/TableRoundThemes.tsx:15-86`](https://github.com/VladimirKhil/SIOnline/blob/65868528b38d4e52e6280cf43f8ab32a79bcf55b/src/components/gameTable/TableRoundThemes/TableRoundThemes.tsx#L15-L86) |
| SIOnline финал | [`SIO:src/components/gameTable/ThemeStack/ThemeStack.tsx:11-70`](https://github.com/VladimirKhil/SIOnline/blob/65868528b38d4e52e6280cf43f8ab32a79bcf55b/src/components/gameTable/ThemeStack/ThemeStack.tsx#L11-L70) |
| SIOnline пакет | [`SIO:src/logic/ClientController.ts:1053-1087`](https://github.com/VladimirKhil/SIOnline/blob/65868528b38d4e52e6280cf43f8ab32a79bcf55b/src/logic/ClientController.ts#L1053-L1087) |
| SIOnline лицензия | [`SIO:LICENSE:1-2`](https://github.com/VladimirKhil/SIOnline/blob/65868528b38d4e52e6280cf43f8ab32a79bcf55b/LICENSE#L1-L2) |
| SIOnline `package.json` | [`SIO:package.json:26`](https://github.com/VladimirKhil/SIOnline/blob/65868528b38d4e52e6280cf43f8ab32a79bcf55b/package.json#L26) |
| Наш `MediaPreview` | `apps/web/src/media/MediaPreview.tsx:1-160` |
| Наши хелперы контента | `apps/web/src/editor/helpers.ts:1-70` |
| Наш валидатор | `packages/core/src/validate/rules.ts:1-110` |
| `oracle play` | `tools/oracle/Player.cs:20-70`, `tools/oracle/README.md:28-40` |

## 7. Что проверено и что осталось

Проверено чтением исходников SI/SIOnline на зафиксированных SHA и нашего
кода. Сборки не запускались, `make check` не нужен по условию тикета.

Не проверено практикой:

- как именно выглядит подгонка длинного текста на реальном пакете при
  1440×900 (оценка по `FillManager`/`fitElement`, не по скриншоту игры);
- воспроизведение `.opus`, `.avif` и HTML в Chromium Electron — нужен
  отдельный прогон на реальных файлах;
- точный список кастомных скриптов, которые встречаются в пакетах
  пользователей. Для MVP они не исполняются и получают предупреждение.
