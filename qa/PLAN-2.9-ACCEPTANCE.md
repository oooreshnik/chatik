# План приёмки и UX · Chatik 2.9 (DEV)

**База:** чистый worktree `feature/chatik-2.9-orchestrator` от `89d1c50` (2.8.2 Preview 1). 2.9 здесь — название разработки, не готовый дистрибутив. Build identity 2.8.2 на первом checkpoint не меняется.
**Статус:** план и проверяемые контракты; новые проверки ещё не исполнены. Не засчитывать предложенный сценарий, read-only аудит исходников или unit fixture как доказательство работы реального устройства/аккаунта.
**Граница:** не изменять установленные 2.8.2, рабочий Dot Bridge, V9 на Plus2, реальные аккаунты/профили/сервер. Для новых работ — только отдельные checkout, синтетические данные и временные директории; без реальных токенов, секретов, прокси и голосового материала. Все будущие физические тесты V10/StickS3 — отдельная фаза после появления железа и разрешения.

## 1. UX-контракт

### Командный центр 2.9 (не новый конкурирующий диспетчер)

Продолжать существующую цепочку `ui.mjs` → `renderer/command-center.mjs` → `command-dispatcher.mjs`, `command-timeline.mjs` и notification center. Сейчас там есть профиль, auth/provider/model, наблюдение и шкалы квот, активные задачи, межпрофильные разрешения, выбор проекта/чата, очередь черновиков и квитанции. Сохранить их. Renderer-очередь **не** источник истины о durable task pool.

- Вверху — CTA «Голос / Чатик», строка активности «ожидает / готов / слушает / предложение», доступность, время последнего достоверного наблюдения. При выключенной локальной/разрешённой функциональности показать причину, а не нерабочий CTA.
- Рядом/ниже — карточки **всех разрешённых** профилей с коротким alias, выбранной моделью, состоянием авторизации/связи, доступными процентами и абсолютным reset пятичасового/недельного окна. Получать данные штатным способом каждого аккаунта, не объединять расход разных аккаунтов и не выдумывать окна. Для устаревших/неизвестных значений показать «нет данных»/время измерения, не ставить 0% или 100%.
- Единый пул задач: ID, профиль → проект → чат → попытка/turn, приоритет, видимое состояние, причина блокировки, подтверждённый этап, последнее обновление. Источник правдивого статуса — main и scoped receipt, не UI. Различить черновик, очередь, выполнение, ожидание разрешения/квоты, паузу, проверку, подтверждённое завершение, ошибку и неопределённый исход. Технические состояния можно сгруппировать в короткие пользовательские статусы; точное значение оставить в деталях.
- «Пауза очереди» запрещает **новые** запуски, не скрывает и не прерывает работающие; «Продолжить» повторно проверяет разрешения/профиль/проект/квоту; «Остановить задачу» — только выбор точного scoped active turn и штатное подтверждение. Отмена черновика не равна отмене работающего процесса. Не объявлять автоисполнение, если добавлена только модель данных или экран.
- Голос формирует обозримое предложение с целевым профилем, проектом, чатом, моделью, доступом, конкретным промптом. Явное подтверждение по существующему контракту; отсутствие полномочий, изменение scope и stale → stop/deny, не попытка другого аккаунта. Не расширять существующие voice auto-confirm grants.
- Кнопка результата появляется только при авторитетной проверке `result:resolve`, точном scope и доступном artifact/result marker; повторное открытие снова проверяет актуальность. Видимое evidence: принятая квитанция, проверенный артефакт, ID запуска, время и статус. Предположительный результат — «требует проверки», не «готово». Журнал событий и пользовательские данные не отправлять устройству сверх разрешённого минимума.
- Широкое окно: карточки профилей/квоты сверху, пул задач и детали/предложение ниже или справа; узкое (360 px) — одна колонка, фильтры с переносом, sticky controls без перекрытия. Сохранить активную кнопку/фокус при polling, клавиатура Tab/Enter/Escape, role/status и accessible names, светлая/тёмная темы, контраст, reduced-motion. Не создавать неподтверждённое «живое» движение.

### Settings → «Устройства» (M5)

Встроить отдельный tab в существующий Settings (Role tab/tabpanel, `data-settings-tab="devices"`, `data-settings-page="devices"`, `showSettingsPage` в ui.mjs); выделенный pane `settingsDevicesPane`. **Не переиспользовать существующие** `#devices` (счётчик лицензированных ПК), `#devicePanel` / `#codexDevice` (вход Codex по коду устройства). Не смешивать настройки лицензии и аксессуара.

