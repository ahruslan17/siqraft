# R5 — как официальная SIGame играет пакет

## 1. Источник

- Репозиторий: https://github.com/VladimirKhil/SI (MIT), клон `--depth 1`.
- SHA: `5bf9de66301c08d9a8bb35726d741bf15f2b4cbc` (2026-12-06).
- Игра: SIGame `7.13.12` (`Directory.Build.props:6`), приложение
  `src/SIGame/SIGame/App.xaml.cs`.
- Движок: `SIEngine` и `SIEngine.Core` (`src/Common/SIEngine/SIEngine.csproj:3`,
  `src/Common/SIEngine.Core/SIEngine.Core.csproj:3`); модель и формат —
  `SIPackages` (`src/Common/SIPackages/SIPackages.csproj:3`).
- Соседние приложения: SIQuester `6.9.1`, SImulator `3.5.0`
  (`Directory.Build.props:7-8`).
- NuGet: опубликован только `SIPackages`; последняя версия `7.14.0`
  (2026-04-03), в дереве объявлена `7.13.12`
  (`https://www.nuget.org/packages/SIPackages/7.14.0`). `SIEngine` и
  `SIEngine.Core` на NuGet отсутствуют: их flat-container отдаёт 404
  (`https://api.nuget.org/v3-flatcontainer/siengine/index.json`).
- SIGame Online: клиент в этом же репозитории
  (`src/SIGame/SIGame.ViewModel/ViewModel/SIOnlineViewModel.cs`), серверная
  часть и SIContent — вне репозитория, поэтому её проверки помечены
  «не подтверждено».

## 2. Как движок проходит пакет

**Точка входа.** `EngineFactory.CreateEngine` создаёт `GameEngine` из
`SIDocument`, правил, провайдера опций и обработчиков
`ISIEnginePlayHandler`/`IQuestionEnginePlayHandler`
(`src/Common/SIEngine/EngineFactory.cs:20-31`); `SIDocument` хранится в
`EngineBase` (`EngineBase.cs:11-19`). Так же поступает `GameRunner.CreateGame`
(`src/SICore/SICore/GameRunner.cs:133-138`).

**Состояния.** `GameEngine` — конечный автомат `GameStage`:
`Begin → GameThemes → Round → SelectingQuestion → QuestionType → Question →
EndRound → ... → EndGame → None`
(`src/Common/SIEngine/GameStage.cs:6-51`). Шаг — `MoveNext`
(`src/Common/SIEngine/GameEngine.cs:192-228`); цикл продолжается, пока
`CanNext()` (`GameEngine.cs:400`). На `Question` движок вызывает
`QuestionEngine.PlayNext`; `true` означает паузу, `false` — вопрос доигран
(`GameEngine.cs:307-331`).

**События игры.** `ISIEnginePlayHandler` перечисляет колбэки: пакет, темы
игры, раунд, стол раунда, выбор вопроса/темы, удаление темы, вопрос, тип
вопроса, конец вопроса/раунда/пакета
(`src/Common/SIEngine/ISIEnginePlayHandler.cs:10-155`). Порядок для
обычного раунда: `OnPackage → [OnGameThemes] → OnRound → OnRoundThemes →
[AskForQuestionSelection] → OnQuestionSelected → OnQuestion →
OnQuestionType → ... → OnQuestionEnd → OnRoundEnd → ... → OnPackageEnd`
(ср. `GameEngine.cs:230-339`; полный прогон в
`test/Common/SIEngine.Tests/GameEngineTests.cs:17-70`).

**Раунды.** На `Round` движок берёт правила по типу раунда
(`GameRules.GetRulesForRoundType`, `src/Common/SIEngine/Rules/GameRules.cs:29`)
и создаёт стратегию выбора (`GameEngine.cs:261-275`). Если стратегия
говорит `ShouldPlayRound() == false`, раунд пропускается через
`OnRoundSkip` (`GameEngine.cs:275-284`). Поддерживаются стратегии
`SelectByPlayer`, `Sequential`, `RemoveOtherThemes`, `SelectThemeByPlayer`
(`src/Common/SIEngine/Rules/QuestionSelectionStrategyType.cs:6-27`).

