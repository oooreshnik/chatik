# Чатик 2.6 · независимая матрица регрессии и приёмки

## Граница проверки

База сравнения — `77de5b0e1c91e383472ba0071707b7f1ef38bf87` (2.5.0-preview.2). Сопоставлено с `qa/PR-2.5-preview2.md`, `qa/QA-2.5-MAYA-CONTINUATION.md` и согласованной дорожной картой 2.6/2.7. Разработка и тесты ведутся на отдельном checkout. Не переносим без проверки старые PASS на 2.6. Не используем реальные подписки, ключи провайдеров, PIN маршрутов пользователя, Windows userData, установленное приложение, настоящий VPS или внешнее исполнение. Все тестовые идентичности и текстовые credential fixtures вымышлены.

## Результат исходного прогона и независимый RED → GREEN

Cloud Linux, Node 24.24.0, Git и FFmpeg. В исходной целевой выборке 74 теста: 62 PASS, 2 FAIL, 10 SKIP. Два FAIL в `codex-runtime-provenance-22.test.cjs` относятся к запуску Windows-специфичных `codex.exe`-сценариев при Linux resolver (ожидаемые `untrusted`/`unsafe`, фактически `missing`); это не доказательство ошибки Windows-исполнителя. Остальные SKIP включают Windows-only и optional native CLI. Требуются отдельные результаты на Windows, а не переименование FAIL в PASS.

Новые независимые регрессии `tests/qa-26-cross-release.test.cjs` на точной базе: 5 PASS, 2 содержательных FAIL, 0 SKIP. Обе ошибки воспроизводят реальный класс лишней загрузки CLI: `knownVersionRoots` ограничен stable и Preview 2.3; родной корень Preview 2.5 не обнаруживает существующий sibling Preview 2.4/stable, Download Center предлагает загрузку вместо статуса найденного пакета. Не нужно копировать авторизацию или ослаблять проверку происхождения.

После подстановки в отдельную QA-копию точного исправления release lane (`main/codex-runtime.js` SHA-256 `6db474a241f36867d1ba54d6e9c1a544001fb407cecdd6308e026bf9b5a9fad1`; `main/release-contract.js` SHA-256 `df5860880295861143f27fad58272f1e493bc5161055c2cd10084fbdc34ea4c5`) тот же тестовый файл: **7/7 PASS, 0 FAIL/SKIP**. Данные и gates не менялись. Это подтверждает исправление discovery и планирования переустановки, но не полный запуск реального Windows CLI.

Отдельная cloud адаптация `tests/qa-26-parallel-node.cjs`: **PASS**, реальный production `work:call`, три Git checkout и отдельный проект, scoped approval/steer/stop, сохранение грязного оригинала и restart без повторной передачи провайдеру. Node-фикстура замещает Electron/safeStorage/provider; не выдавать её за native Electron/DPAPI или Windows PTY. В Linux исходная `parallel-25-electron.cjs` останавливается на штатной защите терминала Windows-only; новый сценарий проверяет отказ платформы и остальную последовательность IPC без попытки отключить guard.

Реальный медиа-тест исходного транспорта: синтетические ролики 480x270 @20 fps с дорожкой тишины, MP4 H.264/AAC — 254243 байт / 25 Range, WebM VP8/Opus — 160633 байт / 16 Range; восстановлены в обратном порядке **байт-в-байт**, оба успешно декодированы FFmpeg после seek 1,75 с. Размер файлов зависит от кодека/версии. Это проверка транспорта и декодирования; не GUI воспроизведение в Electron.

Независимый backend lane rerun в отдельной копии app/test fixtures: `python -B test_maintenance.py` **10/10 PASS** и `python -B test_manual.py` **11/11 PASS**. Временная SQLite, mock proof/proxy. Concurrent detach/restore vs offer, старый pin и idempotence, rollback expiry, no ready replacement, retired aliases, 407/service health, endpoint revision mismatch, worker refresh. Live VPS не затронута; это не подтверждение развёртывания.

## Независимый прогон замороженной интеграции Preview 1

