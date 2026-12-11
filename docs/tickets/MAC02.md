# MAC02 — упаковка macOS + job в ci.yml

План: `docs/tickets/MAC.md`. Зависит от MAC01 (в main). Владелец: «сделайте с дипсиком и добавьте во все
пайплайны» — push служебной ветки в origin и ручной запуск ci.yml на ней разрешены.

## Что сделать
1. **electron-builder.yml, раздел `mac`**: `target` dmg + zip; `category: public.app-category.productivity`;
   иконка `.icns` (сгенерировать в `scripts/icons.mjs` из существующего мастера; на Linux-хосте — тем
   способом, что работает без macOS-утилит, либо отдать electron-builder'у PNG 1024 — проверить);
   `fileAssociations` для `.siq` уже общие — убедиться, что попадают в Info.plist (`CFBundleDocumentTypes`);
   `artifactName` по схеме из MAC.md; `extraResources` с CLI-обёрткой и OpenCode `darwin-${arch}`.
2. **Подпись**: без Developer ID, без нотаризации; `.app` должен быть **ad-hoc подписан** целиком
   (`identity: '-'` если поддерживается версией electron-builder, иначе afterSign-хук с
   `codesign --force --deep --sign -`), включая встроенный `opencode`. Hardened runtime / entitlements —
   только если без них ad-hoc сборка не стартует. `CSC_IDENTITY_AUTO_DISCOVERY=false` в CI.
3. **Скрипты**: `dist:mac` в `apps/desktop/package.json` и корневом `package.json` (аналог `dist:win`),
   `scripts/dist.mjs --mac [--arm64|--x64] [--dir]`.
4. **Smoke**: `scripts/mac-smoke.sh <path/to/Siqraft.app> <file.siq>` — запуск
   `Contents/MacOS/Siqraft --smoke <siq>` со своим user-data-dir/HOME, ожидание вердикта (stdout или
   `SIQRAFT_SMOKE_OUT`, как удобнее), таймаут, код возврата; плюс `codesign --verify --deep --strict`
   на `.app`.
5. **ci.yml**: в матрицу `check` добавить `macos-latest` (arm64). На macOS шаги — npm-скрипты, как у
   Windows (`npm run check`, `npm run fmt:check`), затем `npm run dist:mac --workspace @siqraft/desktop -- --dir`
   и `scripts/mac-smoke.sh`. Условия `runner.os` переписать так, чтобы Linux-шаги остались Linux-only,
   Windows-шаги — Windows-only. Отдельный лёгкий job `mac-intel` на доступном Intel-образе
   (проверь через `gh api` / документацию раннеров: `macos-15-intel`, `macos-13` …) — упаковка `--dir` +
   smoke x64 (без `check`, чтобы не удваивать время).
6. **Проверка на раннерах**: запушить ветку треда в origin, `gh workflow run ci.yml --ref <ветка>`,
   дождаться: все job'ы зелёные (ubuntu, windows, macos arm64, mac-intel, oracle). Дополнительно один раз на
   ветке собрать полноценные dmg+zip (не `--dir`) для обеих архитектур — можно временным шагом с
   upload-artifact, который перед сдачей убрать, — скачать в основной checkout `Artifacts/MAC02/`, в отчёте:
   размеры, `codesign -dv` вывод из лога, список файлов внутри `.app/Contents/Resources`.
   После проверки удалить ветку из origin.

## Заметки из MAC01 (в main)
- `packagedCli` darwin ждёт обёртку в `Siqraft.app/Contents/Resources/bin/siqraft` (`/bin/sh`), которая
  ищет `../MacOS/Siqraft` и `app.asar/…` относительно себя. Создать `apps/desktop/build/mac/siqraft`
  (по образцу `build/linux/siqraft`, `ELECTRON_RUN_AS_NODE`), подключить в `mac.extraResources` вместе с
  `build/opencode/darwin-${arch}/opencode` → `opencode/opencode`; smoke должен проверить, что
  `Contents/Resources/bin/siqraft --version` работает из собранного `.app`.
- `fetch-opencode.mjs --arch <x64|arm64>` уже есть — для x64-сборки на arm-раннере или наоборот.
- Встроенный `opencode` — чужой Mach-O; после ad-hoc подписи `.app` проверить, что он запускается
  (`opencode --version` из Resources).

## Приёмка
- ci.yml на ветке зелёный на всех ОС (id run'а в отчёте); smoke-логи macOS arm64 и x64 в `Artifacts/MAC02/`.
- `make fmt-check`, `VITEST_MAX_WORKERS=4 make check`, `npm run dist:linux` локально — как раньше.
- release.yml и itch.yml НЕ трогать (MAC03).

## Ограничения
- Scope: `apps/desktop/electron-builder.yml`, `apps/desktop/scripts/**`, `apps/desktop/package.json`,
  корневой `package.json`, `scripts/mac-smoke.sh`, `.github/workflows/ci.yml`, `apps/desktop/build/mac/**`.
- Хост: `VITEST_MAX_WORKERS=4`; не трогать процессы и данные владельца.
