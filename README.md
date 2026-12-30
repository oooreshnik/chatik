# Чатик 2.3.0-preview.2

Локальная предварительная версия для ревью. [Обзор экранов](index.html) открывается без сервера. Это галерея, само приложение запускается через Electron. [Проверки, ограничения и инструкция](qa/HANDOFF-2.3.md). [Граница облачного исполнения](docs/ADR-23-target.md) и [исследование Офиса](docs/OFFICE-23.md) описывают будущую разработку.

Сборка ветки использует имя «Чатик Preview 2.3», отдельный appId и каталог release-230-preview2. Для проверки используйте только синтетический профиль. Установщик не публиковался.

В обычном чате Pro откройте «Чатик Офис» и нажмите «Пример». Измените C2 и проверьте итог в C5. Чтобы сохранить книгу до закрытия, выберите «Экспорт XLSX». [Возможности и ограничения таблиц](docs/OFFICE-23.md).

## Chatik 2.2.0 — desktop source snapshot
Private development handoff. This snapshot preserves the tested desktop source, not a deployed service or installed app. The original main-agent and Maya continuation boundary is recorded in CHANGELOG.md and qa/HANDOFF-2.2.md; release receipts and SHA256 hashes are in qa/RELEASE-2.2.0.md and qa/SHA256SUMS-2.2.0.txt.

## Reproduce the renderer and Windows build
Prerequisites: Windows x64, supported Node/npm, .NET Framework64 csc.exe at the standard Windows path. Review the locked dependencies before installing in a fresh checkout. No credentials or runtime account data are required for synthetic tests.

```powershell
npm ci
npm ci --prefix dialogue
npm ci --prefix chatik-assets
npm run ui
npm start
# Build the Windows installer (does not publish)
npm run dist:win -- --publish never
```

Generated renderer/app.js, renderer/app.css, resource-tree.exe and release-220 are excluded intentionally. The final package's explicit allowlist contains both renderer outputs; npm run ui generates them. The Windows predist hook compiles resource-tree.cs, refreshes the UI and installer assets. No dependency directory/junction is committed.

Example synthetic checks after renderer compilation, in an isolated fixture (not the installed app):
```powershell
node --test tests/mode-catalog.test.cjs tests/mode-heroes.test.cjs tests/mode-manifest-2.test.cjs tests/workshops-continuation.test.cjs
node --test tests/routes-22.test.cjs
python -B server-routes-22/test_routes.py
.\node_modules\electron\dist\electron.exe tests\complete-220-packed.cjs
```
For the last test with a freshly built installer, set CHECK_ASAR=1 in the fixture environment.

## Scope and release gate
server-routes-22 is an undeployed protocol candidate, not an instruction to deploy. Legacy separate cloud/Telegram/admin and production deployment stacks are deliberately excluded from this desktop snapshot; their four standalone renderer test entrypoints are excluded too. Do not copy production tokens or user DBs here. Actual provider sign-in and live proxy availability require separate verification. Real provider calls were not made during release QA.

See AGENTS.md and DESIGN-ITERATION.md for the collaboration/design workflow. Keep main and previously published releases intact.

## Existing repository documentation (preserved in the branch)

[Product](docs/PRODUCT.md) · [Architecture](docs/ARCHITECTURE.md) · [Security](docs/SECURITY.md) · [First import](docs/FIRST-IMPORT.md). These documents define mandatory adult-only usage, provider/region compliance, security and verification.

Optional external gallery fixture: set CHATIK_GALLERY_FIXTURE to an authorized local gallery HTML file only when explicitly testing CHECK_GALLERY=1 or gallery-preview-shell-electron.cjs. No private local checkout path is embedded in the snapshot. Five test-only path defaults were made portable; released product source unchanged.
