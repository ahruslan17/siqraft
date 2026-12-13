# R-COMMENTS — кто в игре видит комментарии вопроса

Спайк по [R-COMMENTS](../tickets/R-COMMENTS.md). Код продукта не менялся, сборки,
vitest, Electron, Playwright и приложения не запускались. Дата проверки: 2026-12-13.

Источники (клоны вне репозитория):

| Репозиторий | SHA | Что смотрим |
| --- | --- | --- |
| [VladimirKhil/SI](https://github.com/VladimirKhil/SI), `~/.cache/siqraft/SI-r2` | `5bf9de66301c08d9a8bb35726d741bf15f2b4cbc` | SIGame desktop, SICore (сервер игры), SIPackages |
| [VladimirKhil/SIOnline](https://github.com/VladimirKhil/SIOnline), `/tmp/si-credit-3jLw/sionline` | `65868528b38d4e52e6280cf43f8ab32a79bcf55b` | веб-клиент SIGame Online |
| наш репозиторий | рабочее дерево `agentbus/t_939fe7709ef3477e8135` | модель и писатель `comments`/`showmanComments` |

Ссылки: `SI:<путь>:<строка>`, `SIOnline:<путь>:<строка>`, `core:<путь>:<строка>`.

## Краткий вывод

- `comments` вопроса — **общее поле**: сервер отправляет его всем после окончания
  вопроса. Desktop рисует его как реплику ведущего на игровом столе, Online —
  полноэкранным текстом стола. В чат по умолчанию не дублируется.
- `showmanComments` вопроса — «только ведущему» лишь в Online и лишь на уровне UI:
  сервер рассылает сообщение **всем** клиентам, а веб-клиент показывает текст
  только при `role === Showman`. Desktop-клиент SIGame это сообщение вообще не
  обрабатывает: там его не видит никто.
- Флага формата или настройки комнаты/игры, скрывающей `comments`, нет. Есть только
  локальная настройка desktop «транслировать игру в чат» (по умолчанию выключена),
  которая добавляет реплики в чат.
- Что писать: все — `comments`; только ведущий — `showmanComments` (гарантия
  только для Online); никто — оба поля пустые. Поля `showmanComments` у темы,
  раунда и пакета в игре не отправляются никогда.

## 1. Поля вопроса

Оба поля лежат в `<info>` любого узла: `SI:src/Common/SIPackages/Info.cs:26-35`.
Это обычный текст без атрибутов видимости; writer пишет `<comments>` и
`<showmanComments>` только при непустом значении:
`SI:src/Common/SIPackages/Serializers/InfoSerializer.cs:118-125`,
`core:packages/core/src/xml/write.ts:299-305`. Читатель — тот же файл,
`InfoSerializer.cs:52-60`; наш читатель — `core:packages/core/src/xml/convert.ts:182-191`.
Операция `question.setInfo` принимает оба поля без ограничений:
`core:packages/core/src/ops/question/info.ts:15-20`.

| Поле | Когда уходит | SIGame desktop | SIGame Online | Кто видит |
| --- | --- | --- | --- | --- |
| `comments` | после окончания вопроса, `SI:src/SICore/SICore/Clients/Game/GameController.cs:2851-2874` | реплика ведущего на столе, `SI:src/SIGame/SIGame.ViewModel/ViewModel/Logic/ViewerHumanLogic.cs:335-359` | полноэкранный текст + заголовок, `SIOnline:src/logic/ClientController.ts:1190-1193` | все роли |
| `showmanComments` | в начале вопроса, `SI:src/SICore/SICore/Clients/Game/GameController.cs:5352-5361` | сообщение не обрабатывается (см. §3) | только ведущему в блоке подсказки, `SIOnline:src/components/game/GameChatView/GameChatView.tsx:175` | Online — ведущий; desktop — никто |

## 2. `comments` вопроса

Сервер отправляет `QUESTION_COMMENTS` в `QuestionSourcesAndComments()` — это стадия
`QuestionPostInfo`, уже после ответа/завершения вопроса:
`SI:src/SICore/SICore/Clients/Game/GameController.cs:1864-1866`, `264-276`, `4779-4797`.
Пауза на чтение зависит от `ReadingSpeed`: `GameController.cs:2872`, `2879-2883`.

- **Desktop.** `Messages.QuestionComments` → `Viewer.OnQuestionComments`
  (`SI:src/SICore/SICore/Clients/Viewer/Viewer.cs:326-328`, `857-864`), затем
  `OnReplic(ReplicCodes.Showman, …)`: текст ставится в реплику ведущего
  (`ViewerHumanLogic.cs:335-351`) и рисуется в `ShowmanView`
  (`SI:src/SIGame/SIGame/View/ShowmanView.xaml:172-184`), который есть на общем
  экране `Studia` у всех ролей (`Studia.xaml:340`, `MainView.xaml:496-497`).
  Реплика обрезается до `MaximumReplicTextLength` (по умолчанию 400):
  `ViewerHumanLogic.cs:361`, `SI:src/SIGame/SIGame.ViewModel/Settings/ThemeSettings.cs:13,41-51`.
- **Чат desktop.** Комментарий попадает в чат только при включённой локальной
  настройке `TranslateGameToChat` (по умолчанию `false`):
  `ViewerHumanLogic.cs:338,348-351`, `SI:src/SIGame/SIGame.ViewModel/Settings/AppSettings.cs:110-121`.
  Это не флаг формата и не настройка комнаты.
- **Online.** `onQuestionComments` ставит заголовок «Комментарии к вопросу» и
  переводит стол в `TableMode.Text` (`SIOnline:src/logic/ClientController.ts:1190-1193`,
  `src/state/tableSlice.ts:163-167`), рендер — `TableText`
  (`SIOnline:src/components/gameTable/TableText/TableText.tsx:19-25`).
  В чат комментарий Online не пишется.

## 3. `showmanComments` вопроса

Сервер шлёт `SHOWMAN_COMMENTS` в `OnQuestionStart()` — в начале вопроса, до ответа:
`SI:src/SICore/SICore/Clients/Game/GameController.cs:5352-5361`; вызов —
`SI:src/SICore/SICore/Clients/Game/QuestionPlayHandler.cs:286`.

Важно: это не приватная доставка. `SendVisualMessageWithArgs` вызывает
`SendMessage` с получателем по умолчанию `NetworkConstants.Everybody`
(`SI:src/SICore/SICore/Clients/Game/GameActions.cs:42,73-79`). Для сравнения,
правильные ответы ведущему уходят адресно: `SendMessage(…, _state.ShowMan.Name)`
(`GameController.cs:3501-3504`).

- **Online.** `messageProcessor` разбирает `SHOWMAN_COMMENTS`
  (`SIOnline:src/logic/messageProcessor.ts:1173-1177`) и кладёт текст в
  `room2.hiddenComments` (`src/logic/ClientController.ts:805-807`,
  `src/state/room2Slice.ts:1058-1060`). Рендерится он только внутри
  `ValidationArea` (`src/components/game/ValidationArea/ValidationArea.tsx:42,53`),
  а она показывается только ведущему: `GameChatView.tsx:175` и
  `TableContextView.tsx:93-95`. Игроки и зрители текст получают по сети, но в UI
  не видят.
- **Desktop.** В `Viewer` нет ветки `Messages.ShowmanComments` (ср. соседнюю
  `QuestionComments`: `Viewer.cs:326-328`); константа объявлена в
  `SI:src/SICore/SICore/Messages.cs:626`, используется только в
  `GameController.cs:5360` и в SIQuester. Итог: SIGame desktop сообщение молча
  игнорирует — **никто не видит**.
- Комментарий ведущего не пишется ни в чат, ни в файловый лог ни в одном клиенте.

## 4. Тема, раунд, пакет — по одной строке

| Поле | Что происходит в игре | Кто видит |
| --- | --- | --- |
| `theme/comments` | уходит в `THEME` и устаревшем `THEME_COMMENTS` (`SI:src/SICore/SICore/Clients/Game/GameActions.cs:238-249`, `GameController.cs:2771-2776`). Desktop: подклеивается к тексту вопроса только при `AttachContentToTable` (`ViewerHumanLogic.cs:1231-1234`, `1014-1019`), иначе не видно; список тем биндит только `Name` (`SI:src/Common/SIUI/RoundThemesView.xaml:45-49`). Online: подсказка под названием темы (`SIOnline:src/logic/ClientController.ts:1761-1777`), плюс prepend/replic по `attachContentToTable` (`1542-1548`). | все (Online); desktop — частично |
| `theme/showmanComments` | не отправляется: в `GameController` нет чтения `Theme.Info.ShowmanComments` | никто |
| `round/comments` | уходит всем в `ROUND_COMMENTS` (`SI:src/SICore/SICore/Clients/Game/GameController.cs:4388-4396`). Desktop: строка протокола чата (`SI:src/SICore/SICore/Clients/Viewer/Viewer.cs:552-554`, `ViewerHumanLogic.cs:2182-2186`). Online: полноэкранный текст стола (`SIOnline:src/logic/ClientController.ts:1242-1245`). | все |
| `round/showmanComments` | не отправляется | никто |
| `roundThemesComments` (комментарии всех тем раунда) | уходят всем (`GameActions.cs:324-334`); desktop игнорирует (`Viewer.cs:994-997`), Online кладёт в `roundInfo[].comment` (`ClientController.ts:1298-1300`) | рендера в игровом столе не найдено |
| `package/comments` | разобран в [pack-credit.md](pack-credit.md) §1: чат desktop / экран Online | все |
| `package/showmanComments` | не отправляется (`pack-credit.md` §1) | никто |

## 5. Флаги и настройки

- **Скрыть `comments` вопроса нельзя** ни атрибутом формата, ни правилом игры, ни
  настройкой комнаты: таких ключей в `SI` и `SIOnline` нет (поиск по `hide*comment`,
  `comment*hide` пуст), `InfoSerializer` пишет оба поля простым текстом.
- `AppSettings.TranslateGameToChat` (desktop, по умолчанию выключена) — единственное,
  что связано с чатом: дублирование реплик/комментариев в чат
  (`SI:src/SIGame/SIGame.ViewModel/Settings/AppSettings.cs:110-121`); в Online аналога нет.
- `AttachContentToTable` (desktop, по умолчанию включена) и
  `attachContentToTable` (Online, по умолчанию `true`,
  `SIOnline:src/state/settingsSlice.ts:55`) влияют только на комментарии **темы**:
  подклеить к тексту вопроса или показать репликой.
- Правило `PrependThemeCommentsToQuestion` существует в контракте
  (`SI:src/SICore/SI.Contracts/RulesSettings.cs:30,175`), но SICore его не читает;
  Online подставляет туда свою настройку с пометкой TODO
  (`SIOnline:src/state/online/onlineActionCreators.ts:678`).
- `showmanComments` — не флаг скрытия `comments`, а отдельное поле. Заполненные
  оба поля не конфликтуют: `comments` увидят все, `showmanComments` — ведущий
  (в Online).

## 6. Что писать в какое поле

| Цель | Поле | Оговорка |
| --- | --- | --- |
| (а) видят все после ответа | `comments` | в desktop текст обрежется до 400 символов; в чат попадёт только при `TranslateGameToChat` |
| (б) видит только ведущий | `showmanComments` | гарантированно только в SIGame Online; SIGame desktop поле игнорирует (не видит никто). Приватности на уровне сети нет: текст уходит всем клиентам |
| (в) не видит никто | оба поля пустые | `showmanComments` темы/раунда/пакета можно заполнять — они всё равно не отправляются, но лучше не писать |

Для X31: подпись «игроки не видят» верна только для Online. В редакторе её стоит
ослабить: «видят только ведущие в SIGame Online; в desktop-версии не показывается».

## 7. Что осталось неясным

- Поведение проверено по исходникам, без запуска клиентов; SHA SIGame desktop —
  `5bf9de6…`, более новые сборки не проверялись.
- В Online `SHOWMAN_COMMENTS` не фильтруется на сервере: любой клиент получает
  текст в сокете, скрытие — только проверка роли в React. Это не «приватность».
- Комментарии тем в desktop: `ThemeInfoViewModel.Comments` заполняется, но рендера
  в XAML не найдено; визуально не проверялось, на вывод по вопросам не влияет.