**Темы.** Обычный раунд показывает стол `OnRoundThemes` и отдаёт
`IRoundTableController`; финальный — `OnThemeList` и `AskForThemeDelete`
(`src/Common/SIEngine/QuestionSelectionStrategies/RemoveOtherThemesStrategy.cs:68-120`).
Пустые темы не выбираются: `Sequential` перепрыгивает их
(`SequentialStrategy.cs:68-84`), `SelectThemeByPlayer` не включает
(`SelectThemeByPlayerStrategy.cs:28-35`).

**Вопросы.** `GameEngine` создаёт `QuestionEngine` на вопрос и передаёт
опции: false-start, показ ответа, спецвопросы, тип по умолчанию
(`GameEngine.cs:518-537`). `QuestionEngine` идёт по скрипту шагами
`SetAnswerer`, `AnnouncePrice`, `SetPrice`, `SetTheme`, `SetAnswerType`,
`ShowContent`, `AskAnswer`, `Accept`
(`src/Common/SIEngine.Core/QuestionEngine.cs:96-538`).

**Типы вопросов.** Тип берётся из `Question.TypeName`; если это
`QuestionTypes.Default` или `PlaySpecials == false`, подставляется тип
раунда (`QuestionEngine.cs:60-64`). Скрипты:

- обычный/`withButton` — `SetAnswerType → вопрос → AskAnswer → ответ`
  (`src/Common/SIPackages/ScriptsLibrary.cs:37-47`);
- `stake`/`stakeAll` — ставка с видимой или скрытой ценой
  (`ScriptsLibrary.cs:49-73`; `QuestionPlayHandler.cs:311-344`);
- `secret` — секретный отвечающий, тема, объявление и выбор цены
  (`ScriptsLibrary.cs:75-89`); `secretPublicPrice` — цена до выбора
  отвечающего (`ScriptsLibrary.cs:91-105`); `secretNoQuestion` — без
  вопроса, сразу `Accept` (`ScriptsLibrary.cs:107-118`);
- `noRisk`/`forYourself` — отвечающий «для себя» и умножение цены
  (`ScriptsLibrary.cs:120-132`); штраф за неверный ответ обнуляется только
  при `PenaltyType.None` (`GameController.cs:2781-2790`, `GameState.cs:643-658`);
- `forAll` — все отвечают, вопрос и `AskAnswer` с режимом завершения
  (`ScriptsLibrary.cs:134-157`; `QuestionPlayHandler.cs:307-309`);
- устаревшие имена `auction`, `cat`, `bagcat`, `sponsored` остаются в
  константах, но помечены `Obsolete`
  (`src/Common/SIPackages/Core/QuestionTypes.cs:24-76`).

**Финал.** Для `RoundTypes.Final` и `ThemeList` хорошо известные правила
дают `StakeAll` + `RemoveOtherThemes`
(`src/Common/SIEngine/Rules/WellKnownGameRules.cs:62-86`). В финале темы
удаляются до одной, играется первый вопрос оставшейся темы; все вопросы
играются только при `PlayAllQuestionsInFinalRound`
(`RemoveOtherThemesStrategy.cs:103-120`), который в игре берётся из
`RulesSettings.PlayAllThemesInThemesRemovalRound`
(`src/SICore/SICore/GameRunner.cs:25`).

**Медиа.** `QuestionEngine` не открывает файлы, а передаёт `ContentItem`
обработчику (`QuestionEngine.cs:470-503`). Проверка и загрузка — в SICore:
`TryShareContent` классифицирует ссылку, проверяет расширение и наличие,
затем `TryGetMedia` (`GameController.cs:510-585`). Если файла нет,
`ShareMedia` подставляет текст ошибки и игра продолжается
(`GameController.cs:587-629`).

## 3. Прогон без UI

**Вывод: прогон движком возможен: да.** `SIEngine` и `SIEngine.Core` — это
`net10.0`-библиотеки без WPF (`src/Common/SIEngine/SIEngine.csproj:3`,
`src/Common/SIEngine.Core/SIEngine.Core.csproj:3`). В репозитории уже есть
полный прогон: `CompletePackage_SimpleRules_ShouldPlayInFiniteSteps` создаёт
`GameEngine`, крутит `MoveNext`, проверяет `Stage == None` и `OnPackageEnd`
(`test/Common/SIEngine.Tests/GameEngineTests.cs:72-103`). Заглушки —
`SIEnginePlayHandlerMock` и `QuestionEnginePlayHandlerMock`
(`SIEnginePlayHandlerMock.cs:7-115`, `QuestionEnginePlayHandlerMock.cs:7-61`).

