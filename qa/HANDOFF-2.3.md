# Чатик 2.3 Preview 2 · материалы к PR

Локальная ветка feature/chatik-2.3-360. База main = origin/main = a7379c9a51169afcf66020da851682326f24ef92, merge PR #1. Предварительная версия для ревью.

## Дополнение Preview 2

Добавлены renderer/office.mjs и office.css, sheets.mjs и sheets-xlsx.mjs, лицензия fflate и подключение через ui.mjs и renderer/index.html. Исправлена видимость закрытого меню цитирования и отображение версии пакета. [Инструкция и ограничения](../docs/OFFICE-23.md). Два снимка в qa/office23. Галерея из 17 кадров прошла на 360 и 1280 px.

Повторите команду Node ниже с дополнительным tests/sheets.test.mjs. Итог 78 прошли, один необязательный пропуск реального CLI. Для теста таблиц задайте QA23=office и CHECK_ASAR=1 перед запуском tests/workshops-22-maya-electron.cjs. Сценарий tests/office-23.cjs прошёл на исходниках и ASAR. Проверены пример, правка и пересчёт, отмена и повтор, новый лист, выборочная вставка в черновик, настоящий экспорт XLSX и повторное открытие двух листов с формулой и жирным начертанием, узкое окно и сохранность вопроса. Python zipfile и ElementTree дополнительно проверили CRC, семь XML-частей, формулу и значение C5. Нет проверки в Excel, живым провайдером или через голос. До закрытия приложения нужен экспорт. Диаграмма не записывается в файл.

Windows x64, локальный release-230-preview2/Chatik-Preview-2.3.0-2.exe, 84 271 670 байт. SHA-256 B8024527743B6A76CAEC15A78DD2D7F9867E5EB0462F3416391E34147AEE67FF. ASAR BE469F77CB68FED9A6768DF02CF71BEBFD622AFD56F4B539894678F18B8F44D6. Установщик не подписан и не запускался. Первая попытка упаковки остановилась из-за нехватки места. После очистки временных распакованных копий сборка прошла. EXE Preview 1 сохранён.

## Предыдущий инкремент · Preview 1

## Как посмотреть

Открыть [галерею](../index.html) в браузере. В qa/before23 и qa/after23 находятся только снимки тестового профиля. Каталог снят при 1280 × 820 и 360 × 800. Исходная светлая мастерская в компактном режиме снята при 390 × 800, тёмная при 360 × 800. Исходные широкие мастерские 1575 × 793, новые 1280 × 820. Для 360 в 2.2 тест уменьшал минимальную ширину окна.

1. В каталоге выбрать веб-разработку. В «Технологии» по умолчанию стоит «Авто». Можно развернуть ручной выбор. Включить дизайн, изменить описание и вставить бриф. Исходный вопрос должен сохраниться. Рекомендации также есть у игры, аналитики, исследования и презентаций. До двух дополнительных заданий. Это черновик с инструкциями для основного режима. Отдельные мастерские на сервере не запускаются. Правки полей до вставки хранятся в памяти для последних 24 контекстов.
2. У текущего профиля с выбранным образом открыть командный центр. Проверить имя, статус и лимиты. У старого профиля без образа сохраняется буква.
3. Открыть локальный HTML в превью, выделить текст, нажать правую кнопку мыши. Escape закрывает предложение. При повторном выборе «Спросить у Чатика» в конец черновика добавляется относительная ссылка Markdown и цитата. Дописать вопрос вручную. Ограничение текста 4000 символов. При смене контекста открыть превью заново. Групповая комната и занятый чат не поддерживаются.

## Карта изменений

- main/main.js и main/preload.js, renderer/editor.mjs, ui.mjs и renderer/workshops.css — ширина, событие выделения Chromium из непосредственного дочернего фрейма, проверка источника и контекста, кнопка. Новых входящих IPC-команд нет.
- renderer/command-center.mjs, renderer/command-dispatcher.mjs и .css — размер выбранного образа и сетка. renderer/category-art.mjs и renderer/mode-catalog-ui.mjs — семь локальных знаков с коротким движением при наведении и освобождением экземпляров при закрытии.
- renderer/workshops.mjs, renderer/combined-brief.mjs — общий бриф. renderer/release-history-data.mjs, package.json, package-lock.json, brand.cjs — история и маркировка preview.
- tests/review-23.cjs и tests/workshops-22-maya-electron.cjs — профиль Electron. tests/brief-23.test.mjs — фильтрация задач и пустые поля. tests/orchestrator.test.cjs — исправлен устаревший сценарий отмены с проверкой запрета при отсутствии активной задачи, права остановки или совпадающего turnId. Защита приложения не менялась. tests/gallery-23.cjs проверяет сравнение и увеличение.
- README.md, CHANGELOG.md, docs/ADR-23-target.md, docs/OFFICE-23.md, index.html, qa/HANDOFF-2.3.md и две папки снимков.

