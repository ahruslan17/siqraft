# MAC — сборка для macOS (без подписи Apple)

Владелец: «да, без аккаунта. нужно сделать либо неподписное приложение либо исходники выкладывать для
сбора. проще наверное неподписное - сделайте с дипсиком и добавьте во все пайплайны».

## Решения
- Приложение **без Developer ID и без нотаризации**, только ad-hoc подпись (`codesign -s -`): без неё
  arm64-сборка после упаковки не запускается вообще («повреждено»). Gatekeeper при первом запуске
  блокирует — в README инструкция «Настройки → Конфиденциальность и безопасность → Всё равно открыть»
  и альтернатива `xattr -dr com.apple.quarantine /Applications/Siqraft.app`.
- Две архитектуры отдельными пакетами: `arm64` (Apple Silicon) и `x64` (Intel), у каждой свой
  встроенный OpenCode. Universal не делаем.
- Форматы: `.dmg` (для GitHub-релиза) и `.zip` с `.app` (для itch: butler + itch app).
  Имена: `Siqraft-<ver>-arm64.dmg`, `Siqraft-<ver>-x64.dmg`, `Siqraft-<ver>-arm64-mac.zip`, `Siqraft-<ver>-x64-mac.zip`.
- itch-каналы: `mac` (arm64) и `mac-intel` (x64).
- Пайплайны: ci.yml (проверки + упаковка `--dir` + smoke на macOS), release.yml (сборка, smoke,
  ассеты, SHA256SUMS, itch), itch.yml (ручная перезаливка).
- Проверить на настоящем Маке ни у меня, ни у владельца нет возможности — истина = GitHub-раннеры
  macOS (arm64 `macos-latest`/`macos-15`, Intel — доступный `*-intel`/`macos-13` образ).

## Тикеты (строго последовательно)
| ID | Что | Scope |
| --- | --- | --- |
| MAC01 | Код под darwin: пины OpenCode darwin-arm64/x64, fetch-opencode, поведение приложения на macOS (open-file, меню приложения, жизненный цикл окна, CLI-обёртка) + юнит-тесты | `apps/desktop/src/**`, `apps/desktop/opencode.lock.json`, `apps/desktop/scripts/fetch-opencode.mjs`, `packages/server/src/agents/**` |
| MAC02 | Упаковка: раздел `mac` в electron-builder.yml, `.icns`, ad-hoc подпись, `dist:mac`, smoke-скрипт; job macOS в ci.yml; прогон на ветке | `apps/desktop/electron-builder.yml`, `apps/desktop/scripts/**`, `apps/desktop/package.json`, корневой `package.json`, `scripts/mac-smoke.sh`, `.github/workflows/ci.yml` |
| MAC03 | release.yml + itch.yml: macOS-job'ы, ассеты, SHA256SUMS, каналы `mac`/`mac-intel`; README/install-доки | `.github/workflows/release.yml`, `.github/workflows/itch.yml`, `README*.md`, `docs/install*` |

После MAC03 — предложить владельцу релиз 0.2.6 (первый с macOS), только по его «да».

## Добавлено по ходу
| MAC04 | Путь unix-сокета моста агента > лимита macOS (104 байта) при длинном `dataDir` → короткий запасной каталог; `--smoke` без модальных диалогов | `packages/server/src/agent-bridge/**`, `apps/desktop/src/main.ts` |