Ограничение: это оракул проигрывания, а не подсчёта очков. Заглушки
игроков/ведущего не нужны — `SIEngine` не моделирует игроков, их роль играют
колбэки; `SICore` добавляет `Node`, игроков и таймеры (`GameRunner.cs:28-166`),
поэтому для очков нужен отдельный сценарий, а для «пакет играется» достаточно
`SIEngine`.

Набросок C# (≤ 40 строк, не компилировался; оставшиеся члены интерфейсов —
пустые заглушки):

```csharp
using SIEngine; using SIEngine.Core; using SIEngine.Rules; using SIPackages; using SIPackages.Core;
using var doc = SIDocument.Load(File.OpenRead(args[0]));
var gh = new AutoGameHandler();
var engine = EngineFactory.CreateEngine(WellKnownGameRules.Simple, doc,
    () => new EngineOptions { ShowRight = false, PlaySpecials = true },
    gh, new NoopQuestionHandler());
while (engine.CanNext()) { engine.MoveNext(); gh.InvokePending(); }

sealed class AutoGameHandler : ISIEnginePlayHandler {
    Action<int, int>? _pick; Action<int>? _drop; (int, int) _first;
    public void AskForQuestionSelection(IReadOnlyCollection<(int, int)> o, Action<int, int> cb)
        { _pick = cb; _first = o.First(); }
    public void AskForThemeDelete(Action<int> cb) => _drop = cb;
    public void InvokePending() {
        if (_pick is { } p) { _pick = null; p(_first.Item1, _first.Item2); }
        else if (_drop is { } d) { _drop = null; d(0); }
    }
    // Остальные члены пустые; ShouldPlayRoundWithRemovableThemes() => true.
}

sealed class NoopQuestionHandler : IQuestionEnginePlayHandler {
    public void OnQuestionStart(bool b, ICollection<string> r, Action skip) { }
    public void OnQuestionContent(IReadOnlyCollection<ContentItem> c, bool last) { }
    public void OnAskAnswer(string mode, int duration) { }
    public bool OnButtonPressStart() => false;
    // Остальные члены — пустые заглушки, bool-методы возвращают false.
}
```

Если нужен настоящий ответ игрока, а не просто «дожать» вопрос, обработчик
может вызвать `GameEngine.MoveToAnswer()` после `OnAskAnswer`
(`GameEngine.cs:513-516`).

### 3.1. Трасса шагов (`oracle play --trace`)

`tools/oracle` пишет не только отчёт, но и трассу колбэков движка:

```
oracle play <file.siq> --trace [--rules simple|classic|all]
```

Формат — `{"ok":...,"traces":[{"rules":"...","ok":...,"steps":[...]}]}`.
Порядок шагов — порядок `MoveNext` и колбэков `ISIEnginePlayHandler` /
`IQuestionEnginePlayHandler`.

Шаги: `package`, `gameThemes`, `roundStart`, `roundThemes`, `table`,
`questionSelected`, `questionType`, `content` (с `phase` `question`/`answer`),
`ask`, `rightAnswerShown`, `themeList`, `themeDeleted`, `roundEnd`, `roundSkip`,
`unsupportedQuestion`, `gameEnd`, `error`, `stepLimitHit`. Поля — в
`tools/oracle/README.md`.

Особенности:

- обработчик выбирает минимальную доступную клетку (сначала тема, затем
  вопрос), поэтому трасса идёт как предпросмотр — тема за темой; перебор
  `HashSet` в `SelectByPlayerStrategy` на порядок не влияет;
- для трассы включён `ShowRight = true` (в отчёте `play` — `false`): видны
  `rightAnswerShown` и пачки `answer`; без параметра `answer` движок
  подставляет первый правильный ответ текстом;
- `gameThemes`, `roundThemes` и `table` есть только в classic
  (`ShowGameThemes`, `SelectByPlayerStrategy`); в simple движок их не вызывает;
- пачки `content` режутся по `waitForFinish`, как в TS-предпросмотре
  (`packages/core/src/preview/scenes.ts`);
- финал: движок удаляет темы до одной и играет первый вопрос первой играбельной
  темы. Предпросмотр проходит первый вопрос каждой играбельной темы (PV02:
  вычёркивание не симулируется). `themeList` перечисляет все играбельные темы,
  `questionSelected` — только выбранную; это документированное расхождение;
