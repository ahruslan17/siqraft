# R4 — prior art и источники тестовых пакетов

Проверено 2026-12-08. Опорный коммит SI: [`5bf9de6`](https://github.com/VladimirKhil/SI/commit/5bf9de6).
Звёзды и даты — на день проверки. Ссылки ведут на зафиксированные коммиты, чтобы
утверждения не разъезжались с кодом.

## 1. Проекты и библиотеки

| Проект | Стэк, лицензия | Активность | Формат, медиа, хеши | Тесты | Вывод |
| --- | --- | --- | --- | --- | --- |
| [SIQuester / SI](https://github.com/VladimirKhil/SI) — официальный редактор | C#, [MIT](https://github.com/VladimirKhil/SI/blob/5bf9de6/LICENSE) | 216★, push 2026-12-06 | v4/v5 чтение, v5 запись, медиа, SHA-256 в `<files>`; [Windows 10+](https://vladimirkhil.com/si/siquester) | да, [тесты](https://github.com/VladimirKhil/SI/tree/5bf9de6/test/Common/SIPackages.Tests) | брать как эталон |
| [SIPackages](https://github.com/VladimirKhil/SI/tree/5bf9de6/src/Common/SIPackages) — эталонная библиотека | C#, MIT | в составе SI | v4/v5 чтение и запись, медиа, SHA-256; норматив поведения | да, [тесты](https://github.com/VladimirKhil/SI/tree/5bf9de6/test/Common/SIPackages.Tests) | брать как oracle |
| [SIQuesterPlus](https://github.com/muirch/SIQuesterPlus) | TypeScript, [MIT](https://github.com/muirch/SIQuesterPlus/blob/55891ee/LICENSE) | 1★, 2026-06-12, создан 2026-06-10 | v4/v5 чтение, v5 запись, медиа, SHA-256; [core](https://github.com/muirch/SIQuesterPlus/tree/55891ee/packages/core), [cli](https://github.com/muirch/SIQuesterPlus/tree/55891ee/packages/cli) | [vitest-тесты](https://github.com/muirch/SIQuesterPlus/tree/55891ee/packages/core/test), golden byte-identity и v4→v5 | смотреть как образец |
| [SIPacker](https://github.com/VityaSchel/SIPacker) ([зеркало](https://git.hloth.dev/hloth/SIPacker)) | JavaScript/React, [MIT](https://github.com/VityaSchel/SIPacker/blob/9378966/LICENSE) | 33★, 2025-09-18, [проект закрыт](https://github.com/VityaSchel/SIPacker/blob/9378966/README.md#sipacker) | только v4: [`latestVersion: 4`](https://github.com/VityaSchel/SIPacker/blob/9378966/src/consts.js#L23-L26); медиа; [MD5](https://github.com/VityaSchel/SIPacker/blob/9378966/src/localStorage/fileStorage/hashFile.js) только для IndexedDB, `<files>` нет | тестов нет; известны [баги генерации](https://git.hloth.dev/hloth/sipacker/issues/42) | не брать |
| [SIGameMaker](https://github.com/KarkaPlay/SIGameMaker) | JavaScript, [MIT](https://github.com/KarkaPlay/SIGameMaker/blob/17c5d60/LICENSE), в [`package.json`](https://github.com/KarkaPlay/SIGameMaker/blob/17c5d60/package.json) указан ISC | 1★, 2026-10-31 | импорт v4/v5 частично, экспорт v5, медиа; `<files>` не пишет; [лимиты](https://github.com/KarkaPlay/SIGameMaker/blob/17c5d60/si-studio/README.md#сохранение-и-ограничения) 100 МБ/файл, 250 МБ/архив | `node:test` + XSD-проверки, [тесты](https://github.com/KarkaPlay/SIGameMaker/tree/17c5d60/si-studio/tests) | смотреть как образец |
| [SIOnline](https://github.com/VladimirKhil/SIOnline) — SIGame Online + встроенный редактор | TypeScript, [GPL-3.0](https://github.com/VladimirKhil/SIOnline/blob/6586852/LICENSE) (в `package.json` указан MIT — считать по LICENSE) | 84★, 2026-12-07 | v4/v5 чтение, v5 запись, медиа, SHA-256; [парсер](https://github.com/VladimirKhil/SIOnline/blob/6586852/src/model/siquester/packageLoader.ts), [экспорт](https://github.com/VladimirKhil/SIOnline/blob/6586852/src/model/siquester/packageExporter.ts) | [Jest + Playwright](https://github.com/VladimirKhil/SIOnline/blob/6586852/package.json#L7-L24) | смотреть как образец |
| [siquester-linux](https://github.com/CapptainnCWC/siquester-linux) | C#/Avalonia, [MIT](https://github.com/CapptainnCWC/siquester-linux/blob/HEAD/LICENSE) | 0★, 2026-11-12 | [open/save](https://github.com/CapptainnCWC/siquester-linux/blob/HEAD/README.md) через оригинальный SIPackages; медиа-панели и preview нет | тестов не заявлено | смотреть как образец |
| [siquester-go](https://github.com/spyer/siquester-go) | Go + JS, лицензии нет | 0★, 2026-02-01 | заявлены create/edit/save, импорт/экспорт XML/YAML | не заявлено | не брать |
| [kkqr77/siqeditor](https://github.com/kkqr77/siqeditor) | TypeScript, [MIT](https://github.com/kkqr77/siqeditor/blob/HEAD/LICENSE) | 0★, 2026-09-15 | v4→v5 импорт, v5 экспорт, копирование вопросов с медиа | нет | смотреть как образец |
| [si_convert](https://github.com/Zverik/si_convert) | Python, [ISC](https://github.com/Zverik/si_convert/blob/HEAD/LICENSE.md) | 5★, 2024-03-02 | [YAML→SIQ, только v4](https://github.com/Zverik/si_convert/blob/HEAD/README.md) | нет | не брать |

Другие найденные проекты, которые не проходят по лицензии или зрелости:

| Проект | Причина |
| --- | --- |
| [SoulEmper0r/SiGamePackEditor](https://github.com/SoulEmper0r/SiGamePackEditor) | нет лицензии; v5-only |
| [HjnataUchjha/SIQ-small-editor](https://github.com/HjnataUchjha/SIQ-small-editor) | нет лицензии; только перемешивание |
| [Spring3/siq2json](https://github.com/Spring3/siq2json) | нет лицензии; JSON-эксперимент, не SIQ |
| [Gosunov/pysipack](https://github.com/Gosunov/pysipack) | нет лицензии; генератор пакетов |
| [lonsdale228/sigame_package_generator](https://github.com/lonsdale228/sigame_package_generator) | нет лицензии; генератор аниме-паков |
| [octopiu/siquester-online](https://github.com/octopiu/siquester-online) | нет лицензии; заброшен с 2022 |
| [ikrevedko0-hash/Ye-Studio](https://github.com/ikrevedko0-hash/Ye-Studio) | GPL-3.0, Windows-only; нет подтверждения, что это библиотека |

## 2. Брать / смотреть как образец / не брать

**Брать как зависимость:** ничего. Готовой, опубликованной и поддерживаемой
TS/JS-библиотеки `.siq` с нормальной лицензией не найдено. `@siquesterplus/core`
не опубликован в npm (проверено в registry), официальный SIPackages — C#.

**Брать как эталон:** `SI`/`SIPackages` — только через `tools/oracle` (R5/T02b),
не как runtime-зависимость Siqraft.

**Смотреть как образец:**

- **SIQuesterPlus** — самый близкий по устройству TS-проект: `packages/core`,
  `packages/cli`, [docs/siq-format.md](https://github.com/muirch/SIQuesterPlus/blob/55891ee/docs/siq-format.md),
  golden-фикстуры и byte-identity тест. Полезны структура тестов и разбор
  v4→v5; код можно сверять, но не тащить целиком.
- **SIOnline** — официальный веб-клиент и встроенный SIQuester. Полезны
  [packageLoader](https://github.com/VladimirKhil/SIOnline/blob/6586852/src/model/siquester/packageLoader.ts),
  [packageExporter](https://github.com/VladimirKhil/SIOnline/blob/6586852/src/model/siquester/packageExporter.ts)
  и работа с SHA-256. Код под GPL-3.0: копировать в MIT-проект нельзя.
- **SIGameMaker** — удачные решения по импорту, отчёту об ошибках и preflight
  размера; монолит без библиотечной границы, поэтому только UX-образец.
- **siquester-linux** — пример Linux-упаковки и Avalonia-порта, не TS.
- **kkqr77/siqeditor** — компактный пример v4→v5 и копирования медиа; молодой,
  без тестов, только сверка идей.

**Не брать:** SIPacker (v4-only и известные баги), siquester-go (нет лицензии),
si_convert (v4-only), все проекты из таблицы выше без лицензии, Ye-Studio (GPL).

Риски по кандидатам:

- **SIQuesterPlus:** MIT, но нет релизов/npm, Node ≥ 24, TS 6, 1★, история —
  два дня коммитов. Спека привязана к старому SHA `87fb6563`, а не к текущему
  `5bf9de6`. Проверять спорные места по SIPackages, а не по этому документу.
- **SIGameMaker:** лицензия в `LICENSE` (MIT) и `package.json` (ISC) расходится;
  пакет не является библиотекой; импорт поддерживает не все типы (`cat`/`bagcat`
  v4, `secretNoQuestion`, `sponsored`, HTML, внешние медиа).
- **SIOnline:** GPL-3.0 — делиться кодом Siqraft под MIT после копирования нельзя.
  Плюс это приложение, а не маленькая библиотека.
- **siquester-linux:** C#/Avalonia, переиспользовать в TS-ядре нечего.
- **kkqr77/siqeditor:** MIT, но 0★, один день разработки, тестов нет.

## 3. Тестовые пакеты

В `VladimirKhil/SI` отдельных `content.xml` нет. Есть три `.siq`-фикстуры и четыре
голых XML-документа (это `content.xml` без ZIP-обёртки):

| Путь | Версия | Размер | Что внутри | Лицензия |
| --- | --- | ---: | --- | --- |
| [`SIGameTestNew.siq`](https://github.com/VladimirKhil/SI/blob/5bf9de6/test/Common/SIPackages.Tests/SIGameTestNew.siq) | 5 | 2.9 МБ | основной демо-пакет: все типы вопросов, медиа | MIT |
| [`SIGameTest.siq`](https://github.com/VladimirKhil/SI/blob/5bf9de6/test/Common/SIPackages.Tests/SIGameTest.siq) | 4 | 1.8 МБ | тот же пакет в v4: atom, `Texts/`, апгрейд | MIT |
| [`test.siq`](https://github.com/VladimirKhil/SI/blob/5bf9de6/test/Common/SIPackages.Tests/test.siq) | 5 | 1.7 КБ | экранирование имён записей, кириллица, скобки; медиа нулевого размера | MIT |
| [`AdvancedTypesTest.xml`](https://github.com/VladimirKhil/SI/blob/5bf9de6/test/Common/SIPackages.Tests/AdvancedTypesTest.xml) | 5 | 3.3 КБ | типы вопросов и параметры, `numberSet` | MIT |
| [`ContentPlacementTest.xml`](https://github.com/VladimirKhil/SI/blob/5bf9de6/test/Common/SIPackages.Tests/ContentPlacementTest.xml) | 5 | 2.2 КБ | `placement`, `duration`, `waitForFinish` | MIT |
| [`GlobalDataTest.xml`](https://github.com/VladimirKhil/SI/blob/5bf9de6/test/Common/SIPackages.Tests/GlobalDataTest.xml) | 5 | 1.3 КБ | `<global>`: авторы и источники | MIT |
| [`ScriptTest.xml`](https://github.com/VladimirKhil/SI/blob/5bf9de6/test/Common/SIPackages.Tests/ScriptTest.xml) | 5 | 1.7 КБ | собственный сценарий вопроса | MIT |
| [`SIGame.Tests/*.siq`](https://github.com/VladimirKhil/SI/tree/5bf9de6/test/SIGame/SIGame.Tests) | 4/5 | 1.8–3.0 МБ | четыре варианта: базовый, v5, `SIGameTest2`, английский | MIT |
| [`1.siq`](https://github.com/VladimirKhil/SI/blob/5bf9de6/test/SImulator/SImulator.ViewModel.Tests/Resources/1.siq) | 3 | 15 КБ | старый пакет для SImulator | MIT |
| [`src/SIGame/SIGame/Data/`](https://github.com/VladimirKhil/SI/tree/5bf9de6/src/SIGame/SIGame/Data) | 5 | 9–16 КБ × 54 | встроенные примеры приложения (имена `Package4_*` не значат версию 4) | MIT |
| [`SIStorage/TestPackage.siq`](https://github.com/VladimirKhil/SIStorage/blob/f9cc70f/test/SIStorage.Service.IntegrationTests/TestPackage.siq) | 4 | 37 КБ | пакет интеграционного теста SIStorage | MIT |

Пакеты из `test/Common/SIPackages.Tests` — лучший набор для `fixtures/`:
маленькие, покрывают v4/v5, медиа, экранирование и специальные элементы.
`SIGameTestNew.siq` и `SIGameTest.siq` уже используются как golden-оракулы в
SIQuesterPlus, то есть проверены сторонним TS-читателем.

Публичные библиотеки пакетов — [SIStorage](https://github.com/VladimirKhil/SIStorage),
[VK-тема пользовательских паков](https://vk.com/topic-135725718_53119401),
[Steam Workshop](https://steamcommunity.com/app/3553500/workshop/) — не дают
явной лицензии на каждый пакет. По условию тикета их не включаем, только отмечаем.

**Лицензионный риск.** MIT репозитория SI покрывает код и тестовые данные в том
виде, в каком они лежат в репозитории, но не доказывает права на сторонние
картинки, музыку и видео внутри демо-пакетов. Для локального oracle-набора это
приемлемо; для публикации фикстур в GitHub Releases нужно либо оставить только
пакеты Владимира Хиля с атрибуцией, либо заменить медиа на свои. Решение — за
владельцем проекта.

## 4. Как проверить пакет в игре без Windows

Официальная десктопная [SIGame — Windows 10+](https://vladimirkhil.com/si/game). Без
Windows есть веб-клиент **SIGame Online**: <https://sigame.vladimirkhil.com/>
(клиенты перечислены на <https://vladimirkhil.com/si/game>).

Ручная проверка:

1. Открыть <https://sigame.vladimirkhil.com/> в браузере Linux.
2. Создать игру, в источнике пакета выбрать «Файл…» и загрузить `.siq`
   ([`PackageSources.tsx`](https://github.com/VladimirKhil/SIOnline/blob/6586852/src/components/panels/PackageSources/PackageSources.tsx#L33-L36),
   [`PackageFileSelector.tsx`](https://github.com/VladimirKhil/SIOnline/blob/6586852/src/components/panels/PackageFileSelector/PackageFileSelector.tsx#L18-L24)).
3. Запустить игру и пройти все раунды, темы и вопросы, включая спецтипы и медиа.
4. Если загрузка отклонена — проверить ошибку `FileTooLarge`/`BadPackageFile`
   ([`onlineActionCreators.ts`](https://github.com/VladimirKhil/SIOnline/blob/6586852/src/state/online/onlineActionCreators.ts#L75-L108)).

Ограничения загрузки в `SIContentService` по умолчанию: **100 МБ** на пакет и
**150 МБ** на пакет с `quality.marker`; распакованное содержимое — до 2× размера
пакета ([`SIContentServiceOptions.cs`](https://github.com/VladimirKhil/SIContentService/blob/f3f0d88/src/SIContentService/Configuration/SIContentServiceOptions.cs#L16-L26),
[`PackageService.cs`](https://github.com/VladimirKhil/SIContentService/blob/f3f0d88/src/SIContentService/Services/PackageService.cs#L21-L55)).
Это дефолты, а не гарантия продакшена: оператор может их изменить.

Границы способа:

- Веб-клиент проверяет **игру**, но не заменяет десктопную SIGame: версии движка
  и набор поддерживаемых типов могут расходиться. Для релиза по `spec.md` всё
  равно нужна ручная проверка в десктопной SIGame на Windows.
- Встроенный редактор SIOnline (главное меню → Question editor) открывает `.siq`
  и позволяет проверить чтение/запись, но не отыгрыш
  ([`siquester.md`](https://github.com/VladimirKhil/SIOnline/blob/6586852/docs/views/siquester.md)).
- Tauri-обёртка SIOnline в репозитории собирается под все платформы
  (`targets: "all"`), но готовых Linux-сборок и инструкции я не подтвердил;
  надёжный путь без Windows — браузер.

## 5. Открытые вопросы

- Можно ли включать медиа из `SIGameTest*.siq` в публичные `fixtures/` и релизы:
  MIT репозитория не является отдельной лицензией на картинки/музыку/видео.
- Какие лимиты upload реально стоят на продакшене SIGame Online: в коде дефолты
  100/150 МБ, но конфигурация деплоя не публична.
- Брать ли код SIQuesterPlus как основу (MIT позволяет), или только сверять
  решения: проект без релизов и с привязкой к устаревшему SHA.
- Есть ли официальные Linux-сборки Tauri-клиента SIGame Online; в репозитории
  есть только исходники и PowerShell-скрипты сборки.

## 6. Решения siqraft

- Зависимостей не берём; SIPackages — только oracle. SIQuesterPlus и SIGameMaker (MIT) —
  сверка идей и тестов; код SIOnline (GPL-3.0) не копируем и не пересказываем близко к тексту.
- Фикстуры (T03): в репозиторий коммитим только маленькие файлы из
  `test/Common/SIPackages.Tests` (`test.siq` и четыре XML) с атрибуцией в
  `fixtures/NOTICE.md`, плюс синтетические пакеты, которые генерирует oracle/`core`
  с нашими собственными медиа (сгенерированные картинки/тишина/цветные видео).
  Крупные демо-пакеты (`SIGameTest*.siq`, `SIGame.Tests/*.siq`, `Data/*.siq`) не коммитим:
  `make fixtures-external` берёт их из клона SI на пин-SHA в `~/.cache/siqraft/`,
  oracle-тесты прогоняют их, если они есть (в CI — всегда, клон кешируется).
- Ручная проверка без Windows — SIGame Online в браузере (§4); десктопная SIGame —
  в чек-листе релиза как отдельный пункт владельца.
- Валидатор: дополнительно предупреждение `package.unpackedTooLarge`, если распакованный
  размер больше 2× размера `.siq` (лимит SIContentService).