- Блок «Chatik Bridge» (опциональный компонент): не установлен / доступен для установки / устанавливается / готов / остановлен / ошибка / версия несовместима. Показывать версию и состояние по проверенному источнику. Установка/запуск/обновление/отключение — явно выбранное действие и проверенный пакет; неизвестный файл, невалидный путь/подпись/хеш, отмена или ошибка не должны считаться установленным компонентом. На pure checkpoint кнопки реального исполнения отсутствуют или честно недоступны; не обещать работающий bridge по mock UI. Существующий Dot Bridge не обновлять, не удалять, не изменять его настройки, процесс, автозапуск, ключи или transport.
- Блок устройства: идентифицированная модель PLUS2 / StickS3, версия firmware, поддержка возможностей, связь/свежесть, активный режим Dot или Chatik. Отдельно видимый статус паринга **каждого режима** (без вывода секретов). «Подключить к Чатику» запускает только scoped Chatik pairing; кнопки/инструкция «На M5 выберите режим Chatik» не подтверждают смену режима за пользователя. Dot mode не захватывать. V9/Dot-only и неподдерживаемый firmware честно обозначить как несовместимый для нового Chatik pairing; не подменять Dot новым bridge. Возможности PLUS2/S3 определяются реальным negotiation/firmware, не названиями платы.
- Отмена/ошибка/таймаут pairing — без сохранения частичной или чужой привязки; повторно подтверждать код/согласие по официальному локальному механизму. Показать безопасный идентификатор устройства (alias/маскированный ID) и причину отказа. «Забыть Чатик» удаляет только Chatik pairing; Dot остаётся; «Остановить Chatik Bridge» только этот компонент. Нет автоматического удаления старой связи.
- Модель состояний связи: absent, unpaired, pairing, paired-offline, authenticating/connecting, connected, stale, incompatible, rejected/error, switching; состояние CONNECTED требует подтверждения **Chatik mode + этого устройства + действующей Chatik привязки**, не просто открытого сокета. После переключения Dot↔Chatik сразу инвалидировать прежние данные и late events. ОДИН активный mode/device session; два независимых паринга могут храниться одновременно, но не два управляющих режима одновременно. Переключение — явное действие на устройстве, атомарное/с отказом безопасным, без автоматического восстановления команды другого режима.
- Показать статус диагностического read-only payload: время последнего snapshot/ACK, ограниченные метаданные профилей/квот/активной задачи. Звуковое уведомление восстановления квоты только после подтверждения провайдером и dedup; ошибка или наступление предполагаемого reset без данных — не повод для сигнала.
- Отдельная запись в Settings / Устройства: «V10 (план) — переключатель Dot/Chatik, сейчас Dot V9 остаётся рабочей версией». Не начинать прошивку или менять существующий Bridge в рамках первого desktop checkpoint.

## 2. Acceptance matrix (проверяемые сценарии)

Обозначения: **P0** блокирует соответствующий этап; **P1** обязательный UX/устойчивость; **U** deterministic unit/pure, **I** isolated main/preload/provider boundary, **E** real synthetic Electron source/pack, **B** build + migration VM, **H** physical hardware. Все новые строки пока NOT RUN; при отчёте указать точный commit, команду, pass/fail/skip и артефакт либо причину непроверенного.

