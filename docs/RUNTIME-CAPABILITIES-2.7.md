# Чатик 2.7.0 — наблюдение возможностей текущего Codex Runtime

## Что реализовано

Новая кнопка проверки в карточке цели обращается к `recovery:goal-capabilities` через существующую границу выбранного чата. Main сверяет активный профиль, окно/renderer, исходные проект, папку и чат, epoch, состояние задач, текущий прокси и разрешение локального Pro. Начальная и заключительная проверки контекста обязательны; необработанный `codex:capabilities` запрещён из renderer. Опрос не автоматический, не запускается во время работы агента.

Внутренний Codex controller повторно использует существующий проверенный CLI (`codex-runtime.resolve/checked`), отдельный профильный CODEX_HOME и прежний маршрут. Протокол stdio ограничен read-only запросами, 24 секундами, 2 MiB ответа, 20 страницами каталога и 2000 записями. Не выполняет `thread/start`, `thread/resume`, `turn/start`, `thread/goal/set`, смену модели, авторизацию или enablement. Запрос инструмента сервера обрывает проверку. Профильное состояние не переписывает и не сохраняет каталог/учётные данные.

- `account/read(refreshToken:false)` до и после проверки; контекст аккаунта в памяти связывается по существующему хешу плюс userId/planType, если сообщены. Отслеживается неизменность файла auth.json и config.toml (только метаданные). Повторная авторизация, смена аккаунта, маршрута или файла снимает результат.
- `config/read` для исходной папки; подтверждение встроенного OpenAI provider. Не угадываем возможности сторонних провайдеров, API-ключей, защищённого режима или других профилей.
- `model/list`: точное совпадение выбранного идентификатора с полной видимой записью каталога либо единственный объявленный default; только `supportedReasoningEfforts[].reasoningEffort === 'persistent'` даёт наблюдение. Не делаем вывод из названия модели, версии CLI или слов в описании. Это объявленная возможность каталога, **не подтверждение возможности платного запуска**.
- `experimentalFeature/list(names=['goals'])`: активный beta/stable Goals плюс фактический `thread/read(includeTurns:false)` существующего разговора (id, modelProvider, model, cwd и non-ephemeral совпадают) и успешный read-only `thread/goal/get`. Новый/неподтверждённый разговор не создаётся и не загружается ради проверки. Пустая цель `goal:null` — допустимый ответ чтения. Флаг сам по себе недостаточен.

Результат — текущий снимок версии 1: `provider:codex`, версия Runtime, точный идентификатор модели, время/30-секундный срок, `accountVerified`, статусы Goal/Persistence (`observed`, `not-advertised`, `unknown`, для Goal также `requires-thread`) и краткие безопасные причины. Ни email, userId, workspaceName, хеш аккаунта, threadId, содержимое целей/переписки, путь CLI, CODEX_HOME, прокси, данные конфигурации, сырые ошибки сервера не возвращаются renderer. Нет межпрофильного кэша. Устаревший снимок нельзя использовать для запуска.

Нативное управление цель/команда **не подключено**: приложение показывает фактические наблюдения, а исполнение остаётся локальной карточкой цели и проверяемым ручным восстановлением. Никаких невидимых повторов запроса или автоматического переключения аккаунта. Подключать native execution следует отдельно, с явным согласованием, проверкой реальных прав/квот/бюджета и точным наблюдением terminal evidence. Наличие read-only контракта не означает возможность выполнить платный inference.

## Основание протокола

Проверен первичный исходный код OpenAI Codex на известном закреплённом теге `rust-v0.180.0`:
- [Объявление read-only app-server методов](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/app-server-protocol/src/protocol/common.rs)
- [Типы model/list и supportedReasoningEfforts](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/app-server-protocol/src/protocol/v2/model.rs)
- [Уровень persistent](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/protocol/src/openai_models.rs)
- [Типы experimentalFeature/list](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/app-server-protocol/src/protocol/v2/experimental_feature.rs)
- [Типы Goal](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/app-server-protocol/src/protocol/v2/thread.rs)
- [Серверный read-only обработчик thread/goal/get с проверкой флага Goals](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/app-server/src/request_processors/thread_goal_processor.rs)

## QA

`node --test tests/runtime-capabilities-27.test.cjs` — синтетические данные; в том числе actual controller entrypoint через подставной CLI process, протокол stdio, отрицательные ответы, stale/account/route scope, запрет raw IPC, отсутствие сырой идентификации и включение модуля в pack manifest. Не использованы реальный аккаунт, credentials, реальный платный inference, пользовательские файлы, изменение production, активация/запуск нативного Goal. Реальная нативная проверка в пользовательском Windows профиле после общей сборки остаётся отдельной ручной контрольной проверкой.
