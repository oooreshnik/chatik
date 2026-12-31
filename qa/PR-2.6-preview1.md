# Чатик 2.6.0-preview.1 — надёжность работы, проекты, прокси и диагностика

Отдельная ветка от точного опубликованного [Preview 2.5 / PR №6](https://github.com/oooreshnik/chatik/pull/6), `77de5b0e1c91e383472ba0071707b7f1ef38bf87`. Не сливает старые PR и не меняет stable/main.

## Что изменено

- **Обновление и профили:** сохранена идентичность 2.5, реестр, локальные данные и закреплённые серверные маршруты. Новый EXE 2.6; обнаружение активного старого/неподтверждённого маркера, metadata-only receipt. Понятный recovery при занятом втором слоте: список существующих профилей и явное восстановление/открытие, без нового bind или копирования учётных данных. Утверждённое GeoIP-предупреждение после dual-source public-IP proof; ручной strict, TLS, pin, авторизация не ослаблены. Codex CLI повторно используется только из известных корней после полного контроля пакета.
- **Маршруты / админка:** отдельная additive server-routes-26 поставка безопасного обслуживания точных назначений, preview/подтверждение/rollback и мониторинг. Обслуживание закрыто отдельными флагами/правами. Не развёрнута на рабочем VPS.
- **Проекты и результаты:** GitHub scope, файлы и рабочий контекст, проверяемая карточка и безопасный Preview, вопрос по выделенному фрагменту, условное предупреждение checkpoint, сохранение контекста и адаптивный layout.
- **Расписания и наблюдаемость:** реальные метрики и длительность задач, состояние/причины и сворачиваемые технические детали, точные account/quota/reset checks и receipt без автоматической повторной отправки. Не подменяет глубокую архитектуру 2.7.

## Результаты приёмки

- Foundation: 6/6 upgrade tests; 43/43 portable target. A: 11+10 API PASS, admin Chromium 1170/360 и integrated synthetic bridge PASS. B: 55/55 Node + 2/2 presenter, scoped work:call, 5/5 Chromium. C: 23/23 Node + 24/24 real Chromium. Recovery CTA real Chromium 360/980 PASS, 0 внешних запросов/ошибок.
- Независимая точная интеграция 2525e21: **124 PASS, 0 FAIL, 9 SKIP** из 133; 3 Git+1 реальный scoped work:call synthetic PASS, 228 require edges включены; реальный Chromium renderer 15/15 PASS. Полный Linux набор **321 PASS / 5 FAIL / 13 SKIP** из 339 против baseline 293/5/13 из 311. Пять платформенных/средовых неудач совпали; это не нативная Windows-приёмка. Полная UI-сборка PASS.
- Windows exact frozen 2525e21 package: 2.6.0-preview.1 / FileVersion 2.6.0.1, EXE `release-260-preview1/Chatik-Preview-2.6.0-1.exe` (84 321 015 B), SHA-256 `074a6d46fcbeef47ebdd64594d015a7543b39036a82f58ead2fc653c2af186bd`, ASAR SHA-256 `e916ebea9df0e370e1604921506cc942b1108a21b80c3a6e74a5c5f8caae7c52`. NSIS **6/6 binary, 163/163 source**, 359 tracked runtime input snapshot entries unchanged; Windows/cloud generated JS+CSS hashes match. ASAR privacy scan 327 text +3 loose JS, config HTTPS backend/version only, PTY 27/27. No stable updater manifest.
- Native Windows target 35 = **32 PASS, 1 ENV FAIL, 2 optional SKIP**, both Linux CLI provenance tests pass Windows. ENV FAIL is symlink creation EPERM before testing receipt; test-only split now Linux 7/7 upgrade PASS, mandatory hardlink/corrupt checks retained, Windows rerun pending. Exact packed two independent already-bound profile locks PASS exit0, no old data hash changes.
- Exact packed regions **5/5 PASS exit0**, including ordinary chat. Native source occupied/recovery component **PASS exit0**, 360/980, no new bind. Exact ASAR media **all 37/37 original assertions PASS**, narrow/wide, two players and security. B extension wrapper passed first 3 additional checks, then attempted script injection in intentionally script-free srcdoc and was blocked; wrapper exit1. B-only retest pending (not a complete packed-B pass); independent B Chromium 5/5 and integrated scheduler Chromium 24/24 are green.

## Ограничения

[Контракт обновления](qa/UPGRADE-2.6.md) · [Интеграция и QA](qa/HANDOFF-2.6.md) · [План](qa/PLAN-2.6.md). Никаких изменений рабочего VPS и пользовательских установок, реальной авторизации/платных запросов QA. Требования 2.6.1/2.6.2/2.7 отдельно. PR открывается как черновик до завершения дополнительной packed B-проверки. Установщик находится в локальной выдаче; его публичное распространение этим PR не выполняется. Автоматического слияния или публикации стабильного auto-update нет.
