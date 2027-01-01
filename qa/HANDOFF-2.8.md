# Чатик 2.8 Preview 1 · передача

## Контрольная точка

Рабочая ветка `feature/chatik-2.8` от `maya/chatik-roadmap-2.8-3.0`, HEAD базы `9d760aec4b55d0593010f9bda6e53826162e57dc` (PR #10 поверх #9). Исходная реализация 2.7 Preview 3 — `11e1992a0fa71ae9a2b24093c4d04e97402f4d9d`. История не переписана. [Исходные проверки Windows 2.7](BASELINE-2.7-WINDOWS.md) · [Инвентаризация, исследования и отложенные пункты](../docs/DESIGN-2.8.md).

Цель — тестовый интерфейс с ориентиром на Cursor, Codex и macOS. Приоритет — первый запуск, выбор платформы над именем, три персонажа в Lottie Studio, модальные окна, видимость состояния и управление с клавиатуры. Сервисы и реальные учётные записи в проверках не использовались.

## Карта изменений

* `package.json`, `package-lock.json`, `config.json`, `main/release-contract.js`, `main/runtime-capabilities.js`, `renderer/release-history-data.mjs` фиксируют 2.8.0-preview.1 и Windows build 2.8.0.1. Сохранены `com.nestdesk.desktop.preview25` и `Чатик Preview 2.5` ради существующих данных. Только точный Preview 1 добавлен к существующему списку тестовых версий с предупреждением о стране. Требования о двух источниках IP, сроке и явном согласии сохранены. Перед стабильным выпуском заново согласовать политику версии.
* `ui.mjs`, `renderer/index.html`, `chatik.css`, `shell28.css`, `actions28.mjs`, `active-projects.mjs`, `mode-visual.mjs`, `resources.mjs`, `main/theme-palettes.js` — окно, история, composer, команды, контекст, палитры и статусы.
* `renderer/pro-onboarding.mjs`, `onboarding-environment.mjs`, `profile-identity.mjs`, `profile-scene.mjs`, `profile28.css`, `provider-marks.mjs`, `LOBE-ICONS-LICENSE.txt` — две точки входа в мастер, выбор платформы, предпросмотр, навигация, состояние ожидания и подтверждение.
* `renderer/profile-{orbit,forge,spark}.json` — исходные экспорты Lottie Studio. `profile-stills.mjs` хранит первые кадры, `profile-mascot-motion.mjs` отвечает за цвет и жизненный цикл. При изменениях сначала открыть нужную ревизию Studio, проверить начало, середину, конец и стык, экспортировать JSON и обновить соответствующий первый кадр. Идентификаторы персонажей сохранять.
* `renderer/dialogs28.{css,mjs}`, `working-profiles.mjs`, `alarm-view.mjs`, `cloud-chat.mjs`, `project-memory.mjs`, `planner-ui.mjs`, `live-work.mjs` — оформление и подписи окон, вкладки, запросы разрешений, поиск и время сброса.
* `renderer/panels28.css`, `windsurf.mjs`, `command-center.mjs`, `command-dispatcher.mjs`, `mode-catalog-ui.mjs`, `recovery-panel.mjs` — рабочие пространства, команда и состояния целей.
* Тесты и выпуск — `tests/{shell,dialogs,panels,profile}-28-electron.cjs`, `workshops-22-maya-electron.cjs`, `qa-26-packed-profile-locks.cjs`, `resources-28.test.mjs`, `active-projects-dom.test.mjs`, `release-upgrade-26.test.cjs`, `runtime-capabilities-27.test.cjs`, `recovery-desktop.cjs`.

## Локальный артефакт Windows x64

`release-280-preview1/Chatik-Preview-2.8.0-1.exe` · 84 373 230 байт · без подписи Authenticode.

* EXE SHA-256 `1c8902d8739cbe477acd0a0ac3e07b2d6316b9b6baa42c83550fead972d5d93e`
* app.asar SHA-256 `054960cfeca4be386d1afd811a22f59725e743b0baf6ab004a8b6e324b3a42cb`

Распаковка NSIS и сверка по SHA-256 прошли для 6 двоичных файлов и 171 файла приложения. Старая сборка сохранена отдельно. Проверка миграции использовала физический ASAR 2.7 Preview 3 с проверкой SHA-256, копию двух синтетических профилей и два процесса Electron. Реестр, истории, авторизация и привязки не изменились, проверены блокировки, отметка версии и независимая остановка.

Установка поверх пользовательского приложения, вход на живом аккаунте и удаление в Windows не выполнялись. В чистой Windows VM ещё нужно пройти установку, перезапуск, обновление и удаление. Перед обновлением закрыть оба окна предыдущей версии. Инсталлятор и снимки остаются локальными.

## Воспроизведение

Для локальной сборки использованы Node 22, зависимости предыдущей рабочей копии с тем же lock-файлом, Electron 31.7.7, electron-builder 24.13.3. Сборка требует пакетов корня, dialogue и chatik-assets. В PowerShell из каталога проекта

```powershell
npm.cmd run ui
node resource-build.cjs
node brand.cjs
node node_modules/electron-builder/cli.js --win nsis --x64 --publish never --config.electronDist=node_modules/electron/dist
node tests/verify-preview-24.cjs
$env:QA_PREVIOUS_ASAR=(Resolve-Path '..\chatik-2.7-preview1-maya-build\release-270-preview3\win-unpacked\resources\app.asar').Path
$env:QA26_ASAR=(Resolve-Path '.\release-280-preview1\win-unpacked\resources\app.asar').Path
& .\node_modules\.bin\electron.cmd tests/qa-26-packed-profile-locks.cjs
$env:CHECK_ASAR='1'
foreach ($name in @('profile28','shell28','dialogs28','panels28','regions','after','wind')) {
  $env:QA24=$name
  & .\node_modules\.bin\electron.cmd tests/workshops-22-maya-electron.cjs
  if ($LASTEXITCODE) {throw "Electron failed $name"}
}
```

Запускать последовательно на машине с ограниченной памятью. Для исходного entrypoint задать CHECK_ASAR=0. Скриншоты находятся в локальных каталогах `qa/before28`, `qa/source28`, `qa/packed28`, `qa/dialogs28`, `qa/panels28/asar`, `qa/after24`. Для сравнения прежнего чата — `../chatik-2.7-preview1-maya-build/qa/after24`. Логи по сценариям — `qa/run28-1-*.log`.

## Результаты проверок

* В исходниках и из упакованного ASAR прошли мастер профиля, переход к рабочему окну, 13 тем и анимации, быстрые команды, клавиатура и черновик, настройки, лимиты, подтверждение, поиск, каталог, командный центр, Windsurf, карточки целей и обычный чат. При ширине 360 px проверены светлый и тёмный режимы. Проверка Antigravity относится к отображению запланированной интеграции.
* Для ASAR успешны все семь сценариев из списка выше с учётом повторных запусков. В первом прогоне `regions` и `after` остановились при первой отправке с `LEASE_UNAVAILABLE / lease-bootstrap`. Повтор на чистых синтетических профилях без параллельных тестов и без изменения пакета прошёл. В исходниках раннее завершение теста после закрытия мастера приводило к сообщению об отклонённом IPC при выходе. Теперь тест дожидается рабочего окна.
* Замер частоты при активной задаче в фоновом Electron с отключённым GPU дал 39 кадров/с у ASAR на нагруженном ПК. Один из исходных прогонов дал 59. Сравнение не доказывает ускорение. Системное ограничение движения останавливает растровый фон. Нужен замер на обычном GPU и на длительной сессии.
* `node --test --test-concurrency=2 --test-reporter=tap "tests/*.test.cjs" "tests/*.test.mjs" "qa/security/*.test.cjs"` до добавления трёх новых проверок анимации дал 389 тестов, 381 прошёл, четыре пропущены, четыре ошибки. Файлы profile-command-broker, resources, shared-profile-transport и unicode-lease при отдельном последовательном повторе после сборки ресурсов дали 7/7. Дополнительный набор из 43 тестов дал 40 успешных, два пропуска, одну ошибку Git CONNECT 407. При отдельном повторе всего github-connect-27 прошли семь при одном пропуске. Исходные логи node28, retry28, targeted28, github-retry28 сохранены локально. Это несколько прогонов, единого полностью зелёного прогона под нагрузкой нет.
* `node --test tests/profile-motions-28.test.cjs` — 3/3 векторных цикла с проверкой первого и последнего кадров, автономности и статических кадров. Отдельно проходил `tests/profile-appearance-electron.cjs`. HTML-превью трёх клипов проверено без сети, включая воспроизведение, паузу и перемотку.
* `node tests/qa-27-github-no-repo-node.cjs` для основного и дополнительного синтетических профилей — 4/4 обычных отправки на каждом без привязанного GitHub. Реальный импорт частного репозитория и интеграция с платными провайдерами не проверялись.
* Отдельный нативный сценарий Windsurf на двух копиях прежних синтетических профилей прошёл с реальным ASAR 2.8. Проверены повторное открытие, поздний отказ, зависание и ручной повтор без запуска провайдера. Внешний сценарий QA 2.7 запускался с проверкой ожидаемой версии 2.8.0-preview.1 в локальной копии. Логи `qa/native-wind28-0.log` и `qa/native-wind28-1.log`.

## С чего продолжить

1. Сверить текущую ветку и SHA-256 артефакта. Сборка не публикуется. При пересборке сохранить прежний EXE отдельно и заново выполнить все проверки.
2. Перед общим тестом проверить установку и удаление в чистой Windows VM, повторить сценарии реестра проектов при нехватке памяти, провести полную серию тестов без конкурирующих процессов. Не скрывать причины отказов и не ослаблять проверку DPAPI или прокси.
3. Следующий UX-проход — правая панель результата, масштаб 150–200%, длинный чат с восемью вложениями и реальные устройства записи. Список незакрытых пунктов приведён в DESIGN-2.8.md.
