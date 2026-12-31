# Goal / Persistence / Парашют — первый проверяемый слой 2.7

Исходная база: локальный коммит `e40ae93d09775f2036c3b772d308bd4e597a3212`, дерево `b070de30e26b8180e12dfff95b8980d491bf5e5d` (точное дерево GitHub PR #8 с 2.6.0 Preview1). Отдельная ветка `maya/2.7-core`. Установка, публикация, сервер, реальный провайдер и рабочие профили не затронуты.

## Что реализовано

- **Goal**: в текущем локальном чате карточка цели с 1–12 явными критериями. Encrypted workspace journal (старое хранилище safeStorage/atomic write, поле `goalJournal` исключено из общей выдачи `state`). Один активный Goal на точный `(profile,projectId,root,chatId)`, ревизии и отдельное согласие на отметку/архивацию. Завершение означает исключительно подтверждение всех критериев человеком. При желании можно привязать проверенный terminal receipt последнего подходящего turn этого чата, созданного после постановки цели: проверяются исходный промпт и хэш локального ответа, ID локального turn, подтверждённая provider session, отсутствие отмены/ошибки. Эта привязка НЕ доказывает соответствие критерию без проверки пользователем. Архив не удаляет исходные данные.
- **Parachute**: фактические провайдерские наблюдения квоты пяти часов/недели (`85/95/100%`) сохраняются в существующем журнале до остановки, максимум два окна и только пересечение уровней. Это метаданные состояния/старой контрольной точки, не новый файловый backup, прогноз или гарантия успешной задачи. Отдельная карточка показывает уровень и время последнего наблюдения. При сохранении до запуска учитывается только свежий snapshot; во время работы — событие установленного Codex turn. Краткий безопасный снимок передачи можно просмотреть и выделить вручную: статус, количественные типизированные шаги, признаки исходного контекста/частичной контрольной точки/возможных эффектов, квота, явно заданная пользователем цель и критерии. Не включает промпт, токены, ключи контрольной точки, tool arguments, пути, account/thread/turn IDs. Никаких автоматических отправок или запуска другого агента.
- **Persistence**: в повторной подтверждённой остановке по лимиту после ручного продолжения сохраняется точный новый локальный `turnId`, индекс assistant message и хэш ответа. После перезапуска допускается только проверяемый хвост того же чата, исходное сообщение и scope остаются прежними. Если квитанция неизвестна/неверна — ручная проверка, без автоповтора. Прежняя схема свежего quota snapshot, установленного провайдерского аккаунта, пути, исходного thread, terminal proof, explicit consent и review не ослаблена; лимит числа продолжений прежний. Каждый новый запрос требует нового согласия. Эффекты сторонних действий не повторяются автоматически. Native Goal/Persistence API не запускается: интерфейс содержит отдельную ручную проверку capability (подключается независимым 2.7 capability lane); отображение лишь как наблюдение, локальная fallback реализация не меняется.

## Приёмка

```
node --test tests/parachute-goal-27.test.cjs tests/recovery-explanation.test.cjs tests/planner.test.cjs
# 15 passed / 0 failed
CHROMIUM=/path/to/chromium PLAYWRIGHT_MODULE=/path/to/playwright GOAL_QA_DIR=/tmp/goal-qa node tests/parachute-goal-27-browser.cjs
# Chromium: 360px + 1280px, actual renderer component through synthetic IPC and real Goal service
# local persistence, explicit confirmation, typed handoff, explicit capability probe, chat isolation, no provider replay
npm run ui # equivalent esbuild command tested to separate temp dir with pinned already installed deps
```

Снимки браузерной приёмки `/tmp/chatik27-core-qa/goal-360.png` и `goal-1280.png` — synthetic fixture, UI проверен визуально. Full renderer bundled: `app.js` 5,334,859 bytes, `app.css` 518,041 bytes (build only). Node syntax passed for changed modules. `git -c core.whitespace=cr-at-eol diff --check` passes with repository's CRLF.

**Ограничения**: это foundation, не завершение всей 2.7. Полный нативный Electron/Windows, safeStorage на Windows, реальный provider transport/квота, полный native goals execution и автопродолжение не подтверждены этим тестом; необходима integrated packed QA. UX переносит только безопасные наблюдения, а не содержимое/историю другого аккаунта. Рабочая 2.6, auth/network/pin/TLS и маршруты не изменены.