| ID / уровень | Действие / fixture | Проверяемый критерий |
|---|---|---|
| O01 P0 U | Два разрешённых профиля, одинаковые локальные chat/project/turn ID с разным profile ID | Снимки и задания различаются полным scope; никакого смешения, секретов и файлов другого профиля. |
| O02 P0 U | Пустые, неточные, malformed, архивный/закрытый профиль/чат; stale или позднее событие старого account epoch | Недоступность правдиво показана; никакого dispatch, нельзя выдать 0 задач как достоверное при неизвестном списке. |
| O03 P0 U/I | Добавление durable task с idempotency key, повтор той же команды и повтор запуска | Одна запись/одна попытка; повтор только проверяет квитанцию, не вызывает внешний запуск. Смена данных при том же ключе отклоняется. |
| O04 P0 U/I | Черновик → подтверждённое поручение → claim → реальная scoped квитанция → проверка результата | Допустимые переходы, monotonically ordered revisions/receipts, binding profile/project/chat/turn/attempt; «готово» исключительно после действительной проверки. |
| O05 P0 U/I | Опоздавшая квитанция с другим turn/profile/account, дубль или нарушение порядка | Игнорировать/маркировать неопределённость, никогда не отмечать другую задачу завершённой. |
| O06 P0 I | Потеря сети/процесс закрыт после передачи задачи, restart с незавершённым claim | Неопределённый исход не перезапускается автоматически; reconciliation по сохранённому scope и доказательствам. |
| O07 P0 I/E | Пауза очереди при двух активных задачах; продолжение | Работающие не прерваны, новые не запускаются; возобновление лишь при действующих полномочиях. Точная остановка одного turn не затрагивает второй. |
| O08 P0 I/E | Голосовое предложение, устаревший scope, отмена, отзыв grant, попытка read→write | Видимое предложение, одноразовое подтверждение; отказ/отзыв/истечение → zero external commands. Никакого расширения authority или обхода текущей политики. |
| O09 P0 I | Непроверенный/отсутствующий результат или заменённый файл, попытка открыть результат другой области | Нет ложной кнопки/результата; отказ безопасен, scoped proof заново проверяется. |
| O10 P1 E | Реальная цепочка Settings/dispatcher/UI через preload, переключение профилей/фильтров/проектов | Понятная навигация, правильные актуальные label/ID, сохранена доступность существующих функций, нет ghost click/stale action. |
| O11 P1 E | 360/1280, светлая/тёмная, reduced motion, клавиатура/фокус в polling, длинные русские подписи | Нет обрезанных CTA/горизонтального overflow; читаемые статусы, Tab/Enter/Escape, правильные ARIA/disabled. |
| Q01 P0 U/I | Два профиля с разными 5h/week окнами, действительные timestamp/reset | Правильное процентное значение и reset каждого; отсутствие окна — unknown, не вычислять/переименовывать произвольно. |
| Q02 P0 U/I | Частичный ответ, ошибка read, старое событие, logout/profile switch, несогласованный account ID | Неизвестный/устаревший snapshot; старый аккаунт не становится свежим, никакого quota-driven запуска. |
| Q03 P0 U/I | Timezone (МСК/местное, переход через полночь), промах часов, дублирующий snapshot | Хранить абсолютные часы, корректно отображать local time; dedup по account/window/real reset; clock prediction не выдаётся за факт восстановления. |
| Q04 P0 U/I | Достигнут предполагаемый reset, сервер не подал новые данные | «Ожидаем подтверждение»/stale, не 100%, без сигнала. Восстановление только по новому проверенному факту. |
| Q05 P0 U/I | Реальное подтверждённое новое окно/пополнение квоты | Один event для одного аккаунта/окна/сброса; падение остатка, частичный ответ и дубль не делают ложный alert. Пара независимых профилей — независимые events. |
| D01 P0 U/E | Settings → Devices, остальные tabs, auth/device-code, license-device count | Уникальные IDs, scoped view; текущие auth/setup UI и лицензия не ломаются; недоступные действия честно disabled, pure prototype не запускает процессы. |
| D02 P0 U/I | Нет Chatik Bridge, mock installer, хеш/версия неверны, запуск отменён | Статус accurate: absent/available/error; нет процесса либо UI pending→error; не считать установленным без подтверждения. |
| D03 P0 I/B | Установить/удалить/остановить Chatik Bridge при работающем Dot Bridge | Только scoped Chatik компонент меняется; Dot executable/config hashes, пути, автозапуск, running status и профиль pairings неизменны. Синтетический firewall/network fixture, не изменять настоящий Dot. |
| D04 P0 U/I | Устройства PLUS2/S3/V9/неизвестная модель; negotiation отсутствует/firmware incompatible | Только подтверждённые возможности; V9/Dot-only не предлагается как Chatik-ready. Понятное состояние mismatch, без попытки обновить реальное firmware. |
| D05 P0 U/I | Pairing Chatik: wrong/expired code, cancel, repeated reply, same-device duplicate, чужой device | Reject безопасно, сохранилась прежняя привязка, нет утечки/дублирования/частичного состояния; успешен только точный подтверждённый handshake. |
| D06 P0 U/I | Храним Dot и Chatik pairing для одного device, переключение mode | Независимые namespace/secrets/state: строго один active mode; незавершённый переключатель → безопасное состояние, не одновременно два. Pairing A не принимается режимом B. |
| D07 P0 U/I | Активен Dot, пытаемся начать Chatik connection; затем активен Chatik, приходят старые Dot-события или stale Chatik auth | Не захватывать управление в Dot; mode/epoch/nonce строгие. Late events из неактивного режима не меняют никакой visible state и не запускают действия. |
| D08 P0 U/I | «Забыть Чатик», отменить pairing, перезапустить bridge | Только Chatik pairing удалён/сохранён по сценарию; Dot pairing untouched; reconnect требует действующего Chatik binding. |
| D09 P0 I | R→D/error для одного task_id, потеря ACK, дубль/reorder stale revision, переподключение | Единая карточка задачи обновляется idempotently; очередь не превращается в спам; восстановление snapshot без дублирования task/Inbox. |
| D10 P0 I | Переход сети offline→online, outdated snapshot, неверная версия/неизвестная capability | Честные offline/stale/incompatible и ограниченный retry/backoff; не накапливать устаревший backlog. Reconnect только текущий режим/аккаунт. |
| D11 P0 I | Запись/старт PTT, idle/offline/control channel busy во время outbound events (mock) | Аудиопуть не блокируется и не изменяется; ограниченные очереди, временно unavailable/queued/delivered различаются; no false delivery. |
| D12 P0 I | Содержимое snapshot/status/diagnostics от bridges и ошибок | Только разрешённое alias/status/percent/reset/timestamps/opaque IDs; нет credential, raw account ID, полного промпта, токенов, proxy, абсолютного пути или истории чата. |
| D13 P1 E | 360/1280, themes, accessibility, disconnect/pairing/timeout/unknown | Ясное действие/undo, disabled reasons, без overflow; отсутствует неподтверждённый статус и автоматические destructive операции. |
| D14 P0 H | Реальный PLUS2 V10 и S3 V10 — раздельные прогоны только после аппаратного допуска | Dot V9 baseline независимо подтверждён; два паринга, mode switch, one active, re-pair, reboot/reconnect, stale/failure; версионированный протокол совместим или честно несовместим. |
| D15 P0 H | 15+ минут push статусов/квот/переподключений с PTT и реальной записью в каждом режиме | Нет новых обрывов/потери/дублированного уведомления; A/PTT, микрофон, USB/Wi-Fi и настройки сохраняются; физический baseline повторить. Это будущая проверка, не текущий checkpoint. |
| R01 P0 U/I/E | 2.8.2 subscription re-entry: тот же/другой ключ, sealed state, genuine binding, отказ 407/TLS/route pin | Сохранены профили, auth, история; нет direct fallback, копирования encrypted state, подмены подписки, расширения server policy. |
| R02 P0 U/I/E | DEV GeoIP advisory (точная разрешённая версия), strict/manual/flexible/разные dual-source IP и server rejection | Preview warning не ложная verification; production strict. GeoIP не отменяет реальные route proof, entitlement, auth и проверки сервера. |
| R03 P0 U/I/E/B | Два synthetic профиля, разные credential homes/history, upgrade/old peer process active, reset, logout | Preview2.5 lineage сохранена; original profiles не смешаны/не удалены; mixed-release guard и root locks. |
| R04 P0 B | Offline build closure, generated UI/ASAR, exact source + artifacts | Новый main filename внесён в package allowlist; собранный UI соответствует source; SHA256/installer version/build identity/unsigned статус прозрачны; результаты старого 2.8.2 не перезаписаны. |
| R05 P0 B | Отдельная чистая Windows VM: fresh install, upgrade from verified 2.8.2, rollback/uninstall with synthetic records | Реально пройден native install/uninstall/launch, не трогаем установленную рабочую систему; rollback не разрушает пользовательские данные; авторизованные тест-профили/route fixtures. Не выдавать static unpack за тест VM. |