- `secretNoQuestion` не даёт `rightAnswerShown`: скрипт заканчивается `Accept`.

Тесты: `tools/oracle/Oracle.Tests` (xunit) на `fixtures/examples/example.siq` и
`fixtures/si/test.siq`; запуск — `tools/oracle/test.sh`.

## 4. Ограничения игры поверх формата

**Форматы и размеры медиа.** Для пакетов с контролем качества объявлены
расширения: `.jpg/.jpe/.jpeg/.png/.gif/.webp/.avif`, `.mp3/.opus`, `.mp4`,
`.html` (`src/Common/SIPackages/Models/Quality.cs:22-28`) и рекомендуемые
размеры: 1/5/10/10 МБ (`Quality.cs:11-17`). Проверка включается только при
наличии `quality.marker`: маркер выставляет `Package.HasQualityControl`
(`src/Common/SIPackages/SIDocument.cs:324-329`), после чего SICore запрещает
посторонние расширения (`GameController.cs:537-544`) и превышение размера
(`GameController.cs:631-663`). На десктопе `Max*SizeKb` равны `int.MaxValue`,
то есть размер фактически не ограничен
(`src/SIGame/SIGame.ViewModel/Services/GameHost.cs:65-69`,
`src/SImulator/SImulator.ViewModel/Services/GameHost.cs:13-17`).

**Размер пакета.** SIGame Online берёт лимит из `HostInfo.MaxPackageSizeMb`,
по умолчанию 100 МБ (`src/Common/SI.GameServer.Contract/HostInfo.cs:41`), и
проверяет длину потока перед загрузкой
(`SIOnlineViewModel.cs:805-807`); нулевое значение трактуется как 100
(`SIOnlineViewModel.cs:532-535`). Локальный десктопный выбор файла
проверяет размер только если вызвавший передал лимит
(`src/SIGame/SIGame/Implementation/DesktopManager.cs:149-158`); для
локальной игры `MaxPackageSize` равен `null`
(`src/SIGame/SIGame.ViewModel/ViewModel/ConnectionDataViewModel.cs:116`).

**Число раундов/тем/вопросов.** В `SIPackages` есть `PackageLimits` с
умолчаниями 50 раундов, 30 тем, 30 вопросов, 30 шагов, 30 параметров,
30 content-item, 350 символов текста, 1500 символов значения
(`src/Common/SIPackages/Models/PackageLimits.cs:6-51`). Но
`SIDocument.Load` по умолчанию принимает `limits = null`
(`SIDocument.cs:205`), и в репозитории нет вызова, который передавал бы
`PackageLimits`; фактически ограничений на количество нет. Игра обходит
все раунды/темы/вопросы, пока они есть; пустые пропускаются стратегиями
(`SequentialStrategy.cs:68-84`, `SelectByPlayerStrategy.cs:36-50`).

**Обязательные поля.** Жёсткой валидации нет: имя пакета, раунда и темы
читается как `""`, если атрибута нет
(`src/Common/SIPackages/Package.cs:239`,
`Round.cs:41`, `Theme.cs:24`); цена вопроса по умолчанию 0
(`Question.cs:86-87`). Пакет без `content.xml` тоже загружается: `LoadData`
просто не находит поток (`SIDocument.cs:281-330`), и движок сразу уходит в
`EndGame` (`GameEngine.cs:429-445`).

**Правила цен.** `Question.InvalidPrice = -1` означает «вопроса нет»;
такие вопросы не попадают в стол и не играются
(`src/Common/SIPackages/Question.cs:18-21`,
`SelectByPlayerStrategy.cs:36-47`, `SequentialStrategy.cs:77-84`).
Цена 0 допустима и в обычном вопросе играется как нулевая; отрицательная цена,
кроме `-1`, тоже играется. Для ставок минимальная цена раунда считается только по
положительным ценам (`GameController.cs:323-348`), поэтому нулевые и
отрицательные цены могут дать неожиданный диапазон ставок.

**Спецвопросы и финал.** Неизвестный `type` без собственного `script`
даёт `UnsupportedQuestion`: движок вызывает `OnUnsupportedQuestion`,
SICore пропускает вопрос (`GameEngine.cs:293-305`,
`QuestionEngine.cs:69-71`, `GameController.cs:2796-2801`). Финал играет
только темы с непустым именем и хотя бы одним вопросом; если таких тем
нет, раунд пропускается (`RemoveOtherThemesStrategy.cs:29-40`). Играется
первый вопрос оставшейся темы, если не включён
`PlayAllQuestionsInFinalRound` (`RemoveOtherThemesStrategy.cs:103-120`).