Точный HEAD `2525e211cdcbfc9577382471dcfec25b69755581`, tree `7eeff6e4853a3d2d669815dae207807d3b469d14`, runtime `bc03608`; отдельный cloud checkout. Целевой объединённый набор (профили/route/CLI cache, release-upgrade, usage/scheduler, quota, project/result WebM, media/preview, chat/worktree/Windsurf и независимые QA tests): **133 теста, 124 PASS, 0 FAIL, 9 SKIP**. Все 9 SKIP — Windows CLI platform-only/optional native producer. Статическое замыкание 228 локальных `require` по build.files PASS, `main/turn-usage.js` включён. Повторный production workspace IPC fixture `qa-26-parallel-node.cjs` PASS. Исходный Linux-only FAIL Windows provenance не включался в переносимый набор; native gate остаётся обязательным.

**Реальный собранный renderer в Chromium 158, 15/15 PASS** (`tests/qa-26-renderer-browser.py` из независимой QA ветки). Offline origin полностью route-fulfilled, production CSP не выключен, синтетический preload bridge. Два реальных viewport перехода 360→1280, геометрия и hit-test кнопки закрытия, Escape закрывает drawer, реальные DOM-ноды file tree возвращаются в dock, сохраняется свёрнутый rail, paired divider восстанавливается после узкого режима, текущий чат/черновик/файл сохраняются; 0 JS page errors, 0 внешних запросов. Это настоящий Chromium renderer, но window/IPC bridge тестовый, не Electron native; media grants, playback и packed ASAR по прежнему проверяются отдельно. Если drawer открыт, он штатно перехватывает мышь над компактной кнопкой; реальный сценарий закрывает его Escape (не программный click за overlay).

Дополнительно exact freeze: production `project-scope-26.cjs` PASS (конкурентный выбор проекта отклонён, rename сохраняет ID, canceled import не привязывает, явная GitHub привязка, read-only без checkpoint, WebM результат/отказ stale). Real Chromium recovery component 6/6 PASS 980→360: archive сохраняет серверный маршрут, OCCUPIED блокирует next, cancel предшествует перечню, существующий профиль restore/open, create/bind не происходит, 0 ошибок/внешней сети. Интегратор независимо повторил exact frozen scheduler renderer 12/12 при 360 и 12/12 при 1280, 0 page errors/external attempts через локальный loopback allowlist. Первоначальный отдельный route-fulfilled wrapper не дождался результата; это не подтверждённая регрессия, повтор с диагностированным штатным fixture PASS.

## Нативная Windows QA точного packed 2.6 Preview1

Артефакт `release-260-preview1/Chatik-Preview-2.6.0-1.exe`, 84 321 015 байт, SHA-256 `074a6d46fcbeef47ebdd64594d015a7543b39036a82f58ead2fc653c2af186bd`; точный `win-unpacked/resources/app.asar` SHA-256 `e916ebea9df0e370e1604921506cc942b1108a21b80c3a6e74a5c5f8caae7c52`; verified NSIS 6 binary payload / 163 source. Отдельно исходный Node 22.22.2, Windows: 35 tests, **32 PASS, 1 ENV FAIL, 2 optional actual CLI SKIP**. Два Linux-only provenance FAIL на Windows PASS. Единственная оставшаяся ошибка — `fs.symlinkSync` EPERM в тестовой подготовке file symlink (`release-upgrade-26`), до выполнения тестируемой функции. Не изменять Windows privileges; интегратор разделил обязательные malformed/hardlink/fresh и symlink privilege-only subcase в QA-only commit. Linux symlink rejection ранее PASS. Реальный pinned executable и живые provider accounts не использованы.

