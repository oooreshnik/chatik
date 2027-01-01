// Read-only Command Center section. No action callbacks, IPC, polling or
// permission changes. The existing Command Center refresh supplies the DTO.
const el=(tag,cls='',text='')=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!=='')n.textContent=String(text);return n}
const status={
 preparing:'Подготовка',thinking:'Думает',reading:'Читает',editing:'Редактирует',checking:'Проверяет',tool:'Инструмент',approval:'Ждёт согласия',responding:'Отвечает',working:'В работе',
 open:'Открыта',planned:'Запланирована',queued:'В очереди',draft:'Черновик',active:'Активная цель','active-unverified':'Записан запуск · не подтверждён','not-started':'Не запущена','waiting-quota':'Ждёт квоты','waiting-budget':'Ждёт бюджета','waiting-approval':'Ждёт согласия','waiting-network':'Ждёт сети','waiting-context':'Ждёт контекста','waiting-busy':'Ждёт освобождения',paused:'Пауза',blocked:'Заблокирована','review-required':'Нужна проверка',uncertain:'Исход не подтверждён',conflict:'Противоречие данных',unknown:'Неизвестно',completed:'Завершена по журналу',failed:'Ошибка',cancelled:'Отменена',archived:'В архиве',done:'Закрыта',result:'Результат записан'
}
const sourceNames={planner:'Ежедневник',scheduled:'Расписание',recovery:'Восстановление',goal:'Цель',workflow:'Цепочка'}
const proofNames={'manual':'Ручное подтверждение','user-confirmed-criteria':'Критерии подтверждены пользователем','workflow-receipts':'Квитанции этапов','provider-receipt':'Квитанция провайдера','planner-receipt':'Квитанция поручения','schedule-receipt':'Квитанция расписания'}
const number=v=>Number.isSafeInteger(v)&&v>=0?String(v):'Нет данных'
const safeLabel=(v,fallback,max=140)=>typeof v==='string'&&v.trim()?v.replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029]/g,' ').slice(0,max).trim()||fallback:fallback
const statusText=v=>status[v]||'Не подтверждено'
const clock=v=>Number.isSafeInteger(v)&&v>0?new Date(v).toLocaleString('ru-RU',{hour:'2-digit',minute:'2-digit',day:'2-digit',month:'2-digit'}):'Нет данных'
function section(title,detail){const part=el('section','co-part');part.append(el('h4','',title));if(detail)part.append(el('p','co-caption',detail));return part}
function appendQuota(host,quota){
 const state=quota?.state,desc=state==='unverified'?'Свежесть наблюдения есть; привязка к аккаунту не подтверждена':state==='stale'?'Последнее наблюдение устарело':state==='available'||state==='blocked'?'Подтверждённое наблюдение':'Нет подтверждённых данных'
 host.append(el('p','co-caption','Квота Codex: '+desc+(quota?.checkedAt?' · '+clock(quota.checkedAt):'')))
 // Only a future identity/permission-verified view may include windows.
 // State is already an identity-verified provider observation. Permission
 // controls execution, not whether the user may see their confirmed quota.
 if(!['available','blocked'].includes(state))return
 for(const q of Array.isArray(quota.windows)?quota.windows.slice(0,4):[]){
  if(q.stale||!Number.isFinite(q.remainingPercent)||q.remainingPercent<0||q.remainingPercent>100)continue
  const p=el('div','co-meter'),tag=q.durationMins===300?'5 часов':q.durationMins===10080?'7 дней':q.durationMins===1440?'24 часа':Number.isInteger(q.durationMins)?q.durationMins+' мин':'Окно квоты'
  const track=el('progress');track.max=100;track.value=q.remainingPercent;track.setAttribute('aria-label',tag+' · осталось '+q.remainingPercent+'%')
  p.append(el('span','',tag),track,el('strong','',Math.round(q.remainingPercent*10)/10+'%'),el('small','co-caption','Сброс: '+clock(q.resetAt)));host.append(p)
 }
}
export function renderOrchestratorOverview(host,view){
 host.replaceChildren()
 const root=el('section','co-overview');root.setAttribute('aria-label','Пул задач оркестратора')
 const header=el('header','co-header');header.append(el('h3','','Пул задач · наблюдение'),el('span','co-readonly','Только чтение'));root.append(header)
 if(view?.version!==1||view.available!==true||!view.local||typeof view.profileId!=='string'){root.append(el('p','co-caption','Наблюдение недоступно в текущем профиле.'));host.append(root);return}
 root.append(el('p','co-caption','Снимок: '+clock(view.observedAt)+' · '+safeLabel(view.local.name,'Текущий профиль')+'. Не запускает и не возобновляет задания.'))
 const a=view.local.activity,activity=section('Подтверждённая активность',a?.state==='observed'?'Из работающих процессов текущего профиля.':'Наблюдение отсутствует или неполное.')
 activity.append(el('strong','co-count',number(a?.count)))
 for(const row of Array.isArray(a?.rows)?a.rows.slice(0,8):[]){
  const r=el('article','co-row');r.append(el('strong','',safeLabel(row.chatTitle,'Чат')),el('small','co-caption',safeLabel(row.projectName,'Проект')+' · '+safeLabel(row.provider,'Провайдер')),el('span','co-state',statusText(row.status)+(row.providerStarted===true?'':' · запуск не подтверждён')));activity.append(r)
 }
 root.append(activity)
 const pool=view.local.pool,records=section('Записи в пуле','Журналы задач, расписаний, цепочек, целей и восстановления; это не количество исполняющихся процессов.')
 if(!pool||pool.profileId!==view.profileId||pool.version!==1||!Array.isArray(pool.rows)){records.append(el('p','co-caption','Нет проверяемых записей.'))}
 else{
  records.append(el('strong','co-count',number(pool.total)))
  const uncertain=Object.entries(pool.sources||{}).filter(([,v])=>v?.state!=='ok').map(([k])=>sourceNames[k]).filter(Boolean)
  if(uncertain.length)records.append(el('p','co-caption','Неполные или недоступные источники: '+uncertain.join(', ')+'.'))
  if(!pool.rows.length)records.append(el('p','co-caption','В доступных источниках нет записей.'))
  for(const row of pool.rows.slice(0,15)){
   const r=el('article','co-row');r.append(el('strong','',safeLabel(row.label,sourceNames[row.source]||'Запись')),el('small','co-caption',(sourceNames[row.source]||'Источник неизвестен')+' · '+clock(row.updatedAt)),el('span','co-state',statusText(row.status)))
   if(row.completionProof)r.append(el('small','co-caption',proofNames[row.completionProof]||'В журнале есть подтверждение'))
   if(row.progress&&Number.isInteger(row.progress.completed)&&Number.isInteger(row.progress.total)&&row.progress.completed>=0&&row.progress.completed<=row.progress.total)r.append(el('small','co-caption','Критерии/этапы: '+row.progress.completed+' / '+row.progress.total))
   records.append(r)
  }
  if(pool.truncated||pool.rows.length>15)records.append(el('p','co-caption','Показаны первые '+Math.min(15,pool.rows.length)+' из '+number(pool.total)+' записей. Полный журнал остаётся в исходных разделах.'))
 }
 root.append(records)
 const meta=section('Квоты и профили','Проценты не выдаются без подтверждённой привязки к аккаунту. Другие профили — только разрешённая числовая сводка; рабочие данные не передаются.')
 appendQuota(meta,view.local.quota)
 for(const p of Array.isArray(view.peers)?view.peers.slice(0,5):[]){
  const r=el('article','co-row');r.append(el('strong','',safeLabel(p.name,'Профиль')),el('small','co-caption',p.state==='observed'||p.state==='partial'?'Разрешённая сводка · активно: '+number(p.active)+(p.state==='partial'?' (неполная)':''):'Нет свежей разрешённой сводки'));appendQuota(r,p.quota);meta.append(r)
 }
 root.append(meta);host.append(root)
}
