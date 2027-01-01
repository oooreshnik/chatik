# Чатик 2.8.1 Preview 1 — передача и проверка

Статус: локальный кандидат Windows x64, не production-релиз. Ветка `feature/chatik-2.8.1` от подтверждённой `feature/chatik-2.8` commit `48f65bdb5e163f04a3afd29269a2c4c66e76cca4`. 2.8 Preview 1 — база отдельного PR #11; не вливать в main и не публиковать установщик автоматически.

## Изменения

- В выбранном чате активная работа агента ускоряет поток точек до 2,45×; ожидание приглушает эффект. Подсветка снизу ярче и вдвое выше. Цвета отражают скоуп выбранного чата, idle и фоновые чаты не имитируют работу. Файлы: `renderer/ambience.{mjs,css}`, `renderer/shell28.css`, `tests/ambience.cjs`.
- Переливы, мерцающие звёзды и читаемая подложка на заставке, экране входа и в мастере профиля; сохранены светлая/тёмная темы, компактный режим и reduced-motion. Файлы: `renderer/{index.html,startup.css,profile28.css,ambience.css,ambience.mjs}`.
- ЧатикGPT при запуске выбирает одну из 48 фраз; фразы меняются автоматически (кроме reduced-motion/скрытого окна) или по клику на персонажа. Проверка подписки и сообщения ошибок остаются фактическим отдельным статусом. `chatik-assets/{greeting.mjs,startup.mjs,startup-phrases.mjs}`, `tests/{launch-281-electron.cjs,startup-phrases.test.mjs,profile-28-electron.cjs}`.
- Идентичность версии: `2.8.1-preview.1`, Windows build `2.8.1.1`; прежние AppID `com.nestdesk.desktop.preview25` и каталог данных «Чатик Preview 2.5». Добавлен candidate в историю релизов. Для 2.8.1 строгое требование страны подключения; ранее разрешённое предупреждение ограничено точными старыми версиями. Нет изменений backend, авторизации, правил изоляции или кода маршрутизации ради 2.8.1. Файлы: `package.json`, `package-lock.json`, `config.json`, `main/{release-contract.js,runtime-capabilities.js}`, `renderer/release-history-data.mjs`, `CHANGELOG.md`, `README.md`.
- Обновлены проверки идентичности, миграции, восстановления и Windows Electron-скрипты под актуальный ASAR; `tests/{release-upgrade-26.test.cjs,qa-26-packed-profile-locks.cjs,recovery-desktop.cjs,workshops-22-maya-electron.cjs}`.

## Локальный артефакт и воспроизводимость

- `release-281-preview1/Chatik-Preview-2.8.1-1.exe` — 84 375 347 байт, unsigned Preview.
- SHA-256 EXE: `a48ceb9908cef799c08492d7d5588a8a95bc81f347efcae42124aba2fa45824f`.
- SHA-256 `release-281-preview1/win-unpacked/resources/app.asar`: `a433e67fc49c59d7182daa59e79b3ccda1048883b0b9ff9e831911a219d7a586`.
- Сборка: Node 22, зависимости по lockfile, Electron 31.7.7, electron-builder 24.13.3, Windows x64 NSIS. Сохранены `qa/builder281.log` и `qa/nsis281.log`. NSIS-архив распакован: 6 двоичных и 171 исходный файл приложения совпали; идентичность 2.8.1-preview.1 подтверждена. SHA EXE и ASAR повторно проверены перед коммитом. Артефакты и диагностические логи остаются локальными (не в PR).

## Проверки

- `node --test tests/ambience-state.test.cjs tests/release-upgrade-26.test.cjs tests/runtime-capabilities-27.test.cjs tests/startup-phrases.test.mjs` — 26 сценариев: 25 прошли, 0 упали, 1 пропущен из-за отсутствия права Windows на создание symlink (hardlink/повреждённая квитанция проверены отдельно). Повторено перед коммитом с тем же результатом. Предыдущий лог `qa/unit281.log`.
- Реальный Electron: `qa/281-ambience.log` — 9 проверок состояния и рендеринга; `qa/281-startup.log` — 12 проверок запуска без production entitlement request.
- Синтетические source и packed Electron-сценарии `QA24=launch281/profile28/after`: фразы, реальный статус, задержка/ошибка проверки, мастер профиля, переходы, читаемость на 360/980/1280 px, светлая/тёмная тема, focus, клики, reduced-motion, доступность и выбранный рабочий чат. Логи `qa/run281-*-launch281.log`, `qa/run281-*-profile28.log`, `qa/run281-*-after.log`. Локальные скриншоты `qa/source281/` и `qa/packed281/`: `startup.png`, `startup-small.png`, `login.png`, `profile.png`, `profile-small.png`, `proof.png`, `desktop.png`, `working.png`, `compact-dark.png`, `compact-light.png` (часть только packed).
- `QA_NATIVE_GPU=1 CHECK_ASAR=1 QA24=after`: в `qa/run281-gpu-1-after.log` аппаратное compositing включено, измерение рабочего режима 61 fps, raster 20 fps, рабочий набор 245 MiB, CPU ~8,58%. Отдельный сценарий с GPU off: 28 fps, raster 19 fps, 314 MiB, CPU ~27,98%; это не прогноз для другого оборудования.
- `tests/qa-26-packed-profile-locks.cjs` с verified ASAR 2.8.0-preview.1 и новым 2.8.1-preview.1: успешно проверена миграция двух синтетических профилей, история, auth, route pins, отдельные блокировки, квитанция версии, независимая остановка, отклонение повреждённого состояния. `qa/migrate281.log`. Исходные ASAR 2.8.0 (SHA `054960cfeca4be386d1afd811a22f59725e743b0baf6ab004a8b6e324b3a42cb`) и 2.7 не затронуты.

## Границы и следующий шаг

Это проверенный локальный кандидат, а не доказанная готовность всех функций к production. Не проверены установка/удаление NSIS на отдельной чистой Windows VM и пользовательская production-авторизация/живые провайдеры. Сборка не установлена поверх работающего пользовательского клиента. Перед ручным обновлением закрыть все окна предыдущей Preview и сохранить резервную копию пользовательских данных; при необходимости вернуться к прежнему проверенному EXE/ASAR. Отдельно согласовать релиз после ревью и физического сценария установки/удаления. История 2.8 — `qa/HANDOFF-2.8.md`, оставшиеся продуктовые функции — `docs/DESIGN-2.8.md`.

В PR только исходники, тесты, changelog и данный отчёт. Без сборок, логов, снимков, токенов, секретов, данных пользователей, merge или release.