- **Packed profile locks / upgrade synthetic fixture PASS, exit 0** (`tests/qa-26-packed-profile-locks.cjs`, запущен через настоящий Electron с `QA26_ASAR` exact hash; файл теста в Windows isolated QA folder). Два заранее закреплённых синтетических 2.5 профиля с отдельными history/settings/auth/pin, receipt 2.5→2.6 после первичного lock, два настоящих независимых Electron process locks/task heartbeats, закрытие secondary не прерывает primary, no duplicate; хэши реестра, history/settings/auth и pin неизменны. Exact sibling CLI discovery для двух профилей, malformed package rejected before any execute. Это exact packed modules, не фактическая установка/обновление живого приложения; CLI binary sentinel не запускается. Первоначальная тестовая загрузка ASAR через Electron `fs.statSync` была fixture error, потому что ASAR представлен виртуальной директорией; исправлено `original-fs.statSync`, только собственные fixture-процессы остановлены, повтор PASS.
- **Packed regions full app fixture 5/5 PASS, exit 0** (`CHECK_ASAR=1`, `QA24=regions`, `tests/workshops-22-maya-electron.cjs`): основной профиль DE→NL только dual-proof + explicit confirmation, observed NL без замены DE, вторичный warning с подтверждением, независимый профиль добавлен, **обычный чат действительно работает**. Предыдущий Preview2 имел timeout до пятой проверки; текущий точный ASAR завершился полностью. Настоящие Electron/IPC, синтетический transport/provider; не live account.
- **Native occupied-slot recovery component PASS, exit 0** (`tests/profile-recovery-26-electron.cjs`), 360/980: hit-tested pointer clicks, архив не освобождает серверный маршрут, cancel→restore/open exact old profile, никаких create/bind. Source component fixture в настоящем Electron, не full packed app; exact packaged route semantics уже проверены выше.

Команды Windows fixture с точным ASAR из локальной сборки, каждый запуск последовательно и без реального userData:

```powershell
$env:QA26_ASAR = '<verified absolute build app.asar>'
Start-Process -FilePath '.\node_modules\electron\dist\electron.exe' -ArgumentList 'tests\qa-26-packed-profile-locks.cjs' -Wait -PassThru -WindowStyle Hidden
Remove-Item Env:QA26_ASAR
$env:CHECK_ASAR='1'; $env:QA24='regions'
Start-Process -FilePath '.\node_modules\electron\dist\electron.exe' -ArgumentList 'tests\workshops-22-maya-electron.cjs' -Wait -PassThru -WindowStyle Hidden
Remove-Item Env:QA24,Env:CHECK_ASAR
Start-Process -FilePath '.\node_modules\electron\dist\electron.exe' -ArgumentList 'tests\profile-recovery-26-electron.cjs' -Wait -PassThru -WindowStyle Hidden
```

Нативные процессы не пересекались с тестом media; единственный GUI slot передан отдельному preview QA исполнителю. Его итог record отдельно. Реальный CLI аккаунт, actual upgrade/install/uninstall на чистой Windows и live server remain release gates. Старая версия не понимает новые marker/receipt, две версии на одном data root не запускать одновременно; проверка active peer не является атомарным inter-userData lock при смешанной одновременной загрузке, не обещать совместный запуск старого и нового клиента.

## Матрица (заполнять на интегрированной ревизии, указывать точный SHA)

