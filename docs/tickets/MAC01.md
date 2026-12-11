# MAC01 — код под macOS (darwin): OpenCode, жизненный цикл, открытие файлов

План: `docs/tickets/MAC.md`. Владелец: «сделайте с дипсиком и добавьте во все пайплайны».
Мака нет — всё через инъекцию `platform` в тестах; реальный запуск будет в MAC02 на раннере.

## Что сделать
1. **OpenCode 2.4.6 для darwin.** В `apps/desktop/opencode.lock.json` добавить `darwin-arm64` и `darwin-x64`
   (официальные ассеты релиза v2.4.6 — найди точные имена через `gh release view v2.4.6 -R anomalyco/opencode`;
   скачай, посчитай `archiveSha256` и `binarySha256` бинарника внутри). Те же два sha — в
   `packages/server/src/agents/opencode-lock.ts` (`opencode-lock.test.ts` должен остаться зелёным).
2. **fetch-opencode.mjs**: распаковка формата darwin-архива (zip или tar.gz — как есть у релиза), chmod +x.
   Добавить опцию `--arch <x64|arm64>` (по умолчанию `process.arch`), чтобы MAC02 мог при нужде стейджить
   чужую архитектуру; текущее поведение linux/win не меняется.
3. **Открытие `.siq` на macOS.** Finder/Dock отдают файл событием `app.on('open-file')`, не argv; событие
   может прийти ДО `ready` и до создания окна → складывать в существующий `pendingOpenPaths`, после —
   `openFileInWindow`. `event.preventDefault()`. Логику вынести в чистую функцию с тестом.
4. **Жизненный цикл окна (macOS-конвенция).** `window-all-closed` на darwin не выходит из приложения
   (сервер не закрывать); `activate` без окон — создать окно заново. Cmd+Q — обычный выход с текущим
   flush/закрытием сервера. На linux/win поведение не меняется.
5. **Меню.** `buildMenuTemplate` на darwin: первым пунктом меню приложения (`role: 'appMenu'` либо
   about/hide/hideOthers/unhide/quit), «Правка» с ролями undo/redo/cut/copy/paste/selectAll (без них
   Cmd+C/V не работают в полях ввода на macOS). Остальные пункты — как сейчас. i18n — существующим путём.
   Тест в `menu.test.ts` для darwin и что linux/win не изменились.
6. **CLI-обёртка.** `packagedCli` для darwin: путь `Contents/Resources/bin/siqraft` (через `resourcesPath`),
   `/bin/sh`; проверить, что сама обёртка (как её генерирует `scripts/pack.mjs`/electron-builder
   extraResources) корректно находит бинарник Electron внутри `.app` (`Contents/MacOS/Siqraft`) — если
   генерация обёртки живёт в упаковке, заложить darwin-ветку и тест; подключение в electron-builder — MAC02.
7. Wayland/X11-рестарт и GPU-логика на darwin не срабатывают (проверить тестом `shouldRestartOnX11Platform`).

## Приёмка
- `make fmt-check`, `VITEST_MAX_WORKERS=4 make check` зелёные; `npm run dist:linux` локально собирается как раньше.
- Новые тесты: open-file до/после ready, window-all-closed/activate на darwin vs linux, меню darwin,
  packagedCli darwin, lock-пины darwin (sha совпадают в двух местах).
- Скачанные архивы OpenCode — не коммитить.

## Ограничения
- Scope: `apps/desktop/src/**`, `apps/desktop/opencode.lock.json`, `apps/desktop/scripts/fetch-opencode.mjs`,
  `packages/server/src/agents/**` (+ тесты рядом). electron-builder.yml и workflows — НЕ трогать (MAC02/03).
- Хост: `VITEST_MAX_WORKERS=4`; не трогать запущенные у владельца siqraft/opencode/electron и его данные.
