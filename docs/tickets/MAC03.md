# MAC03 — macOS в release.yml, itch.yml и README

План: `docs/tickets/MAC.md`. Зависит от MAC02 (в main). Владелец: «сделайте с дипсиком и добавьте во все
пайплайны».

## Что сделать
1. **release.yml**: job `macos` (arm64, тот же образ, что в ci.yml) и `macos-intel` (x64): проверка тега,
   `npm ci`, кэш + fetch OpenCode, `npm run check` (только arm64), `npm run dist:mac` под свою архитектуру,
   `scripts/mac-smoke.sh` на `dist/mac*/Siqraft.app`, upload-artifact `dist-mac-arm64` / `dist-mac-x64`
   (dmg + zip). `release` job: `needs` + новые файлы в `SHA256SUMS`, в `files` draft-релиза, комментарий
   в шапке файла обновить.
2. **itch** (release.yml и itch.yml): каналы `mac` ← `Siqraft-*-arm64-mac.zip`, `mac-intel` ←
   `Siqraft-*-x64-mac.zip`. itch.yml: при скачивании ассетов релиза mac-файлы **опциональны** (старые
   релизы ≤0.2.5 без них должны перезаливаться как раньше): если mac-ассетов нет — пропуск mac-каналов с
   `::notice::`, SHA256SUMS проверяется по фактически скачанным файлам.
3. **README (ru и en, если оба есть) + install-доки**: macOS в списке платформ; какой файл брать
   (Apple Silicon vs Intel); первый запуск неподписанного приложения: открыть → «Настройки →
   Конфиденциальность и безопасность → Всё равно открыть», альтернатива
   `xattr -dr com.apple.quarantine /Applications/Siqraft.app`; честно: «приложение не подписано Apple».
4. **Проверка без публикации**: `actionlint` на обоих workflow; release.yml НЕ запускать (он создаёт
   draft-релиз и пушит в itch) — реальная проверка будет на релизе 0.2.6. Шаги macOS-сборки в release.yml
   должны совпадать с уже проверенными в ci.yml (MAC02) — в отчёте diff-сравнение этих шагов.

## Заметки из MAC02 (в main, ci.yml зелёный на всех ОС)
- Шаги брать из проверенного ci.yml: `CSC_IDENTITY_AUTO_DISCOVERY: false`; arm64 — `macos-latest`,
  `npm run dist:mac` → `dist/mac-arm64/Siqraft.app`; Intel — `macos-15-intel`,
  `npm run fetch:opencode -w @siqraft/desktop -- --arch x64`, `npm run typecheck`, `dist:mac … --x64` →
  `dist/mac/Siqraft.app`; smoke — `bash scripts/mac-smoke.sh <app> fixtures/si/test.siq`.
  В релизе — полная сборка (без `--dir`): dmg + zip.
- README: кроме Gatekeeper — при первом запуске (и, вероятно, после обновлений, т.к. подпись ad-hoc)
  macOS спросит доступ к связке ключей («Siqraft Safe Storage») — нажать «Всегда разрешать»; там хранится
  ключ модели.

## Приёмка
- `actionlint` чистый; `make fmt-check` зелёный.
- В отчёте: итоговый список ассетов релиза и itch-каналов, какие шаги release.yml совпадают с ci.yml.

## Ограничения
- Scope: `.github/workflows/release.yml`, `.github/workflows/itch.yml`, `README*.md`, `docs/install*`.
- Не запускать release.yml/itch.yml, не трогать itch и существующие релизы.