| Блок | Обязательный сценарий | Доказательство / ограничение |
|---|---|---|
| Два профиля / обновление | Существующий data root 2.5, один основной и один закреплённый вторичный, разные истории/settings/auth, повторное открытие, занятый второй слот, отказ новой записи. Нельзя создавать новый профиль вместо старого, менять pin/ключ/маршрут, удалять историю, обойти OCCUPIED. | `qa-26-cross-release.test.cjs`: PASS на базе и исправлении, exact fixture bytes и pin до/после. Это не установщик или реальная лицензия. `release-upgrade-26.test.cjs` проверяет контракт запуска/версии отдельно. |
| Повторное подключение / версия | Точное appId/productName/dataName, side-by-side active peer старого exe блокируется, пользователь закрывает старый экземпляр сам; same release два профиля одновременно; версия/receipt только после lock; stale marker безопасен. | После integration выполнить release lane tests и нативный сценарий двух уже созданных профилей. Windows clean VM обязательна; не удалять userData и не запускать новую версию с живыми профилями без разрешения. |
| Прокси / занятость | Код OCCUPIED/NO_SECOND остаётся понятным и fail-closed. Новый offer не меняет существующий pin; гибкий регион только по подтверждённому одному публичному IP из двух независимых источников и явному согласию; строгое назначение, 407, TLS/egress disagreement и duplicate IP блокируют. | `manual-routes-25.test.cjs`, `profile-region-24.test.cjs`, `profile-post-bind-22.test.cjs`, `hotfix3-flexible-profile.test.mjs`, `profile-route-ux-hotfix.test.mjs`. Серверные операции maintenance только локальный backend fixture с точными ID/consent/backup/rollback/flags, отдельно от клиента. Реальный VPS и разрешённые аккаунты не проверены здесь. |
| CLI cache / Download Center | Любая текущая версия знает только точные доверенные sibling roots; same executable пакет доступен двум профилям, без повторного download. Passive inventory — только «файл найден» (не доказательство происхождения/входа); unmanaged/tampered/hardlink/unknown path отказ до исполнения. Отдельные auth homes, отсутствие API token leakage, pin всех sidecars. | Два новых RED → GREEN tests, mock `probe` с отдельными env, реальный отказ layout/hardlink до auth. На Windows `codex-profiles-22.test.cjs`, `codex-runtime-provenance-22.test.cjs`; реальный pinned CLI optional fixture с пустыми homes, проверка 45 файлов, сеть/провайдер выключены. Не загружать 173 MB для чисто синтетического теста. |
| Компактный ↔ широкий | Открытый медиарезультат/файловое дерево/левый rail, unsaved draft, тот же чат, 360→1280→360, отдельные переходы через компактное окно и native drawer; восстановить dock, ширину, hit-test кнопки закрытия, no overflow, no event theft. | `preview-25-electron.cjs` через `QA25=preview` в source и точном ASAR: прежний 2.5 Preview1 37/37, **2.6 не подтверждён** до фактического прогона. Linux Node не даёт доказательства геометрии/декодирования renderer. |
| Медиа / контракт результата | MP4/WebM concurrent seek и Range, полный decode, scoped grant и revoke при смене чата/проекта; auto-open только после подтверждённого terminal/evidence, никогда не чужой фон/старый grant; manual preview после отмены. | Новая независимая two-profile media/range/drafts регрессия PASS; `site-preview-25.test.cjs`, `media-preview.test.cjs` и `preview-25-media.cjs` транспорта. Electron `result-preview-scope-electron.cjs` и `preview-25-electron.cjs`; result lane tests отдельно. Ручной playback/geometry требуется в source + packed. |
| Параллельные задачи | Два разных checkout + грязный оригинал + другой проект, отдельные chat/turn/root, invalid owner/overlap, scoped approve/steer/stop, restart без replay; независимый terminal resize/write/stop. | `qa-26-parallel-node.cjs` PASS; `chat-activity`, `windsurf-24`, `worktree-service`, `worktree-view`. Windows `parallel-25-electron.cjs` Node + Electron source/packed, два native terminal sessions; реальный authorized provider отдельно. |
| Scheduler / quota | Одинаковые ID jobs в разных profile scopes, одно подтверждённое исполнение, durable claim, crash → uncertain без отправки, weekly exhaustion/identity change/network/reset, stop/cancel/queue. | `qa-26-cross-release.test.cjs`, `scheduled.cjs`, `command-schedule.test.cjs`, `recovery-explanation.test.cjs`, lane C telemetry tests. Парашют в 2.5 частичный, полный persistent Goal/очередь — 2.7. Не считать общий лимит расходом конкретной задачи. |
| Поставка | Чистая установка/обновление 2.5→2.6, запуск и выход/смена ключа, сохранение обоих профилей; старые версии/ярлыки и совместимое userData без потери данных, exact installer manifest/ASAR/file-version/hash, uninstall не уничтожает данные. | `qa-26-package.test.cjs` статически проверяет замыкание локальных `require` по build.files; динамические вызовы/упаковка отдельно. Windows чистая VM / тестовый контур. Прежняя упаковка 2.5 не подтверждает 2.6. Старые EXE сохраняются; не публиковать/не устанавливать автоматически. |

## Команды синтетической проверки