## 3. Контрольные точки и QA-команды (предложение)

### C0 — первый additive dev checkpoint

- Зафиксировать точный baseline и diff. Pure modules/snapshot + unit fixtures для O01–O06, Q01–Q05, D01/D04–D12 по доступному объёму. Не включать реальный installer/transport/firmware, внешние действия и фоновые процессы. Если добавлен лишь overview, явно обозначить read-only/прототип, а не «диспетчер работает». Build version остаётся 2.8.2 в DEV branch.
- Целевые unit тесты существующего контракта (запускать только проверенные synthetic suites): `node --test --test-concurrency=1 tests/orchestrator.test.cjs tests/profile-command-receiver.test.cjs tests/command-center.test.cjs tests/command-schedule.test.cjs tests/planner.test.cjs tests/voice-harness.test.cjs tests/quota-refresh.test.cjs tests/parachute-goal-27.test.cjs tests/result-contract.test.cjs tests/qa-26-package.test.cjs`. Дополнить `profile-command-broker.test.cjs`, `profile-local-dispatcher.test.cjs`, `voice-dispatcher.test.cjs`, `subagent-harness.test.cjs`, `runtime-capabilities-27.test.cjs`, `task-quota-view.test.cjs` и явно перечисленными новыми тестами 2.9. Проверить команды среды, материалы и пути перед запуском. Это не утверждение PASS.
- Existing app entry points: `main/workspace.js` handles `command-center:control-*`, `command-center:schedule-*`, `result:resolve`; `main/planner.js` persists scoped attempts; `main/task-goals.js` persists goals/decisions with proofs; `main/command-center.js` journal of trusted events; `main/preload.js` existing work:call IPC. Сохранять текущие полномочия/auth/preflight. Не вызывать живые routes ради теста.
- На первом checkpoint только read-only Devices/overview и синтетический bridge/pairing reducer. Если приложение не может быть безопасно запущено в fixture, предоставить отдельный mock preview, указать что native UX не проверен.

