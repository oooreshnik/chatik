# Чатик 2.6.0-preview.1 · интеграция и фактическая приёмка

## Происхождение

- База: публичный PR #6, maya/chatik-2.5-preview2-region-advisory, точный 77de5b0e1c91e383472ba0071707b7f1ef38bf87, проверенный и опубликованный релиз 2.5 Preview 2.
- Foundation: 56d9e5c35ea59c2f7ef9d512e024bbf08ce99a21.
- A · админский backend pack: 8cc49d24084d059c61ae7169ff879a47e412b323.
- B · проекты / GitHub / результаты / Preview: c6c05440185703ce386d3596a2dfb3813ae5c88c.
- C · задачи / usage / scheduler / диагностика: bc03608e745864cb216288192078cefa0616673b.
- Точная заморозка для сборки и native QA: 2525e211cdcbfc9577382471dcfec25b69755581, tree 7eeff6e4853a3d2d669815dae207807d3b469d14 (после QA-only коммита).
- Дополнительная проверка зависимостей: 381f613b40874be726b424b73ca421224e41d9ef; только два QA-файла, без изменений runtime.
- В общей точке ui.mjs объединены карточка фактического расхода C и проверяемые условия checkpoint-предупреждения B; workspace auto-merge без конфликтов. Сборка не использует непроверенную копию или несогласованный merge с main. Все новые коммиты используют публичную noreply-идентичность.

## Реализовано в кандидате

- Совместимый upgrade: [UPGRADE-2.6.md](UPGRADE-2.6.md). Обычная линия данных и appId 2.5 сохранены, другой версионный EXE, закрытие окон предыдущей версии до перехода, новый marker/receipt без копирования credential-файлов. Уточнена явная обработка занятого старого маршрута; архивирование не освобождает серверный маршрут, из мастера можно вернуться к существующему профилю, восстановить/открыть его без новой привязки. Предупреждение GeoIP сохраняется в утверждённом preview лишь после dual-source public-IP proof. Повторное использование проверенного CLI из точных известных 2.4/2.5 корней.
- A: отдельный **недеплоенный** [server-routes-26](../server-routes-26/README.md) (maintenance capabilities, админская проверка, release preview/commit, срок, точное подтверждение, запись, контролируемый rollback; существующие клиентские list/offer/bind и обязательная проверка сохранены). Старый endpoint и присвоение корректно обрабатываются, первичный маршрут неизменен. Функции обслуживания выключены по умолчанию. Рабочий VPS не изменён этим PR.
- B: GitHub scope текущего проекта, явная организация файлов/адресов артефактов, изолированное представление результата и безопасный Preview-selected text → новый черновик, проверяемая карточка результата/селективное автооткрытие, корректные stale-token/changed-root границы, условное checkpoint-предупреждение, сохранение контекста и 360px.
- C: использование только наблюдаемых метрик, длительность/лимиты и причины прерывания, live status и диагностика, устойчивые расписания и receipt без повторной отправки, ожидание подтверждённого актуального аккаунта и reset. Сворачиваемые технические детали, безопасный Tab focus при тикающем countdown. Очередь при неопределённом исходе не повторяет заявку автоматически.

## Проверки до Windows-сборки

- Foundation: 6/6 новых upgrade, 43/43 целевых переносимых проверок. Уже два закреплённых профиля, обе привязки без пересоздания, история/registry/auth fixtures побайтно неизменны, отказ подмены маршрута. Реальный офлайн Chromium после сборки компонентов: recovery CTA 360/980 PASS, 0 page errors, 0 внешних запросов; отмена собственного черновика → список → восстановление/открытие точного ID, архивирование без release. Windows Electron fixture подготовлен.
- A: точный backend offline apply-check и 11/11 прежних + 10/10 новых API smoke/regression PASS. Независимый повтор на отдельной synthetic SQLite/FastAPI копии: 11+10 PASS. Реальный Chromium admin 1170/360 PASS. Синтетический интегрированный Node → Python bridge обычной ручной привязки и занятый старый слот → точное admin release → тот же черновик/list/select/bind → cold secondary → retired old denied; первичный маршрут неизменен. Без live deploy.
- B: 55/55 Node + 2/2 presenter PASS; реальный work:call fixture PASS. Дополнительно настоящий offline Chromium 5/5 PASS: stale result read не меняет editor/layout; quote из Preview пишет выбранный текст/источник в существующий draft; WebM hash forwarded и stale token закрыт; карточка clickable; 360px. Внешних запросов 0.
- C: 23/23 Node PASS, действительная Chromium UI 24/24 (12 на 360 и 12 на 1280) PASS. Проверены контекст расписания, время/сброс квоты, самостоятельные receipt, фокус/сворачивание, фактические данные; без реального провайдера.
- Независимая точная интегрированная проверка 2525e21: 133 теста, **124 PASS, 0 FAIL, 9 SKIP** условных платформенных/нативных. Production work:call synthetic fixture PASS: 3 реальных отдельных Git + 1 другой проект, scoped approvals/steer/stop/restart. Preview media range: 25 MP4, 16 WebM; восстановление/декодирование тестовых файлов. Это не реальный provider/PTY. Allowlist closure: **228** локальных require-рёбер, 1/1 PASS, turn-usage.js и release-contract.js включены.
- Независимая реальная Chromium проверка exact 2525e21 после полного UI bundle: 15/15 PASS, actual DOM restore file tree, 360↔1280, Escape, collapsed rail и paired divider, сохранены точные chat/draft/file. Синтетический мост, не реальный провайдер; сеть не использовалась.
- Расширенный полный Linux test-run замороженной 2525e21: **339 = 321 PASS / 5 FAIL / 13 SKIP**. Точно тот же test-run неизменной базы 2.5: **311 = 293 PASS / 5 FAIL / 13 SKIP**, все пять неудач совпали по названиям: два Windows-only CLI provenance (missing вместо untrusted/unsafe), provider inventory Windows fixture, Windows DPAPI profile-command-broker, локальный Unix pipe EPERM в sandbox. Таким образом 28 новых passing tests, без новых failing cases на данном Linux стенде. Это не Windows-отчёт и не результат полного зелёного набора.
- Полный UI bundle из exact lock deps: npm ci --ignore-scripts (root + две существующие вложенные package-lock), npm run ui PASS. JS SHA-256 a04bac98f76bd194ffaa72d7d858844693add85dec1c7318650ba7b72a4b2e7f, CSS SHA-256 b88da5bed0d6af83fa62c471d59bd7c4240eb92616d9795ad4ed56608310db7d; generated файлы не входят в Git diff. Version contract true.