Из корня отдельного checkout, без живых аккаунтов. Cloud on Linux: пропустить Windows-only provenance suite, не маскировать его ожидаемые platform failures.

```bash
node --test --test-concurrency=1 --test-reporter=spec tests/qa-26-cross-release.test.cjs
node --test --test-concurrency=1 --test-reporter=spec tests/qa-26-package.test.cjs
node tests/qa-26-parallel-node.cjs
node --test --test-concurrency=1 --test-reporter=spec \
  tests/working-profiles.test.cjs tests/working-profiles-entitlement.test.cjs \
  tests/new-profile-onboarding.test.cjs tests/manual-routes-25.test.cjs \
  tests/profile-region-24.test.cjs tests/profile-post-bind-22.test.cjs \
  tests/download-center.cjs tests/compact-codex-reset.test.mjs \
  tests/site-preview-25.test.cjs tests/media-preview.test.cjs \
  tests/chat-activity.test.cjs tests/windsurf-24.test.cjs tests/worktree-view.test.cjs tests/worktree-service.test.cjs \
  tests/scheduled.cjs tests/command-schedule.test.cjs tests/recovery-explanation.test.cjs
```

Дополнительный автономный Chromium smoke после `npm run ui` на той же ревизии (Python Playwright + локальный Chromium, никакой сети):

```bash
python -B tests/qa-26-renderer-browser.py "$PWD" --chromium /tmp/chromium
```

При необходимости независимое медиа-прогон в новом checkout, с установленным FFmpeg (только синтетические fixture files, не добавлять в Git):

```bash
mkdir -p qa/preview25
ffmpeg -f lavfi -i testsrc2=s=480x270:r=20:d=5 -f lavfi -i anullsrc=r=44100:cl=stereo -shortest -c:v libx264 -movflags +faststart -c:a aac qa/preview25/test.mp4
ffmpeg -i qa/preview25/test.mp4 -vf hue=h=90 -c:v libvpx -speed 8 -c:a libopus qa/preview25/test.webm
node tests/preview-25-media.cjs
for ext in mp4 webm; do cmp qa/preview25/test.$ext qa/preview25/ranges.$ext && ffmpeg -xerror -ss 1.75 -i qa/preview25/ranges.$ext -f null - || exit 1; done
```

На отдельной Windows VM с зависимостями из lock-файла, только synthetic test profile, без пользовательского userData:

```powershell
node --test --test-concurrency=1 tests/codex-profiles-22.test.cjs tests/codex-runtime-provenance-22.test.cjs tests/qa-26-cross-release.test.cjs
node tests/parallel-25-electron.cjs
.\node_modules\electron\dist\electron.exe tests\parallel-25-electron.cjs
.\node_modules\electron\dist\electron.exe tests\result-preview-scope-electron.cjs
$env:QA25='preview'
.\node_modules\electron\dist\electron.exe tests\workshops-22-maya-electron.cjs
$env:CHECK_ASAR='1'
.\node_modules\electron\dist\electron.exe tests\workshops-22-maya-electron.cjs
.\node_modules\electron\dist\electron.exe tests\parallel-25-electron.cjs
Remove-Item Env:QA25,Env:CHECK_ASAR -ErrorAction SilentlyContinue
```

Для новой release candidate сборки использовать согласованное output name и точный ASAR, записать SHA, версии PE, команды и результаты, не применять старый `verify-preview-24.cjs` без проверки его version expectations. В native gate проверить настоящие действия (не только наличие DOM) на dark/light, 360/1280, длинные русские строки, клавиатуру/Escape, Media play/seek/stop. Не использовать реальные provider login, ключи или токены; для live E2E нужен отдельный разрешённый тестовый контур.

## Критерий сдачи

На конкретном интегрированном SHA: новые regression tests + lane-specific tests без неожиданных FAIL; native source/packed и чистая установка подтверждены отдельно; никакого silent profile/pin/auth migration, внешней публикации или подозрительного обхода защит. Непроверенные native/real-account/server пункты перечислить как открытые, не как PASS. Дорожная карта 2.6.x и 2.7 не считается выполненной только на основании текущего QA.