### C1 — интеграция настоящего desktop UI и scoped planner

- Synthetic real Electron fixtures `tests/command-center20-ui-electron.cjs`, `tests/dispatcher-ui-electron.cjs` (изолированные UI), `tests/quota-live-workspace-electron.cjs` (setup/preload/workspace IPC), `tests/parallel-25-electron.cjs` (в source и отдельно verified ASAR), `tests/result-preview-scope-electron.cjs`, `tests/profile-recovery-26-electron.cjs`. Существующие fixtures отражают предыдущие версии, не заменяют новый end-to-end Devices/2.9. Новая fixture должна загружать **реальный renderer** через main/preload с synthetic providers; изоляция fake auth, временный userData/sessionData, запрет внешней сети, никаких installed app/real profile. Проверить реальные кнопки, не просто DOM nodes.
- Интеграционный сценарий: два профиля → exact project/chat → scoped предложение → явное подтверждение → receipt → очередь/пауза/продолжение → результат с доказательством → безопасное открытие; offline/profile change/expired receipt не исполняют повтор. Действительная quota state и обновление → один alert. Новый Devices pane: mock PLUS2/S3, mode state/readiness; отсутствие модуля и несовместимость — честные статусы.

### C2 — новый опциональный Chatik Bridge и protocol compatibility

- Только отдельный пакет/процесс и тестовый локальный transport; подтверждённые version/capabilities/параметры, независимое pairing (Dot Bridge untouched). Ввести тесты D02–D12 с fake device и mock ACK/reboot/timeouts; проверить доставку именно ACK, а не queued. UX pairing и disconnect работает только из допустимого scope. Сначала source-only tests; никаких изменений физических PLUS2 V9 или работающего Dot Bridge.
- Desktop can render offline; firmware work separate. Разработка V10 после согласования / получения S3 и с rollback. Документировать явное допущение о доступной версии API/протокола и совместимости.

### C3 — release candidate gate (отдельное решение, не сейчас)

- Повторить regression set из `qa/unit282.log` и `qa/HANDOFF-2.8.2.md`: 80 pass / 1 системный skip Windows symlink / 0 fail — **известный baseline**, не все существующие тесты. Обязательно `subscription-reentry-282.test.cjs`, `routes-22.test.cjs`, `manual-routes-25.test.cjs`, `profile-region-24.test.cjs`, `profile-post-bind-22.test.cjs`, `working-profiles.test.cjs`, `working-profiles-entitlement.test.cjs`, `release-upgrade-26.test.cjs`, `qa-26-cross-release.test.cjs`, `proxy-onboarding-check.test.mjs`, `new-profile-onboarding.test.cjs`, `pro-onboarding.test.cjs`, `runtime-capabilities-27.test.cjs`, `shell-28-electron.cjs`, `profile-28-electron.cjs`, `panels-28-electron.cjs`. Существующий `qa-26-packed-profile-locks.cjs` сейчас hardcodes 2.8.2/2.8.1: для будущего RC адаптировать к точному 2.9/2.8.2 с сохранением прежних проверок. Некоторые fixtures — helper scripts, запускать через соответствующий harness, а не как произвольный executable.
- При намеренной смене release identity согласовать `package.json`, `package-lock.json`, `config.displayVersion`, `main/release-contract.js:verifyBuildIdentity`, output/artifact/buildVersion, тесты. Сохранить APP_ID `com.nestdesk.desktop.preview25`, DATA_NAME/LINEAGE Preview 2.5, data receipts. Dev GeoIP whitelist только явно разрешённая точная версия; production strict, без обхода. Не менять имя release и не публиковать, пока владелец не подтвердил RC.
- `npm run ui` / packaging — только в отдельной ветке с собственными dependencies и output. `qa-26-package.test.cjs` — static closure; отдельно actual generated assets, ASAR/extracted manifest, SHA256, NSIS/PE identity, native VM migration/fresh install with synthetic data. Никакая build/fixture проверка не заменяет физические M5 tests D14–D15, 2.8.2 user acceptance и production-route testing. До реального доказательства честный статус «DEV prototype / не проверено».

## 4. Правило выпуска / evidence

В итоговом QA на каждом commit — таблица ID, run command, result, timestamp и ограничение. Отдельно перечислить: pure U, isolated I, Electron E, ASAR/VM B, real hardware H. Не смешивать counts или выдавать mock за аппаратный успех. Сохранять baseline 2.8.2 EXE и текущую работу на устройстве; не устанавливать 2.9, не заменять Dot Bridge и не прошивать V10 без отдельного допуска. Не публиковать секреты или installer из непроверенного checkout.

