# Чатик 2.5.0-preview.3 · ветка ревью

Сборка для изолированной проверки Windows находится в release-250-preview3. [Приёмка и ограничения](qa/HANDOFF-2.5.md) и [план](qa/PLAN-2.5.md) описывают работу с черновиком назначения, очередью и динамическими плеерами. Не устанавливайте эту ветку поверх поздней версии с тем же appId. Сервис ручных маршрутов требует отдельной проверки на VPS.

## 2.5.0-preview.2 · локальный хотфикс

Перед проверкой прочитайте [план](qa/PLAN-2.5.md), [отчёт](qa/HANDOFF-2.5.md) и [контракт сервера](server-routes-25/README.md). Эта сборка не публикуется. Новая сборка находится в каталоге release-250-preview2. Preview 1 сохраняется отдельно в release-250-preview1. appId com.nestdesk.desktop.preview25 и идентичность профилей 2.5 не меняются.

В локальном режиме Codex откройте второй чат через «Новый чат». При занятой папке Git проверьте SHA исходной ветки перед созданием копии. В новую ветку переносится текст последних восьми сообщений, без старого CLI-сеанса и без файлов вне коммита. Перейти в копию можно из исходного списка чатов. Откройте меню команды в копии для сравнения и ручного слияния. Настройка CHATIK_DEV_MAX_TURNS ограничивает локальные задачи от 1 до 8, по умолчанию 6. Вкладки терминалов доступны в списке проектов. Закрытие окна приложения завершает процессы.

Для просмотра HTML сохраните проект на диске и включайте расширенный просмотр только для доверенного содержимого. Локальные ресурсы должны быть внутри папки страницы. Удалённые API и встроенные внешние плееры требуют внешнего браузера.

# Чатик 2.4.0-preview.2

В этой сборке несовпадение геолокации IP с назначением прокси отображается как предупреждение. При рабочем соединении оно не мешает создавать и открывать профиль. Серверное назначение, доступ и разные IP для двух профилей по-прежнему проверяются.

Локальная сборка Windows x64 для ревью. В локальном проекте Codex откройте Windsurf на боковой панели. Настройте команду, введите или надиктуйте цель, проверьте текст и подтвердите запуск. Каждый вызов может расходовать квоту. В профиле одновременно работают до двух исполнителей, запись доступна только главному агенту с разрешением пользователя.

[Результаты проверок и границы Preview](qa/HANDOFF-2.4.md) · [План приёмки](qa/PLAN-2.4.md). Сборка не прошла проверку на базе HF3 и не предназначена для обновления стабильной версии.

## Чатик 2.3.0-preview.2

Локальная предварительная версия для ревью. [Обзор экранов](index.html) открывается без сервера. Это галерея, само приложение запускается через Electron. [Проверки, ограничения и инструкция](qa/HANDOFF-2.3.md). [Граница облачного исполнения](docs/ADR-23-target.md) и [исследование Офиса](docs/OFFICE-23.md) описывают будущую разработку.

Сборка 2.3 использует имя «Чатик Preview 2.3», отдельный appId и каталог release-230-preview2. Для проверки используйте только синтетический профиль. Установщик не публиковался.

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