## Воспроизведение

Зависимости установлены из локального кэша по lock-файлам без install-скриптов, архив Electron 31.7.7 проверен по checksums.json. Для штатной подготовки см. README. Для нового чистого checkout проверять зависимости до установки.

```powershell
npm.cmd run ui
node --test --test-concurrency=3 tests/brief-23.test.mjs tests/command-center.test.cjs tests/command-timeline.test.mjs tests/orchestrator.test.cjs tests/pro-onboarding.test.cjs tests/profile-diagnostics.test.mjs tests/working-profiles.test.cjs tests/codex-profiles-22.test.cjs tests/visual-feedback.test.mjs tests/task-quota-view.test.cjs tests/chat-activity.test.cjs tests/recovery-explanation.test.cjs tests/voice-draft-feedback.test.cjs tests/alarm-scope.test.cjs tests/mode-catalog.test.cjs tests/mode-heroes.test.cjs tests/mode-manifest-2.test.cjs tests/workshops-continuation.test.cjs tests/routes-22.test.cjs tests/split-workspace.test.mjs tests/result-contract*.test.cjs tests/composer-action.test.mjs tests/codex-connect-22.test.cjs tests/codex-limits-21.test.mjs tests/new-profile-onboarding.test.cjs tests/update-manifest.test.cjs tests/subagent-view.test.mjs
node resource-build.cjs
.\node_modules\.bin\electron-builder.cmd --win nsis --x64 --publish never --config.electronDist=node_modules/electron/dist
$env:QA23='after'
$env:CHECK_ASAR='1'
$env:CHECK_GALLERY='0'
.\node_modules\electron\dist\electron.exe tests/workshops-22-maya-electron.cjs | Out-String
.\node_modules\electron\dist\electron.exe tests/gallery-23.cjs | Out-String
```

База 36/36. Расширенный Node 73 прошли из 74, 0 ошибок, 1 пропуск для внешнего CLI. Первичный большой сценарий 2.2 превысил таймаут. В ограниченном сценарии с reduced motion запущен фактический entrypoint на искусственных данных. Проверены 29 карточек, 7 SVG, ширина 360, обе темы, сохранность черновика и изменённого описания, Orbit с длинным именем, выделение мышью в статическом HTML, Escape, повторный правый клик и вставка в существующий черновик. В журнале при старте есть отказ work:call до завершения настройки. В одном прогоне при закрытии также был отказ «Недоступно». Не считать их подтверждением полноценной проверки входа. Прогоны не обращались к платным провайдерам.

## Локальные файлы Windows x64

- release-230-preview/Chatik-Preview-2.3.0-1.exe · 84 257 210 байт · SHA-256 80A4D83D5330A8CAB0ECBD3188CFD6F97D4E0C49E6964F7D605E3FD01B572B54
- release-230-preview/win-unpacked/resources/app.asar · SHA-256 DC9EF544B565E9EA3A0A5FCD40ABB2356F6CF4136AC653CEE7967B3E09047535

Установщик без подписи, установка и удаление не проверены. Из ASAR проверены совпадения main/main.js, main/preload.js, renderer/app.js, renderer/app.css и renderer/workshops.css. Отдельные имя и appId служат маркировке preview. Не использовать реальные аккаунты или проекты до проверки в чистой системе.

## Открытые вопросы

Нет полного обхода Lite/Pro и всех экранов, реального входа, проверки обновления, замеров нагрузки и всех комбинаций клавиатуры, масштабирования и тем. Не проверены перенос выделения из интерактивного HTML, Markdown и смена профиля в момент вставки. На узком экране временная подсказка центра загрузок может закрывать нижние элементы. Проверить источник раннего work:call и повторить длинный сценарий с обычной анимацией.

Следующий продуктовый инкремент — изолированный XLSX round-trip и редактор реальных ячеек. Офис и облачный контракт пока на этапе исследования и ADR. Новая устойчивая очередь, история с выборочным откатом и интерактивный тур не реализованы. Не выполнена проверка всех критериев SECURITY.md. Публикация ветки и создание удалённого PR требуют отдельной команды владельца.