**Definition of Done первого checkpoint:** документация, аддитивные pure contracts/fixtures либо явно помеченный прототип, отсутствие изменений рабочего приложения/серверов/firmware, независимая проверка новых модулей, коммит фиксируется родительским агентом после интеграции. Не является релизом.


## 5. Независимое focused review первого C0

Read-only review новой ветки: проверены исходники `orchestrator-overview`, `task-pool-view`, `provider-quota` / `quota-observer-29`, `m5-task-projection` и новый overview renderer/integration. На синтетических объектах через `node -e`, без чтения пользовательских данных, отдельно воспроизведены и перепроверены три исправления:

- Прошедший reset в ещё технически свежем legacy snapshot ранее помечал окно как fresh. После исправления projection отдаёт state=stale и не передаёт неподтверждённые проценты в aggregate.
- Два одинаковых ID критерия в повреждённой completed goal ранее давали completion proof. После исправления status=unknown, proof=null, issue invalid-goal-criteria.
- Смена workspace A→B при одинаковых user/account ID и epoch ранее порождала ложное quota-restored. После исправления identity digest меняется и событие не создаётся.

Это три targeted synthetic checks, а не полный unit/IPC/UI/firmware QA. Остальные строки matrix остаются NOT RUN со стороны независимого QA; агент-интегратор отдельно ведёт фактические команды и их результаты. V9 wire R/D/E не передаёт queued/wait/cancel/unknown: никаких ложных R/D/E или искусственного heartbeat, ранее показанная карточка может протухать до TTL, мгновенное удаление/расширенные статусы — V10. Работоспособность физической интеграции не подтверждена.


## 6. 2.8.2 — межпрофильный канал: пользовательский regression 01.01.2027

**Наблюдение владельца (не подтверждено запуском QA):** второе окно открыто, проверяет Codex CLI, первое окно Командного центра показывает «Неизвестно». В карточке текущего профиля видны «Выбран», «Текущее окно», «Открыть чат», но не видна настройка межпрофильного канала.

### Проверенная причина по исходникам, без чтения live профилей

- `main/workspace.js:controlAvailable` требует существующую db, `activityShare.authorized()` (= `isPro` в `main/main.js`), `isAuthorized()`, `localTest()`, не Light и не room. `main/setup.js` localTest инициализируется/reset в false. Если какое-либо условие не выполняется, `command-center:control-config` и `command-center:control-targets` возвращают ошибку. Это режим/право, а не повод отключить проверку.
- `renderer/command-dispatcher.mjs:refresh` использует Promise.allSettled и оставляет permission=null при недоступности обоих endpoints. `drawPermission` скрывает allowPanel целиком, когда нет корректного permission или конфигурация недоступна. `accessRecovery.hidden` дополнительно всегда скрывает кнопку на выбранном текущем профиле. UX ведёт к тупику — надпись «включите исходящий канал ниже», но переключатель скрыт / не видно почему.
- `ui.mjs:profiles/commandCenterLocal` достоверно формирует live snapshot только для **своего** окна; чужое окно roster `running=true` — это факт окна/проверенного процесса, не факт готовности Codex или работы агента. `status(p,t)` при отсутствии scoped descriptor возвращает unknown.
- `main/profile-command-broker.js` работает с отдельной конфигурацией каждого профиля. `config().enabled` (явный выбор) не равен `available` (готовый режим, identity proof, активный процесс, secure transport). `targets()` отдаёт только валидный receiver descriptor, в который **receiver явно включил source Profile ID**. Совместное открытие окон, наличие лицензии, авторизация Codex и локальный режим сами по себе не предоставляют это разрешение. Descriptor подписан, шифрован, ограничен возрастом FRESH=20 000 ms; исчезновение/просрочка дескриптора не доказывают конкретной причины (возможны окно закрыто, нет разрешения, проверка identity, auth/route, stale/ошибка). Poll cadence 2.5 s, proof refresh throttled 15 s и не запускается во время работы/занятости. Не пытаться получать личные данные или обходить peer gate, чтобы диагностировать точнее.
- Existing renderer stale threshold 45 s **не заменяет** broker FRESH=20 s; выполнение должно использовать авторитетный текущий descriptor и preflight, а UI не держит устаревшие активные действия. Cross-profile статистическая opt-in сводка тоже не равна authority команд.

### UX исправления, не меняющие права