## Windows-сборка и нативная проверка

Точный checkout 2525e211cdcbfc9577382471dcfec25b69755581 / tree 7eeff6e4853a3d2d669815dae207807d3b469d14. Сборка Win x64 отдельно от 2.5. Версионный установщик release-260-preview1/Chatik-Preview-2.6.0-1.exe — **84 321 015 байт**, SHA-256 074a6d46fcbeef47ebdd64594d015a7543b39036a82f58ead2fc653c2af186bd. ASAR SHA-256 e916ebea9df0e370e1604921506cc942b1108a21b80c3a6e74a5c5f8caae7c52, 12 551 404 байта. PE ProductVersion 2.6.0-preview.1 / FileVersion 2.6.0.1.

- **6/6 NSIS payload binaries, 163/163 ASAR source comparisons**, 359 tracked runtime input snapshot entries unchanged; Windows UI bundle hashes exactly совпали с cloud, 27/27 PTY resources hash match pinned node-pty. Установщик 2.5 не заменён и не установлен.
- Аудит exact ASAR: 327 текстовых записей и 3 loose JS, нет совпадений реальных ключей/паролей/credential URLs/приватных локальных путей/email. config.json содержит только backendUrl (HTTPS string) и displayVersion. SHA-256 записан, stable updater manifest latest.yml не генерировался (--publish never); это не подписанное автоматическое обновление.
- До изменения только тестовой оснастки: Windows frozen target 35 = **32 PASS, 1 ENV FAIL, 2 optional SKIP**. Два prior Linux-only CLI provenance FAIL теперь PASS в Windows, все 7 independent cross-release tests PASS. Единственное ENV FAIL — создание symbolic link в fixture без Windows-привилегии, до вызова receipt code. Тест-only 649bf77 отдельно проверяет hardlink/corrupt/fresh (обязательные) и отдельный Windows EPERM/EACCES conditional skip для symlink creation; Linux повтор 7/7 upgrade PASS, 15/15 release/package/cross-release PASS. Runtime не изменился. После этого требуется отдельный нативный test-only rerun, не новая сборка.
- Два уже закреплённых профиля: exact packed helper, реальные независимые Electron process locks, оба synthetic bound ID, байтово неизменные старые данные — PASS exit 0.
- Exact packed ASAR QA24=regions: **5/5 PASS, exit 0**. Явное предупреждение для primary с наблюдением NL без замены назначения DE; отдельное подтверждение secondary, создание при валидном dual-proof, обычный чат. В Preview 2.5 последний этап packed-стенда завершался timeout; этот факт нового synthetic прогона подтверждён отдельно.

- Native occupied-slot recovery component source fixture **PASS exit 0** (реальный Electron, 360/980 hit-tested pointer clicks; архив не освобождает серверный маршрут, cancel→restore/open exact old profile, никаких create/bind). Это source renderer component, не full packed app; exact packed route semantics подтверждены 5/5 выше.
- Exact integrated scheduler Chromium fixture повторно 24/24 PASS, 12 на 360 и 12 на 1280, loopback secure-context allowlist, 0 JS page errors/внешней сети.

- Native exact ASAR media: все 37/37 исходных assertions PASS (две media, временные grants, защита, narrow/wide restore). Дополнительная B-оснастка прошла первые 3 проверки, затем была остановлена запретом script injection в намеренно script-free srcdoc (wrapper exit1). Дополнительный B-only повтор ещё не завершён: не считать полный B packed PASS. Runtime не изменён.

## Открытые проверки

- Дополнительный B-only packed повтор, повтор Windows-only receipt fixture при доступности и сохранение действующих профилей при реальном in-place установке/удалении/откате ещё требуют отдельных результатов. Реальные лицензии, аккаунты и оплачиваемые запросы не выполнялись и не требуются для synthetic fixtures. Не считать полный пользовательский апгрейд проверенным только по наличию EXE.
- Отдельное развёртывание backend maintenance pack, read-only проверка фактической версии, backup/rollback, согласованные flags и проверка на staging — не входят в загрузку клиентского PR.
- UX polish 2.6.1: переместить CTA «Открыть существующие профили» выше первого fold на самом узком мастер-экране; сейчас оно доступно через прокрутку и прошло реальный 360px hit-test. 2.6.1 и 2.6.2 остаются отдельными задачами, не считать все 32 roadmap-записи завершёнными.
- P2: если локальная очередь содержит 32 неподтверждённых receipt, новый submit блокируется fail-closed; автоматической очистки и повторной отправки нет. Позднее необходима явно авторизованная read-only reconciliation saved/absent/pending для непротиворечивого разбора. Не открывать новый API в замороженной сборке.
