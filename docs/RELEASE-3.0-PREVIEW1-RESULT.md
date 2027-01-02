# Chatik 3.0.0 Preview 1 — финальный Windows DEV-кандидат

Сборка проверена на Windows 10, 02.01.2027, отдельно от установленного Chatik. Установщик не запускался; рабочий Chatik, серверы, действующие учётные данные, текущие профили, лицензии, прокси и M5 Bridge не изменены.

## Артефакты

- Установщик: `release-300-preview1/Chatik-Preview-3.0.0-1.exe`, 84 506 838 байт, SHA256 `86f30a0bdadd75447d347a2ac6b2d08c92344ba91dd0cb5d23d90b72c42f9805`, unsigned DEV. PE приложения: FileVersion/ProductVersion `3.0.0.1`.
- ASAR: `release-300-preview1/win-unpacked/resources/app.asar`, 13 433 909 байт, SHA256 `1ad0190e6a93598b8cd439b1f2b7c5037ab97b75001460de4e3a248be36368ee`, 197 allowlist entries (196 файлов byte-for-byte, package.json с проверенным изменением формата packager).
- Сохранены AppId `com.nestdesk.desktop.preview25`, AppData lineage `preview25`, прежний productName (внутренняя идентичность), displayVersion `3.0.0-preview.1`.
- Native helper SHA256 `76498c5c28370e288ae27099a8e1eb88e41423799ed1c8f2669dd32a9996077e`.
- До финальной сборки сохранен промежуточный артефакт в отдельном каталоге `release-300-preview1-pre-hardening-NOT-FOR-INSTALL`; он **не является финальным кандидатом**.

## Реальная приёмка

| Проверка | Результат |
|---|---|
| Windows Node release, package closure, timer/composer/legacy/timeline | 20 PASS, 1 skip: Windows privilege для создания symlink в синтетическом fixture; прочие guards проверены |
| DOM dispatcher | все 47+ synthetic assertions PASS |
| Дополнительный security hardening: обязательная ревизия и request ID для задач с receipt, старый формат без receipt совместим | финальные 10/10 composer assertions + 2 существующих scheduler suites PASS |
| Electron command-center30-ui | **44/44 PASS**, 1280/390 px: доступные режимы, время/часовой пояс, min/пресет, пустое/прошедшее время, подтверждение, retry, revision edit/cancel, quota bounds, peer safety, actual composer flow |
| Electron command-center30-shell | **121/121 PASS**, 1280/920/390/360 px, светлая/тёмная тема: семь shortcuts, фокус, отсутствие горизонтального overflow, отсутствие отправки задач при навигации |
| Electron activity-status21 | **11/11 PASS**, реальный расход времени, подтверждённые квоты, компактная полоска над composer, респонсивность |
| Electron scheduled-ui legacy fixture | PASS, реальный isolated Electron mock: consent, quota creation, immutable scope, edit, cancel/delete |
| Packed migration from real verified 2.9p2 ASAR | PASS: два synthetic профиля, native process locks & receipt, сохранено различие credentials/pins/history, никакого копирования реальных данных, independent stop |
| Offline Windows esbuild + NSIS | PASS, 5.5 MB JS, 529.3 KB CSS, npmRebuild=false, --publish never, все версии локальных зависимостей match lock, 2/209 nested lock entries также совпадают |
| Финальная ASAR/PE-проверка | PASS, точные хеши, 197 packaged entries, helper pin; без установки |

Тестовые отчёты и синтетические скриншоты находятся рядом в `qa-report` (включая 1280/390, таймер в командном центре и JSON receipts); исходный архив не содержит screenshot/browser data, node_modules, временные данные QA, исходные проекты других пользователей или дистрибутивы.

## Технические корректировки QA

На Windows @electron/asar требует нормализацию пути для nested asset; verifier исправлен без ослабления сравнения байтов. В Electron fixtures возвращаемое значение скриптов инициализации заменено на void, предикаты ожидания возвращают Boolean, исправлено экранирование CSS selector в 15m preset. Все assertions сохранены и прошли. Источник scheduler hardening и тест проверены точными SHA: `45f661c48abe8a0267cce631a148b03974c0de78731561d38b302efc7c9a2fc2`, `eb053cb984b44c896a8de55385f6125fcae81f07e6ea11f8604f0815c618ffbf`. Проверенные исходники дополнены только неизмененным baseline `gate.mjs`, SHA `28552ad9f331db428b3f583e7f48fa80178064019698b4844ac4494962274466`; воспроизводимость closure зафиксирована в `SOURCE-CLOSURE-3.0.json`.

## Границы

Не заявлять тестирование физического M5, рабочего аккаунта, активации чужого компьютера, реального провайдера и серверной выдачи прокси. Настоящее обновление установленного Chatik, подпись, внешняя публикация и объединение с основным Git не выполнены. При приёмке пользователь устанавливает этот DEV-кандидат осознанно; старый 2.9.0 Preview 2 сохранён. Не запускать одновременно несовместимые версии рабочих профилей — прежний release lock сохраняется.