1. Всегда обнаружим собственную секцию «Межпрофильный канал» (например, отдельный CTA в карточке текущего профиля, переход к секции). Если управление не разрешено, показывать точную причину там, где она **авторитетно** известна текущему окну: «Требуется подключённый режим Codex / Pro / вход / локальный рабочий режим» или «Не удалось проверить настройки — обновите». Не скрывать весь блок и не предлагать скрытый переключатель. Позволить configure только через существующий main guard и явное подтверждение.
2. Отдельно показывать статус физического окна (открыто/закрыто/не подтверждено) и доступность канала/агента. Для running=true и отсутствующего target descriptor: «Окно открыто · статус агента не подтверждён», не «свободен/работает». Собственная подтверждённая проверка CLI/Auth может отображаться как подготовка/проверка; **для чужого окна без разрешения** не показывать «проверяет CLI» как достоверный факт. Если исходящий канал включён и identity ещё нет, объяснить ожидание подтверждённого входа/route (без ложного указания конкретной сетевой ошибки).
3. Если собственный outgoing канал доступен, а target отсутствует — явный scoped CTA «Открыть профиль и настроить входящие разрешения». Не выдавать, что target запретил конкретно, если нет авторитетной причины. Если target ранее был виден, но freshness истекла, «связь устарела/нет свежего подтверждения», скрыть private activeTasks/квоты/модель и недоступные действия до нового результата. Не пытаться автоматически переоткрывать профиль.
4. Подтверждённое разрешение состоит из отдельно включённого исходящего канала source и разрешённого source в receiver, каждый через native confirmation. Отзыв/закрытие/смена аккаунта/route/epoch/expired descriptor снимают активные команды; stale proof никогда не расширяет права. Выбор карточки профиля не изменяет настройки канала.
5. Если задача уже running, состояние подтверждено только свежим scoped task event; после invalidation работать с journal как uncertain/last observed, не допускать второго запуска. Режимы связи и мониторинг не смешивать с отклонёнными/неподтверждёнными разрешениями.

### Regression acceptance (дополнительные строки, synthetic only; NOT RUN)

| ID / уровень | Действие / fixture | Проверяемый критерий |
|---|---|---|
| P01 P0 U/I/E | Текущий Pro-профиль открыт, но localTest=false или app startup: cfg/targets rejected, roster текущий | Карточка и секция «Межпрофильный канал» видны; понятная причина/доступный путь настройки; configure/dispatch disabled. Никаких запросов к чужому профилю. |
| P02 P0 U/I/E | Fake Pro entitlement absent/expired, Light, room, locked/unauthorized, mode switched mid-refresh | Подтверждённая локальная причина/unknown; настройка недоступна, ни grant, ни broker send; старые разрешения/active action UI убраны, нет misleading CTA. |
| P03 P0 U/I/E | Собственное окно localTest+Pro, config enabled=false; второй профиль running=true | Секция доступна, исходящий выключен; target «окно открыто / нет подтверждённого канала». Путь включения явный, confirmation decline не меняет конфиг и не отправляет команды. |
| P04 P0 U/I/E | Оба окна открыты; source enabled=true, available=false (проверка CLI/login/identity/route pending) | Состояние «подготовка/ожидает подтверждённого входа» только при достоверном локальном наблюдении; peer unknown with open window, не idle. Peer calls/команды не уходят до подтверждённой authority. |
| P05 P0 I/E | Source outbound ready, receiver enabled=false или не включил это profile ID, нет descriptor | Показано отсутствие подтверждённого канала, CTA открыть target для настройки входящих разрешений. Не автоматически grant и не утверждать неподтверждённый deny. |
| P06 P0 I/E | Source+receiver подтвердили exact sender grant, свежий signed descriptor, оба active/authorized | Целевая карточка получает scoped статус и допустимые действия; только после preflight/отдельного подтверждения команда уходит в правильный профиль/project/chat/epoch. |
| P07 P0 I/E | После P06 истечь descriptor (>20s), открыть stale cached renderer snapshot, пропустить heartbeat / change epoch или auth | Старая activity/quota/commands не выдаются за свежие; target open + channel stale/unconfirmed, конкретное last seen если допустимо. Ранее подготовленная команда отклоняется без запуска. |
| P08 P0 I/E | Закрыть receiver / archive; затем открыть и новый descriptor/identity | Закрыто/архив честно; старые IDs/receipts не разрешают запуск. При открытии первоначально «ожидается подтверждение», свежий новый epoch rebind только штатно; не replay unknown. |
| P09 P1 E | Выбран текущий/второй профиль, 360/1280, config read error, обновление polling, включение/отзыв channel | Кнопку «Межпрофильный канал»/настройку видно без скролла к невидимому блоку, доступ по клавиатуре; тексты и действия не меняются местами под фокусом; ошибка read не маскируется как «канал выключен». Существующая настройка общей статистики отделена. |