**Пустые ответы и темы.** Пустой `Right` не отклоняется: движок передаёт
пустой набор, а при показе ответа подставляет `""`
(`QuestionEngine.cs:77-78`, `QuestionEngine.cs:380`). Автопроверка
`AnswerChecker` по пустому списку всегда вернёт `false`
(`src/SICore/SICore/Clients/Other/AI/AnswerChecker.cs:17-39`), то есть
вопрос можно закрыть только вручную. Тема без вопросов не выбирается, но
стол раунда её показывает (`SelectByPlayerStrategy.cs:131-140`).

**Логотип.** Логотип — необязательная ссылка `package.logo`
(`Package.cs:123-157`). Если это ссылка на файл пакета, игра ищет её через
`TryGetMedia`; при ошибке логотип просто не отправляется или заменяется
текстом ошибки (`GameController.cs:4279-4295`). Внешняя ссылка на логотип
запрещена при `quality.marker` (`GameController.cs:519-521`).

## 5. Что ломает игру, хотя SIPackages файл читает

1. **Неизвестный тип вопроса без скрипта.** `TypeName` читается, но
   `ScriptsLibrary.Scripts` не содержит имени: `_script == null`,
   `UnsupportedQuestion`, вопрос пропускается
   (`QuestionEngine.cs:60-71`, `GameEngine.cs:293-299`).
2. **Ссылка на отсутствующий медиафайл.** XML читается, но `TryGetMedia`
   даёт `null`; вместо контента игра показывает текст ошибки
   (`GameController.cs:549-556`, `GameController.cs:587-629`).
3. **Внешняя ссылка при `quality.marker`.** Пакет читается, но
   `ExternalLinksForbidden`: контент не показывается (`GameController.cs:519-521`).
4. **Недопустимое расширение при `quality.marker`.** Файл есть, но
   `InvalidFileExtension`: контент не показывается (`GameController.cs:537-544`).
5. **Цена `-1`.** Вопрос читается, но навсегда исключается из стола и не
   играется (`Question.cs:18-21`, `SelectByPlayerStrategy.cs:36-47`).
6. **Пустое имя темы в финале.** Тема читается, но стратегия её
   отбрасывает; без других тем финал пропускается
   (`RemoveOtherThemesStrategy.cs:29-40`).
7. **Неизвестный тип раунда.** `Round.Type` читается, но правила берутся
   по умолчанию, поэтому «финал» с опечаткой играется как обычный раунд
   (`GameRules.cs:29`).
8. **Пакет без `content.xml`.** Читается как пустой, игра сразу
   заканчивается без ошибки (`SIDocument.cs:281-330`, `GameEngine.cs:429-445`).
9. **Select-ответ с менее чем двумя вариантами.** Шаг `SetAnswerType`
   молча пропускается, вопрос играется без выбора
   (`QuestionEngine.cs:282-299`).

Отдельно: `version > 5.0` — это уже не «читает», а отказ чтения:
`UnsupportedPackageVersionException` (`Package.cs:243-247`).

## 6. Загрузка в SIGame Online

Клиентский путь (серверная часть не подтверждена, её нет в репозитории):

1. SIGame подключается к серверу и вызывает `InitAsync`, который получает
   `HostInfo` (`SIOnlineViewModel.cs:524-536`).
2. При создании игры выбранный пакет проверяется по хэшу; если его нет в
   SIContent, клиент читает поток и сравнивает длину с
   `MaxPackageSizeMb` (`SIOnlineViewModel.cs:780-807`).
3. Затем пакет загружается в SIContent через `UploadPackageAsync` как
   `PackageInfo` с `PackageType.Content` (`SIOnlineViewModel.cs:810-829`);
   сервер запускает игру и отдаёт `HostUri` (`SIOnlineViewModel.cs:750-770`).

Что проверить владельцу вручную: пакет проходит лимит 100 МБ (или лимит
конкретного сервера), все медиа открываются, нет `UnsupportedQuestion`,
финал доходит до вопроса, логотип виден. Ограничения SIContent (типы,
размеры, антивирус) в этом репозитории не видны — **не подтверждено**.

## 7. Открытые вопросы

