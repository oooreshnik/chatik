// Local preview text only. Never render an execution action or consent button.
const reasons={
 'invalid-request':'Выбери существующий чат, модель Codex и глубину рассуждения.',
 'owner-scope-unavailable':'Нужен авторизованный подключённый профиль Pro в локальном режиме Codex.',
 'owner-profile-mismatch':'Профиль изменился. Открой поручение заново.',
 'task-changed':'Запись задачи изменилась. Обнови планировщик.',
 'task-project-unbound':'Для предварительного плана привяжи саму задачу к проекту.',
 'task-project-mismatch':'Выбран другой проект задачи.',
 'scope-unavailable':'Точный контекст задачи не подтверждён.',
 'project-not-selected':'Сначала явно выбери проект в текущем окне.',
 'chat-unavailable':'Чат не найден в выбранном проекте.',
 'access-mismatch':'Режим доступа чата изменился. Проверь чтение или запись.',
 'agent-not-supported':'Этот предварительный план поддерживает только Codex.',
 'model-unverified':'Модель или глубина не подтверждена текущим списком Codex.',
 'owner-busy':'Дождись завершения текущей работы в этом профиле.',
 'graph-not-eligible':'Журнал задачи не позволяет подготовить новую попытку.',
 'quota-not-current':'Нет подтверждённого актуального остатка лимитов.',
 'preview-observations-ready':'Контекст задачи и текущее наблюдение лимитов доступны.',
 'preview-adapter-unavailable':'Предварительная проверка сейчас недоступна.'
}
const quotaLabels={'unknown':'нет данных','unverified':'привязка аккаунта не подтверждена','stale':'данные устарели','blocked':'провайдер сообщил блокировку','available-display-only':'наблюдение доступно, только для отображения'}
const graphLabels={'existing-attempt-or-state':'у задачи уже есть попытка или неизвестный исход','task-needs-review':'нужно проверить запись задачи','pool-incomplete':'список задач неполный','source-unavailable':'источник журнала недоступен','task-unavailable':'задача не найдена в журнале','task-scope-changed':'контекст задачи изменился','owner-grant-unavailable':'разрешение на предложение не выдано'}
export const plannerPreviewIdle='Предварительная проверка 2.9 читает состояние текущего профиля. Ничего не запускает.'
export function plannerPreviewText(v){
 if(v?.version!==1||!['unavailable','blocked','preview-only'].includes(v.state)||v.launch?.available!==false)return 'Предварительная проверка не подтвердилась. Запуск из плана недоступен.'
 const parts=[reasons[v.reason]||'Предварительная проверка не подтвердилась.']
 if(v.quota&&Object.hasOwn(quotaLabels,v.quota.state))parts.push('Лимиты: '+quotaLabels[v.quota.state]+'.')
 if(v.graph&&Object.hasOwn(graphLabels,v.graph.reason))parts.push('Граф: '+graphLabels[v.graph.reason]+'.')
 parts.push('Предпросмотр не выдаёт разрешение. Локальный запуск по плану требует отдельной проверки аккаунта и родного подтверждения. Обычное поручение Планировщика не изменилось.')
 return parts.join('\n')
}

export function plannerRunText(v){
 if(v?.version!==1)return 'Не удалось подтвердить запуск по плану. Проверь журнал задачи.'
 if(v.state==='cancelled')return 'Поручение не запущено: подтверждение отклонено.'
 if(v.state==='review-required')return 'Исход поручения не подтверждён полностью. Проверь журнал; повторной отправки не будет.'
 if(v.state==='recorded'){
  const status={result:'Результат записан в журнале. Проверь его и при необходимости заверши задачу.',failed:'Попытка завершилась ошибкой; смотри журнал.',cancelled:'Попытка отменена; смотри журнал.', 'waiting-quota':'Попытка остановлена по лимиту; смотри журнал.'}
  return status[v.attemptStatus]||'Попытка записана. Проверь журнал задачи.'
 }
 const reasons={'invalid-owner-request':'Проверь выбранный профиль Pro, модель Codex, задачу без прошлых попыток и текст до 20 000 символов.','task-or-context-changed':'Задача, проект или чат изменились. Обнови их и проверь снова.','owner-proof-unavailable':'Тот же аккаунт, маршрут и доступный лимит Codex не подтверждены. Задача не отправлена.','proposal-not-current':'Контекст или разрешение изменились; задача не отправлена.','native-preflight-failed':'Проверка перед запуском не прошла; задача не отправлена.'}
 return reasons[v.reason]||'Проверка запуска по плану не прошла. Открой журнал задачи; обычное поручение доступно отдельно.'
}