Проверить fixtures `tests/command-center20-ui-electron.cjs`, `tests/dispatcher-ui-electron.cjs`, `tests/dispatcher-dom-fixture.mjs`, `profile-command-broker.test.cjs` / receiver/local dispatcher, дополнить real synthetic UI with actual workspace/preload. Важный отрицательный критерий: исправление UX не равно ослаблению broker/route/auth gate. Не менять существующую рабочую 2.8.2; исправлять отдельно в 2.9 DEV и указывать что реально протестировано.


### Independent DEV checkpoint test (synthetic only)

Windows Node v22.22.2, worktree 2.9 DEV, отдельный прогон без запуска приложения. Обычный test runner в read-only окружении не смог создавать дочерние процессы (spawn EPERM); это ограничение runner, не проверка тестов. Выполнена штатная тестовая изоляция в одном процессе:

```powershell
node --test --experimental-test-isolation=none --test-concurrency=1 tests/devices-settings.test.mjs tests/task-pool-view.test.cjs tests/m5-task-projection.test.cjs tests/quota-observer-29.test.cjs tests/quota-observation-29.test.cjs
```

**48 pass, 0 fail, 0 skip** на состоянии исходников в момент независимого прогона. Это не включает проверку нового межпрофильного UX (P01–P09), native Electron, сборку, bridge transport/firmware, реальные аккаунты или установленный 2.8.2. Новая Devices page сейчас без main/bridge endpoint и честно отображает неизвестные состояния. Review будущего DTO: generic verified/supported/connected недостаточен для активного режима; перед будущей интеграцией потребовать явный Chatik mode и подтверждение отдельного pairing/compatible firmware/session от main, иначе connection=unknown (выявлено на synthetic Dot-mode fixture, передано владельцу модуля; рабочая default page не подключена).


### Independent integrated DEV checkpoint — final targeted verification

A later independent combined synthetic suite (including the completed readiness/overview integration and stricter device DTO) passed **85/85 tests, 0 failures, 0 skipped** with Windows Node v22.22.2:

```powershell
node --test --experimental-test-isolation=none --test-concurrency=1 --test-reporter=spec tests/devices-settings.test.mjs tests/device-module-29.test.cjs tests/task-pool-view.test.cjs tests/m5-task-projection.test.cjs tests/m5-pcm-ingress.test.cjs tests/quota-observer-29.test.cjs tests/quota-observation-29.test.cjs tests/quota-roster-29.test.cjs tests/orchestrator-overview.test.cjs tests/orchestrator-overview-dom.test.mjs
```

This covers fake DOM permission-panel discoverability, explicit profile-channel state (closed/absent/local/fresh/stale), no quota numbers from unverified old reads, strict Chatik mode + confirmed Chatik pairing/session + compatible firmware + same profile/fresh host DTO, host module archive/manifest pin and synthetic directory/file inspection, task proof/recovery/goal scope, consent and roster revision fencing, quota identity and matching windows, bounded four-slot M5 projection, and bounded PCM ingress with real existing `voice.validatePCM` (no actual worker or hardware). Broker authorization gates remain unchanged; old account proof is fenced by existing receiver generation invalidation. The tests do **not** substitute for the real two-window E2E P01–P09 scenarios, install/migration/clean-user smoke tests, native release packaging, live providers, wiring of pure host/device adapters, firmware build, actual hardware or real notifications.

Independent minified esbuild source bundle built successfully into a fresh OS TEMP directory (not renderer/app.js; no installed app, persistent profile, package identity, firmware or existing bridge modified). First plain CLI attempt could not resolve root-relative `node_modules` and nested `dialogue/node_modules` + `chatik-assets/node_modules`: new tree intentionally has no dependencies. Re-ran programmatically using esbuild's `nodePaths` for those exact three 2.8.2 dependency folders and a resolver restricted to relative node_modules files under the 2.9 source tree, mapping to existing 2.8.2 baseline dependencies only. No source redirection, install, new junctions or dependency download. esbuild completed in ~9.7 s.

| Isolated bundle output | Bytes | SHA-256 |
|---|---:|---|
| app.js | 5704979 | d43a94009f65b6776518fdb593f565f03ebb5ea5bec9bfe79e6980fa0af18e02 |
| app.css | 521384 | 72f40f21c4b8f4ba6f05ff8bf8d9c4f89ecece862888f2e39398aaabcdd59602 |

All inspected minified markers present: M5StickC PLUS2, M5StickS3, command-center:readiness, settingsDevicesView, co-overview, chatik-device-card. Package identity remains `2.8.2-preview.1`; this is an isolated **source bundle check**, not a 2.9 installable release. No claim of live UI/device acceptance. Repeat after further source changes and execute remaining acceptance gates before release.