- Зачем существует `PackageLimits`, если ни один клиентский вызов не
  передаёт его в `SIDocument.Load`? Возможно, лимиты применяет сервер.
- Серверные проверки SIGame Online и SIContent: размеры, типы, запрет
  внешних ссылок — в репозитории отсутствуют.
- Должен ли пакет без `content.xml` считаться ошибкой, а не пустым пакетом?
- Должны ли темы финала с пустым именем или без вопросов быть ошибкой
  валидатора, а не молчаливым пропуском?
- Нужно ли `oracle play` проверять очки/штрафы через SICore; если да, нужен
  сценарий с локальным `Node` и компьютерными игроками.
- Версия `SIPackages` в дереве (`7.13.12`) и на NuGet (`7.14.0`): какую
  считать эталоном для Siqraft.

## 8. Решения siqraft (норматив для T02b, C08, C14)

**`oracle play`.** Прогон `SIEngine` по наброску §3 с `PlaySpecials = true` дважды:
с `WellKnownGameRules.Simple` и с классическими правилами (если в `WellKnownGameRules`
есть отдельный набор — какой именно, решает T02b по коду). Отчёт JSON:
`{ ok, rules, rounds, questionsPlayed, unsupported[], finalPlayed, errors[] }`. Плюс для
каждого `ContentItem` со ссылкой — проверка `TryGetMedia` (как `oracle check`). Очки
и игроки (SICore) — не проверяем. Эталон — SIPackages/SIEngine на SHA
`5bf9de66…` (7.13.12), не NuGet 7.14.0.

**Правила игры в валидаторе (C14).** Коды стабильные, текст — i18n.

| Код | Уровень | Условие | Основание |
| --- | --- | --- | --- |
| `question.unsupportedType` | ошибка | `type` не из §4 content-xml.md (`""`, `stake`, `stakeAll`, `secret`, `secretPublicPrice`, `secretNoQuestion`, `noRisk`, `forYourself`, `forAll`) и нет `script` | §5 п. 1 |
| `media.missing` | ошибка | ссылка `isRef` на файл, которого нет в пакете (включая `logo`) | §5 п. 2 |
| `media.externalWithQuality` | ошибка | при `quality` — внешняя ссылка | §5 п. 3 |
| `media.badExtension` | ошибка при `quality`, иначе предупреждение | расширение не из `Quality.cs` | §5 п. 4 |
| `media.tooLarge` | ошибка при `quality`, иначе предупреждение | картинка > 1 МБ, звук > 5 МБ, видео/HTML > 10 МБ | §4 |
| `package.tooLargeOnline` | ошибка | итоговый `.siq` > 100 МБ (лимит SIGame Online по умолчанию) | §4 |
| `round.unknownType` | ошибка | `type` раунда не `standart`/`final` | §5 п. 7 |
| `final.themeUnplayable` | ошибка | тема финала с пустым именем или без вопросов | §5 п. 6 |
| `final.extraQuestions` | предупреждение | в теме финала больше одного вопроса (играется первый) | §2 |
| `package.noPlayableQuestions` | ошибка | ни одного вопроса с ценой ≠ −1 | §5 п. 8 |
| `question.emptySlot` | предупреждение | цена −1 (пустая клетка, не играется) | §5 п. 5 |
| `question.nonPositivePrice` | предупреждение | цена 0 или < −1 в обычном раунде | §4 |
| `question.noRightAnswer` | предупреждение | все верные ответы пустые | §4 |
| `answer.selectTooFewOptions` | ошибка | `answerType=select` и вариантов < 2 | §5 п. 9 |
| `theme.empty` | предупреждение | тема обычного раунда без вопросов | §4 |
| `theme.duplicatePrice` | предупреждение | одинаковые цены в теме | качество пакета |
| `limits.exceeded` | предупреждение | превышен `PackageLimits` (50/30/30/30/30/30, текст 350, значение 1500) | §4: сервер может применять |
| `xml.badValue` | предупреждение | битое `bool`/`int`/`TimeSpan` при чтении | content-xml.md §12 п. 10 |
| `question.scriptStepTyped` | предупреждение | в `script` вопроса есть шаг с типом не `showContent`: SIPackages 7.13 читает остаток документа с потерями | [oracle-info.md](../research/oracle-info.md) §1.2 |

INV-G2: пакет без ошибок этой таблицы проходит `oracle play` с `unsupported = []` и
`errors = []`.
