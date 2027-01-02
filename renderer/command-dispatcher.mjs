
import {mountCommandTimeline} from './command-timeline.mjs'
import leaseErrors from '../main/lease-errors.js'
/* Command Center 2.0 — only real roster, receiver descriptors and receipts. */
const e=(tag,cls='',value='')=>{const n=document.createElement(tag);if(cls)n.className=cls;if(value!=='')n.textContent=String(value);return n}
const btn=(value,action,cls='')=>{const b=e('button',cls,value);b.type='button';b.onclick=action;return b}
const U='Неизвестно',states={working:'В работе',idle:'Свободен',preparing:'Подготовка',queued:'В очереди',approval:'Ждёт подтверждения','waiting-quota':'Ждёт лимит',completed:'Завершено',cancelled:'Остановлено',error:'Ошибка',attention:'Требует внимания',offline:'Отключён',unknown:U},actions={'create-chat':'Создать чат',start:'Запустить задачу',steer:'Уточнить задачу',stop:'Остановить задачу'},receipts={draft:'Черновик',confirming:'Ожидает подтверждения',queued:'В очереди',accepted:'Принято профилем',started:'Запущено',finished:'Завершено',rejected:'Отклонено',unknown:'Исход неизвестен'}
const str=(v,f=U)=>typeof v==='string'&&v.trim()?v:f,num=v=>typeof v==='number'&&Number.isFinite(v),arr=v=>Array.isArray(v)?v:[],id=v=>v?.profileId||v?.id,valid=v=>typeof v==='string'&&v.length>0&&v.length<=256
const stamp=v=>num(v)?new Date(v).toLocaleString('ru-RU',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}):U
const elapsed=v=>num(v)&&v>=0?(v<60000?Math.floor(v/1000)+' с':v<3600000?Math.floor(v/60000)+' мин':Math.floor(v/3600000)+' ч '+Math.floor(v%3600000/60000)+' мин'):U
// Use the workstation's civil time for input and convert to an exact instant.
// ISO UTC strings would silently shift the selected local hour.
const pad2=v=>String(v).padStart(2,'0')
function localInputTime(ts){const d=new Date(ts);return d.getFullYear()+'-'+pad2(d.getMonth()+1)+'-'+pad2(d.getDate())+'T'+pad2(d.getHours())+':'+pad2(d.getMinutes())}
function parseLocalInput(value,now=Date.now()){
 if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value))return null
 const ms=Date.parse(value);return Number.isFinite(ms)&&localInputTime(ms)===value&&ms>now&&ms<=now+365*86400000?ms:null
}
function localZone(ts=Date.now()){
 const offset=-new Date(ts).getTimezoneOffset(),sign=offset>=0?'+':'−',absolute=Math.abs(offset)
 let zone='';try{zone=Intl.DateTimeFormat().resolvedOptions().timeZone||''}catch{}
 return (zone?zone+' · ':'')+'UTC'+sign+pad2(Math.floor(absolute/60))+':'+pad2(absolute%60)
}
function localScheduleStamp(ms){return new Date(ms).toLocaleString('ru-RU',{year:'numeric',month:'long',day:'numeric',hour:'2-digit',minute:'2-digit'})+' · '+localZone(ms)}
const active=new Set(['working','thinking','reading','editing','checking','tool','approval','responding','started','running','active'])
const pair=(label,value)=>{const n=e('div','ccd-pair');n.append(e('span','',label),e('strong','',value));return n}
function options(s,a,fallback=''){const old=s.value;if(s.options.length!==a.length||a.some(([v,t],i)=>s.options[i].value!==v||s.options[i].textContent!==t)){s.replaceChildren(...a.map(([v,t])=>{const o=e('option','',t);o.value=v;return o}))}s.value=a.some(x=>x[0]===old)?old:fallback}
function select(label){const box=e('label','ccd-field',label),input=e('select');input.setAttribute('aria-label',label);box.append(input);return {box,input}}
function describe(err){return str(err?.message||err,'Ответ не подтверждён').slice(0,200)}
function stale(s,at=Date.now()){const seen=s?.asOf??s?.lastSeen??s?.updatedAt;return !!s&&(s.stale===true||s.fresh===false||num(seen)&&(at-seen>45000||seen-at>5000))}
function status(p,t){
 if(p?.status==='archived'||p?.running===false)return 'offline'
 const s=p.live||p.statusInfo||t
 if(!s||stale(s))return 'unknown'
 const k=s.group||s.state||s.status
 if(['waiting-quota','limit-stop','quota'].includes(k))return 'waiting-quota'
 if(['rejected','attention','blocked','disconnected','needs-attention'].includes(k)||s.authorized===false)return 'attention'
 if(['completed','cancelled','error','queued','approval','preparing'].includes(k))return k
 const liveTasks=s.tasksKnown===true&&Array.isArray(s.activeTasks)?s.activeTasks:[]
 if(liveTasks.some(a=>a?.status==='approval'))return 'approval'
 if(liveTasks.length&&liveTasks.every(a=>a?.status==='preparing'))return 'preparing'
 if(active.has(k)||s.busy===true)return 'working'
 if(k==='idle'||k==='free'||s.busy===false&&(s.authorized===true||s===t))return 'idle'
 return k==='offline'?'offline':'unknown'
}
// Readiness is descriptive only; never used to admit or execute commands.
const readinessLabels={
 'workspace-not-ready':'Рабочее пространство ещё не готово. Откройте рабочий проект.',
 'authorization-required':'Подключите авторизованный профиль Чатика.',
 'lite-mode':'Межпрофильное управление доступно только в локальном режиме Pro.',
 'room-mode':'Выйдите из подключённой комнаты и откройте локальный рабочий проект.',
 'pro-required':'Для межпрофильного управления требуется активный профиль Pro.',
 'connected-mode-required':'Включите подключённый режим Codex в этом окне, затем откройте рабочий проект.',
 'channel-storage-unavailable':'Защищённое хранилище канала недоступно. Проверьте настройки профиля; отправка отключена.',
 'eligible':'Профиль подходит для канала. Статус настройки пока не подтверждён: обновите данные.',
 'channel-disabled':'Канал отключён. Включите исходящий канал в этом окне, затем разрешите его в целевом профиле.',
 'checking-cli':'В этом окне проводится проверка Codex CLI. Дождитесь результата.',
 'cli-not-found':'Codex CLI не найден в этом окне. Проверьте его установку в настройках.',
 'codex-login-required':'Вход в Codex этого окна не выполнен. Войдите в допустимую учётную запись в настройках.',
 'checking-route':'В этом окне проверяется закреплённый маршрут.',
 'route-unverified':'Закреплённый маршрут не подтверждён. Проверьте соединение и обновите данные.',
 'checking-account':'В этом окне проверяется аккаунт Codex и доступность лимита.',
 'account-proof-unconfirmed':'Готовность аккаунта Codex/канала не подтверждена. Проверьте текущий вход, подключение и лимиты.',
 'waiting-busy':'Проверка канала ожидает освобождения текущего профиля.',
 'local-channel-ready':'Исходящий канал готов. Для управления другим окном требуется подтверждение доступа в самом целевом профиле.'
}
export function channelReadinessText(readiness,permission){
 const code=readiness?.version===1&&Object.hasOwn(readinessLabels,readiness.state)?readiness.state:
  permission?.configurable===true?(permission.enabled!==true?'channel-disabled':permission.available===true?'local-channel-ready':'account-proof-unconfirmed'):null
 return code?readinessLabels[code]:'Доступность канала не подтверждена. Проверьте режим Codex и настройки текущего окна; команды не отправляются.'
}
export function profileChannelText(p,t,permission,readiness,now=Date.now()){
 if(p?.status==='archived')return 'Профиль в архиве'
 if(p?.running===false)return 'Окно закрыто · откройте вручную'
 if(t&&stale(t,now))return 'Данные канала устарели · обновите'
 if(t?.local)return 'Текущее окно · отдельное подтверждение действий'
 if(t)return 'Подтверждён межпрофильный канал'
 if(p?.current)return channelReadinessText(readiness,permission)
 if(p?.running===true)return 'Окно открыто · статус агента и разрешение канала не подтверждены'
 return 'Окно и канал не подтверждены'
}
function caps(t,c){
 if(!t||!c||stale(t))return []
 const explicit=arr(c.capabilities?.actions??t.capabilities?.actions??t.actions),allows=k=>!explicit.length||explicit.includes(k),running=valid(c.turnId)&&active.has(c.status)
 return [allows('start')&&t.busy!==true&&!running&&c.canStart===true?'start':null,running&&allows('steer')&&(c.canSteer===true||explicit.includes('steer'))?'steer':null,running&&allows('stop')&&(c.canStop===true||explicit.includes('stop'))?'stop':null].filter(Boolean)
}
export function mountDispatcher({host,call,notify,allowed,profileId,profiles,openProfile,openChat,openResult,openVoice,voiceAvailable=()=>false,onVoiceResolved=()=>{},scheduleContext=()=>null,createProfile,openTask,profileMark}){
 let canCreateProfile=false,profileCapacity=false,profileCreating=false,roster=[],targets=[],selected='',filter='all',now=Date.now(),refreshing=false,generation=0,opened=false,review=false,sending=false,permission=null,readiness=null,permissionKey='',queue=[],scheduleRequest=null,dueInitialized=false,preferredLaunch=''
 const section=e('section','ccd'),intro=e('div','ccd-intro'),copy=e('div')
 copy.append(e('h3','','Диспетчер задач'),e('p','ccd-sub','Выберите рабочий профиль. Запуск только после вашего подтверждения.'))
 const introActions=e('div','ccd-inline'),live=e('span','ccd-fresh','Данные не получены'),refreshButton=btn('Обновить',()=>refresh(true),'ccd-action'),voice=btn('◉  Windsurf',()=>openVoice?.(),'ccd-primary')
 const voiceStatus=e('small','ccd-voice-status','Доступность голосового окна проверяется');voiceStatus.setAttribute('role','status');const createProfileBtn=btn('＋ Создать профиль',async()=>{if(!canCreateProfile||!profileCapacity||profileCreating||!allowed()||!opened||!createProfile)return;profileCreating=true;createProfileBtn.disabled=true;try{const ok=await createProfile();if(ok){say('Рабочий профиль создан.');await refresh(true)}}catch(err){say(describe(err))}finally{profileCreating=false;createProfileBtn.disabled=!canCreateProfile||!profileCapacity}},'ccd-primary');createProfileBtn.hidden=true;introActions.append(live,refreshButton,createProfileBtn,voice,voiceStatus);intro.append(copy,introActions)
 const counts=e('nav','ccd-filters');counts.setAttribute('aria-label','Фильтры профилей')
 const notice=e('p','ccd-notice');notice.setAttribute('role','status');notice.hidden=true
 const body=e('div','ccd-body'),grid=e('div','ccd-profile-grid'),detail=e('section','ccd-detail')
 grid.setAttribute('aria-label','Рабочие профили')
 detail.append(e('h4','','Назначить поручение'),e('p','ccd-help','Точные профиль, проект и чат. Только разрешённые действия, без автоматического изменения прав.'))
 const pf=select('Профиль'),pr=select('Проект'),ch=select('Чат'),act=select('Действие'),access=select('Доступ')
 const fields=e('div','ccd-fields');fields.append(pf.box,pr.box,act.box,ch.box,access.box)
 const titleLabel=e('label','ccd-field','Название нового чата'),titleInput=e('input');titleInput.type='text';titleInput.maxLength=65;titleInput.setAttribute('aria-label','Название нового чата');titleLabel.append(titleInput);fields.append(titleLabel)
 const pLabel=e('label','ccd-field','Текст поручения / уточнения'),prompt=e('textarea','ccd-prompt');prompt.placeholder='Опишите конкретную задачу…';prompt.maxLength=12000;prompt.rows=5;prompt.setAttribute('aria-label','Текст поручения');pLabel.append(prompt)
 const selectedInfo=e('div','ccd-selected-info'),draftHelp=e('p','ccd-help'),add=btn('＋ В очередь',()=>addDraft(),'ccd-primary')
 // Keep a single source of truth for the selected mode. Buttons expose
 // capabilities directly instead of hiding the entire scheduling form.
 const launch=select('Запуск'),launchPanel=e('section','ccd-launch'),launchGroup=e('div','ccd-launch-modes'),launchStatus=e('p','ccd-launch-status'),scheduleFields=e('div','ccd-fields ccd-schedule-detail'),duePart=e('div','ccd-timer'),dueBox=e('label','ccd-field','Дата и время запуска'),due=e('input'),zone=e('small','ccd-zone'),presets=e('div','ccd-presets'),offsetBox=e('label','ccd-field','Минут после сброса'),offset=e('input'),miss=select('Если Чатик закрыт'),scheduleConfirm=e('p','ccd-schedule-confirm')
 launchGroup.setAttribute('role','group');launchGroup.setAttribute('aria-label','Когда запустить поручение')
 launchStatus.setAttribute('role','status');launchStatus.id='ccd-launch-status';launchGroup.setAttribute('aria-describedby','ccd-launch-status');launch.box.hidden=true
 const launchButtons=new Map([
  ['now','Сейчас'],['timer','По времени'],['queue','Когда освободится'],['quota','После сброса 5ч']
 ].map(([mode,label])=>{
  const button=btn(label,()=>{if(button.disabled)return;if(launch.input.value!==mode){scheduleRequest=null;receiptPanel.hidden=true}preferredLaunch=mode;launch.input.value=mode;updateDraft()},'ccd-launch-mode')
  button.dataset.trigger=mode;launchGroup.append(button);return [mode,button]
 }))
 due.type='datetime-local';due.required=true;due.setAttribute('aria-label','Дата и время запуска');dueBox.append(due,zone)
 const setPreset=mode=>{
  const d=new Date(Date.now());if(mode==='tomorrow'){d.setDate(d.getDate()+1);d.setHours(9,0,0,0)}
  else d.setTime(Math.ceil((d.getTime()+(mode==='15m'?15:60)*60000)/60000)*60000)
  due.value=localInputTime(d.getTime());dueInitialized=true;scheduleRequest=null;receiptPanel.hidden=true;updateDraft()
 }
 for(const [mode,label] of [['15m','Через 15 мин'],['1h','Через час'],['tomorrow','Завтра, 09:00']]){
  const button=btn(label,()=>setPreset(mode),'ccd-preset');button.dataset.preset=mode;presets.append(button)
 }
 duePart.append(dueBox,presets)
 offset.type='number';offset.min='0';offset.max='180';offset.step='1';offset.value='0';offset.setAttribute('aria-label','Минут после сброса');offsetBox.append(offset)
 options(miss.input,[['pause','Поставить на паузу'],['run-when-open','Проверить при следующем запуске']],'pause')
 scheduleFields.append(launch.box,duePart,offsetBox,miss.box)
 scheduleConfirm.setAttribute('aria-live','polite')
 const openScheduleProfile=btn('Открыть профиль для отложки',async()=>{const p=getSelected();if(!p||p.current||p.status==='archived'||!openProfile)return;try{await openProfile(id(p))}catch(err){notify(describe(err))}},'ccd-action ccd-launch-open');openScheduleProfile.hidden=true
 launchPanel.append(e('h5','','Когда запустить'),launchGroup,launchStatus,openScheduleProfile,scheduleFields,scheduleConfirm)
 const receiptPanel=e('div','ccd-schedule-receipt'),receiptText=e('p'),receiptLink=btn('К расписанию',()=>timelineHost.scrollIntoView?.({behavior:'smooth',block:'start'}),'ccd-action');receiptPanel.hidden=true;receiptText.setAttribute('role','status')
 receiptPanel.append(receiptText,receiptLink)
 const timelineHost=e('div','ct-host'),timeline=mountCommandTimeline({host:timelineHost,call,notify,allowed,profileId,openChat,openProfile})
 detail.append(selectedInfo,fields,launchPanel,pLabel,draftHelp,add,receiptPanel)
 const allowPanel=e('section','ccd-permission'),senderList=e('div','ccd-senders'),permissionStatus=e('p','ccd-help'),allowButton=btn('Сохранить разрешение',()=>configure(),'ccd-action'),channelLabel=e('label','ccd-sender'),channelEnabled=e('input')
 permissionStatus.setAttribute('role','status');channelEnabled.type='checkbox';channelEnabled.setAttribute('aria-label','Включить межпрофильный канал');channelLabel.append(channelEnabled,e('span','','Включить канал (исходящие поручения)'))
 const accessRecovery=btn('Открыть профиль для настройки доступа',async()=>{const p=getSelected();if(p&&!p.current&&p.running!==false)try{await openProfile?.(id(p))}catch(err){notify(describe(err))}},'ccd-action');accessRecovery.hidden=true;detail.append(accessRecovery)
 allowPanel.append(e('strong','','Межпрофильное управление'),e('p','ccd-help','Канал исходящих поручений можно включить без разрешения входящих. Отметьте только окна, которым разрешаете отправлять поручения сюда и видеть названия текущих активных задач этого профиля.'),permissionStatus,channelLabel,senderList,allowButton);detail.append(allowPanel);body.append(grid,detail)
 const qSection=e('section','ccd-queue'),qh=e('header','ccd-queue-head'),qstat=e('span','ccd-help','Нет поручений'),qactions=e('div','ccd-inline')
 const reviewButton=btn('Проверить поручения',()=>{review=true;renderQueue()},'ccd-action'),submit=btn('Подтвердить и отправить',()=>dispatchQueue(),'ccd-primary'),cancelReview=btn('Вернуться',()=>{review=false;renderQueue()},'ccd-action')
 qactions.append(cancelReview,reviewButton,submit);qh.append(e('h4','','Очередь поручений'),qstat,qactions)
 const confirmation=e('p','ccd-confirm','Проверьте точные профили, проекты, чаты, действия и права. Система дополнительно покажет подтверждение для каждого поручения. Неизвестный исход не повторяется автоматически.'),rows=e('div','ccd-queue-rows')
 confirmation.setAttribute('role','status');qstat.setAttribute('aria-live','polite');qSection.append(qh,confirmation,rows)
 section.append(intro,notice,counts,body,qSection,timelineHost);host.append(section)
 const say=value=>{notice.hidden=!value;notice.textContent=value||''}
 const targetFor=x=>targets.find(t=>id(t)===x),getSelected=()=>roster.find(p=>id(p)===selected),target=()=>targetFor(pf.input.value),project=()=>arr(target()?.projects).find(p=>p.projectId===pr.input.value),chat=()=>arr(project()?.chats).find(c=>c.chatId===ch.input.value)
 function choose(x){if(selected===x){updateDraft();return}scheduleRequest=null;receiptPanel.hidden=true;preferredLaunch='';selected=x;pf.input.value=x;pr.input.value='';ch.input.value='';act.input.value='';review=false;renderProfiles();updateDraft();renderQueue()}
 function chooseCard(x){
  choose(x)
  if(typeof window==='undefined')return
  const narrow=window.matchMedia?.('(max-width: 710px)').matches
  if(narrow){
   const reduced=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
   ;(pr.input.disabled?pf.input:pr.input).focus?.({preventScroll:true})
   detail.scrollIntoView?.({behavior:reduced?'auto':'smooth',block:'start'})
  }else grid.querySelector?.('.ccd-profile-card[data-selected=true] .ccd-select-profile')?.focus({preventScroll:true})
 }

 function updateDraft(){
  options(pf.input,[['','Выберите профиль'],...roster.map(p=>[id(p),str(p.name,'Рабочий профиль')+(targetFor(id(p))?.local?' · текущее окно':targetFor(id(p))?' · канал подтверждён':p.running===false?' · окно закрыто':' · канал не подтверждён')])],selected);pf.input.value=selected
  const p=getSelected(),t=target()
  options(pr.input,[['','Выберите проект'],...arr(t?.projects).filter(x=>valid(x.projectId)).map(x=>[x.projectId,str(x.name,'Проект')])])
  options(ch.input,[['','Выберите чат'],...arr(project()?.chats).filter(x=>valid(x.chatId)).map(x=>[x.chatId,str(x.title,'Чат')])])
  const c=chat(),pCreate=project(),createAccess=arr(pCreate?.createAccess).filter(x=>['read','write'].includes(x)),canCreate=!!t&&!stale(t)&&pCreate?.canCreate===true&&createAccess.length>0,canSchedule=!!t?.local&&!stale(t)&&!!c&&['read','write'].includes(c.access)&&!!scheduleContext()?.model&&!!scheduleContext()?.effort,kinds=[...new Set([...caps(t,c),...(canSchedule?['start']:[]),...(canCreate?['create-chat']:[])])]
  options(act.input,[['','Выберите действие'],...kinds.map(k=>[k,actions[k]])],kinds.length===1?kinds[0]:'')
  // The common case is assigning a start, not a stop/steer command. Remove a
  // needless action-selection step while keeping every explicit action.
  if(!act.input.value&&kinds.includes('start'))act.input.value='start'
  const k=act.input.value,creating=k==='create-chat',scheduling=canSchedule&&k==='start';
  const launchModes=[...(caps(t,c).includes(k)||creating?[['now','Сейчас']]:[]),...(scheduling?[['queue','Когда освободится'],['timer','По времени'],['quota','После фактического сброса 5ч']]:[])]
  options(launch.input,launchModes,launchModes[0]?.[0]||'')
  // A polling failure must never silently turn a planned request into an immediate one.
  if(preferredLaunch)launch.input.value=launchModes.some(([mode])=>mode===preferredLaunch)?preferredLaunch:''
  const launchMode=launch.input.value,canLaunchNow=launchModes.some(([mode])=>mode==='now')
  const scheduleReason=!p?'Выберите профиль, затем проект и чат.':
   !t||stale(t)?'Откройте нужный профиль, дождитесь подключения и обновите данные.':
   !t.local?'Отложенный запуск доступен только в текущем профиле. Откройте выбранный профиль и назначьте задачу там.':
   !pCreate?'Выберите существующий проект.':
   !c?'Выберите существующий чат. При необходимости сначала создайте его.':
   !['read','write'].includes(c.access)?'Для чата нет подтверждённого доступа.':
   !canSchedule?'Выберите модель и глубину рассуждения в основном окне Чатика.':
   k!=='start'?'Для отложенного запуска выберите действие «Запустить задачу».':''
  for(const [mode,button] of launchButtons){
   const enabled=launchModes.some(([v])=>v===mode);button.disabled=sending||!enabled
   button.setAttribute('aria-pressed',String(enabled&&launchMode===mode))
   button.title=enabled?'':mode==='now'?'Немедленный запуск требует доступного действия и свободного агента.':scheduleReason||'Планирование недоступно'
  }
  openScheduleProfile.hidden=!p||!!p.current||!!t?.local||p.status==='archived'||!openProfile;openScheduleProfile.disabled=sending
  scheduleFields.hidden=!scheduling||!launchMode||launchMode==='now';duePart.hidden=dueBox.hidden=launchMode!=='timer';offsetBox.hidden=launchMode!=='quota';miss.box.hidden=!['timer','quota','queue'].includes(launchMode)
  if(launchMode==='timer'){
   const at=Date.now();due.min=localInputTime(at+60000);due.max=localInputTime(at+365*86400000)
   if(!dueInitialized){due.value=localInputTime(Math.ceil((at+15*60000)/60000)*60000);dueInitialized=true}
   zone.textContent='Местное время устройства · '+localZone(Date.parse(due.value)||at)
  }
  const dueAt=launchMode==='timer'?parseLocalInput(due.value):null
  // During a daylight-saving fall-back, a local clock hour can occur twice.
  // The chosen UTC offset is always visible; mention the earlier occurrence.
  const repeatedHour=dueAt!==null&&[30,60,90,120].some(minutes=>localInputTime(dueAt+minutes*60000)===due.value)
  const offsetValid=offset.value!==''&&Number.isInteger(Number(offset.value))&&Number(offset.value)>=0&&Number(offset.value)<=180
  launchStatus.textContent=(preferredLaunch&&!launchMode?'Выбранный способ запуска сейчас недоступен. ':'')+(scheduleReason||(!canLaunchNow?'Агент занят. Выберите отложенный запуск: по времени, после освобождения или сброса лимита.':'Выберите удобный способ запуска. Каждое поручение требует подтверждения.'))
  scheduleConfirm.hidden=!scheduling||!launchMode||launchMode==='now'
  const triggerText=launchMode==='timer'?(dueAt?'Дата запуска: '+localScheduleStamp(dueAt)+(repeatedHour?' (первое совпадение при переводе часов)':''):'Укажите корректные будущие дату и время (не позднее чем через год).'):
   launchMode==='quota'?(offsetValid?'После подтверждённого сброса лимита 5ч · +'+Number(offset.value)+' мин.':'Смещение должно быть целым числом от 0 до 180.'):
   'После освобождения выбранного агента.'
  const missedText=miss.input.value==='pause'?'Если Чатик закрыт, поручение останется на паузе.':'Если Чатик закрыт, поручение будет повторно проверено при открытии.'
  scheduleConfirm.textContent=triggerText+' '+missedText+' Перед запуском Чатик проверит профиль, лимиты и права.'
  add.textContent=launchMode==='now'||!scheduling?'+ Подготовить поручение':'Подтвердить планирование';
  options(access.input,(creating?createAccess:['read','write']).map(v=>[v,v==='write'?'Правки':'Только чтение']),creating?createAccess[0]:'read');if(!creating)access.input.value=k==='start'&&c?.access==='write'?'write':'read';access.input.disabled=!creating;
  pr.input.disabled=!t;ch.input.disabled=!project()||creating;ch.box.hidden=creating;titleLabel.hidden=!creating;act.input.disabled=!kinds.length;prompt.disabled=k==='stop'||!k;pLabel.hidden=k==='stop';prompt.placeholder=creating?'Необязательное поручение после создания…':'Опишите конкретную задачу…'
  selectedInfo.replaceChildren(pair('Состояние',p?states[status(p,t)]:U),pair('Управление',t?.local?'Текущее окно · отдельное подтверждение':t?'Межпрофильный канал подтверждён':p?.running===false?'Окно закрыто':'Канал не подтверждён'),pair('Провайдер / модель',str(t?.provider)+' / '+str(t?.model)))
  selectedInfo.append(pair('Канал',profileChannelText(p,t,permission,readiness,now)))
  accessRecovery.hidden=!p||!!t&&!stale(t)||!!p.current||p.running===false||p.status==='archived'||!openProfile
  add.disabled=sending||!t||!project()||!k||!valid(t.epoch)||!launchMode||(creating?(!canCreate||!createAccess.includes(access.input.value)||!titleInput.value.trim()):(!c||!['read','write'].includes(c.access)||k!=='stop'&&!prompt.value.trim()))
  const msg=!p?'Выберите профиль.':!t?p.current?'Текущее окно: включите подключённый режим Codex и выберите активный проект. Это не требует разрешения других профилей.':p.running===false?'Профиль закрыт. Откройте его вручную.':!permission?.enabled?'Включите исходящий канал ниже, затем в целевом окне разрешите команды от этого профиля.':!permission?.available?'Канал ожидает подтверждённого входа Codex. Проверьте подключение и обновите.':'Нет подтверждённого разрешения от целевого окна. Откройте профиль и настройте входящие разрешения.':!project()?'Выберите существующий проект.':creating?'Новый чат в выбранном проекте. Название обязательно, поручение необязательно; отдельно подтвердите создание.':!c?'Выберите существующий чат.':!kinds.length?'Нет доступной команды для этого чата.':k==='stop'?'Остановка относится только к выбранному активному запуску.':'Текст сохранится в черновике очереди. Ничего не отправляется автоматически.'
  if(scheduling&&launchMode&&launchMode!=='now'){add.disabled=sending||!prompt.value.trim()||!valid(t?.epoch)||!project()||!c||(launchMode==='timer'&&dueAt===null)||(launchMode==='quota'&&!offsetValid);}
  const restriction=(c?.canStart===false?str(c.unavailableReason,''):!pCreate?.canCreate?str(pCreate?.unavailableReason,''):'')
  draftHelp.textContent=(scheduling&&launchMode!=='now'?'Поручение попадёт в расписание только после вашего подтверждения.':msg)+(restriction&&(!scheduling||launchMode==='now')?' '+restriction.slice(0,240):'')+(t?.local?' Вход Codex проверяется перед запуском.':'')
 }
 function renderProfiles(){
  const data=roster.map(p=>({p,t:targetFor(id(p)),state:status(p,targetFor(id(p)))}))
  const focused=counts.contains(document.activeElement)?document.activeElement.dataset.filter:null
  const totals=new Map([['all',data.length]])
  for(const {state} of data)totals.set(state,(totals.get(state)||0)+1)
  // Preserve a selected empty filter when a profile changes state during polling.
  counts.replaceChildren(...[['all','Все'],...Object.entries(states)].filter(([key])=>totals.has(key)||filter===key).map(([key,title])=>{
   const b=btn(title+' · '+(totals.get(key)||0),()=>{filter=key;renderProfiles()},'ccd-filter')
   b.dataset.filter=key;b.setAttribute('aria-pressed',String(filter===key));return b
  }))
  if(focused)([...counts.children].find(b=>b.dataset.filter===focused)||counts.firstElementChild).focus({preventScroll:true})
  const shown=filter==='all'?data:data.filter(x=>x.state===filter);grid.replaceChildren()
  for(const {p,t,state} of shown){
   const profileId=id(p),name=str(p.name||t?.name,'Рабочий профиль'),s=p.live||p.statusInfo||t||{},info=stale(s)?{}:s,activeProject=!stale(t)&&arr(t?.projects).length===1?t.projects[0]:null,runningChats=arr(activeProject?.chats).filter(c=>valid(c.turnId)&&active.has(c.status)),activeChat=runningChats.length===1?runningChats[0]:null
   const card=e('article','ccd-profile-card');card.dataset.profileId=profileId;card.dataset.status=state;card.dataset.selected=String(profileId===selected)
   const top=e('div','ccd-profile-head'),mark=e('div','ccd-mark',name.trim().slice(0,1).toUpperCase()),title=e('div','ccd-profile-title')
   title.append(e('strong','',name),e('small','',p.current?'Текущее окно':'Окно: '+(p.running===true?'Открыто':p.running===false?'Закрыто':U)))
   const mascot=profileMark?.(p);if(mascot){mark.replaceChildren(mascot);mark.classList.add('ccd-profile-mascot');mark.setAttribute('aria-hidden','true')}
   if(mascot&&p.current)top.classList.add('ccd-current')
   top.append(mark,title,e('span','ccd-state',states[state]))
   const data=e('div','ccd-profile-data')
   data.append(pair('Авторизация',info.authorized===true||t&&info===t?'Подтверждена':info.authorized===false?'Требуется вход':str(info.connection)),pair('Провайдер / модель',str(info.provider)+' / '+str(info.model)),pair('Последнее наблюдение',stamp(s.asOf??s.lastSeen??s.updatedAt)))
   data.append(pair('Канал',profileChannelText(p,t,permission,readiness,now)))
   const meters=e('div','ccd-quota'),quota=arr(info.quotas??info.quota).filter(q=>q&&q.stale!==true&&num(q.remainingPercent)&&q.remainingPercent>=0&&q.remainingPercent<=100)
   if(!quota.length)meters.append(e('small','ccd-help','Остаток квоты: '+U))
   for(const q of quota){const line=e('div','ccd-meter'),track=e('progress');track.max=100;track.value=q.remainingPercent;track.setAttribute('aria-label',str(q.label,'Лимит')+' остаток');line.append(e('span','',str(q.label,'Лимит')),e('strong','',q.remainingPercent.toLocaleString('ru-RU')+'%'),track,e('small','','Сброс: '+stamp(q.resetAt)));meters.append(line)}
   const foot=e('div','ccd-card-actions'),chooseBtn=btn(profileId===selected?'Выбран':'Назначить',()=>chooseCard(profileId),'ccd-action ccd-select-profile');chooseBtn.setAttribute('aria-pressed',String(profileId===selected))
   const open=btn(p.current?'Текущее окно':'Открыть профиль',async()=>{try{await openProfile?.(profileId)}catch(err){notify(describe(err))}},'ccd-action');open.disabled=p.current||p.status==='archived'||!openProfile;foot.append(chooseBtn,open)
   const task=p.current&&info.task||null
   if(task&&valid(task.projectId)&&valid(task.chatId)&&p.current&&openChat&&!arr(info.activeTasks).length)foot.append(btn('Открыть чат',()=>openChat({profileId,projectId:task.projectId,chatId:task.chatId}),'ccd-action'))
   if(task&&p.current&&task.canOpenResult===true&&openResult)foot.append(btn('Результат',()=>openResult({profileId,projectId:task.projectId,chatId:task.chatId,resultId:task.resultId}),'ccd-action'))
  const tasksBox=e('section','ccd-active-tasks'),source=p.current&&info.tasksKnown===true?info:t&&!stale(t)&&t.tasksKnown===true?t:null,taskRows=arr(source?.activeTasks).filter(x=>valid(x?.projectId)&&valid(x.chatId)&&valid(x.turnId)&&['preparing','working','thinking','reading','editing','checking','tool','approval','responding'].includes(x.status))
   const known=source!==null&&Array.isArray(source.activeTasks)&&taskRows.length===source.activeTasks.length&&state!=='offline'
   tasksBox.append(e('h5','',known?'Активные задачи · '+taskRows.length:'Активные задачи · нет данных'))
   if(known&&taskRows.length){
    const labels={preparing:'Подготовка',working:'В работе',thinking:'Думает',reading:'Читает',editing:'Редактирует',checking:'Проверяет',tool:'Инструмент',approval:'Ждёт подтверждения',responding:'Отвечает'}
    for(const a of taskRows){
     const row=e('article','ccd-active-task');row.dataset.turnId=a.turnId;row.dataset.status=a.status
     const copy=e('div','ccd-active-task-copy');copy.append(e('strong','',str(a.chatTitle,'Чат')),e('small','',str(a.projectName,'Проект')+' · '+str(a.provider)),e('span','ccd-task-state',labels[a.status]+(num(a.startedAt)?' · '+elapsed(Math.max(0,now-a.startedAt)):'')))
     row.append(copy);if(p.current&&openTask)row.append(btn('Открыть чат',()=>openTask({profileId,projectId:a.projectId,chatId:a.chatId,turnId:a.turnId}),'ccd-action'));tasksBox.append(row)
    }
   }else tasksBox.append(e('small','ccd-help',known?'Нет активных задач агента':'Нет свежего разрешённого списка задач. Откройте профиль или подтвердите межпрофильный доступ.'))
   card.append(top,data,tasksBox,meters,foot);grid.append(card)
  }
  if(!shown.length)grid.append(e('div','ccd-empty',data.length?'Нет профилей в этом состоянии.':'Нет подтверждённых данных о профилях.'))
 }
 async function addDraft(){
  const t=target(),p=project(),c=chat(),kind=act.input.value,text=prompt.value.trim(),creating=kind==='create-chat',title=titleInput.value.trim(),accessValue=access.input.value
  if(t?.local&&kind==='start'&&launch.input.value&&launch.input.value!=='now'&&c){
   const ctx=scheduleContext(),trigger=launch.input.value,dueAt=trigger==='timer'?parseLocalInput(due.value):null,offsetMinutes=Number(offset.value)
   if(!allowed()||!opened||sending||!ctx?.model||!ctx?.effort||!text||stale(t)||!p||!valid(t.epoch)||!['read','write'].includes(c.access)||!['queue','timer','quota'].includes(trigger)||
      trigger==='timer'&&dueAt===null||trigger==='quota'&&(offset.value===''||!Number.isInteger(offsetMinutes)||offsetMinutes<0||offsetMinutes>180)){updateDraft();return}
   const payload={targetProfileId:id(t),projectId:p.projectId,chatId:c.chatId,kind:'start',access:c.access,prompt:text,model:ctx.model,effort:ctx.effort,trigger,missedPolicy:miss.input.value,...(trigger==='timer'?{dueAt}:trigger==='quota'?{offsetMinutes}:{})};
   const key=JSON.stringify(payload);if(scheduleRequest?.key!==key)scheduleRequest={key,id:crypto.randomUUID()};payload.requestId=scheduleRequest.id;
   sending=true;receiptPanel.hidden=true;updateDraft()
   try{
    const r=await call('command-center:schedule-create',payload)
    if(r?.ok!==true)throw new Error(r?.message||r?.reason||(r?.state==='cancelled'?'Планирование отменено.':'Планирование не подтверждено'))
    scheduleRequest=null
    if(allowed()&&opened){
     // The user may change the selection while a native confirmation is open.
     // A confirmed old task must never clear a draft for another chat.
     const sameDraft=id(target())===payload.targetProfileId&&project()?.projectId===payload.projectId&&chat()?.chatId===payload.chatId&&launch.input.value===trigger
     if(sameDraft){
      if(prompt.value.trim()===text)prompt.value=''
      receiptText.textContent='Поручение сохранено в расписании. '+(trigger==='timer'?localScheduleStamp(dueAt)+'.':trigger==='quota'?'После подтверждённого сброса лимита.':'После освобождения агента.')
      receiptPanel.dataset.state='ok';receiptLink.hidden=false;receiptPanel.hidden=false
     }
     say('Поручение сохранено. Перед запуском будут повторные проверки.')
     try{await timeline.refresh()}catch{say('Поручение сохранено. Обновите расписание, чтобы увидеть запись.')}
    }
   }catch(err){say(describe(err));if(allowed()&&opened){receiptText.textContent=describe(err);receiptPanel.dataset.state='error';receiptLink.hidden=true;receiptPanel.hidden=false}}
   finally{sending=false;updateDraft()}return;
  }
  if(launch.input.value!=='now'||!t||!p||!valid(t.epoch)||stale(t)||(creating?(!p.canCreate||!arr(p.createAccess).includes(accessValue)||!title||title.length>65):(!c||!caps(t,c).includes(kind)||!['read','write'].includes(c.access)||kind!=='stop'&&!text)))return
  if(queue.filter(x=>x.state==='draft').length>=12)return notify('До 12 поручений в очереди')
  queue.push({localId:crypto.randomUUID(),state:'draft',profileName:str(getSelected()?.name,'Рабочий профиль'),projectName:str(p.name,'Проект'),chatName:creating?title:str(c.title,'Чат'),provider:str(t.provider),model:str(t.model),targetProfileId:id(t),targetEpoch:t.epoch,projectId:p.projectId,chatId:creating?null:c.chatId,kind,access:creating?accessValue:kind==='start'?c.access:'read',...(creating?{title,...(text?{prompt:text}:{})}:kind==='start'?{prompt:text}:kind==='steer'?{prompt:text,turnId:c.turnId}:{turnId:c.turnId})})
  prompt.value='';titleInput.value='';review=false;updateDraft();renderQueue()
 }

 function renderQueue(){
  const drafts=queue.filter(q=>q.state==='draft');qstat.textContent=queue.length?drafts.length+' к отправке · '+(queue.length-drafts.length)+' в журнале':'Нет поручений'
  reviewButton.hidden=review;reviewButton.disabled=sending||!drafts.length;cancelReview.hidden=!review;submit.hidden=!review;submit.disabled=sending||!drafts.length
  submit.textContent=sending?'Отправляем…':'Подтвердить и отправить ('+drafts.length+')';confirmation.hidden=!review;rows.replaceChildren()
  if(!queue.length){rows.append(e('p','ccd-empty','Добавьте отдельные поручения для нужных профилей. До подтверждения команды не запускаются.'));return}
  for(const q of queue){
   const row=e('article','ccd-queue-row');row.dataset.state=q.state;row.dataset.commandId=q.commandId||''
   const a=e('div','ccd-queue-meta');a.append(e('strong','',q.profileName+' · '+actions[q.kind]),e('small','',q.projectName+' / '+q.chatName+' · '+(q.access==='write'?'Правки':'Только чтение')),e('small','',q.voice?'Голосовое предложение · '+q.provider+' / '+q.model:q.provider+' / '+q.model))
   const state=e('div','ccd-queue-state');state.append(e('span','ccd-receipt',receipts[q.state]||U))
   if(q.code){
    const reason=Object.hasOwn(leaseErrors.reasons,q.code)?leaseErrors.reasons[q.code]:null
    const text=reason?(q.kind==='create-chat'&&q.chatId?'Чат создан. ':'')+reason
     :q.code==='chat-created'?'Чат создан':q.code==='chat-created-start-rejected'?'Чат создан, запуск отклонён':q.code
    state.append(e('small','ccd-help',text))
   }
   if(q.createdChatId)state.append(e('small','ccd-help','ID нового чата: '+q.createdChatId))
   if(q.state==='draft')state.append(btn('Убрать',async()=>{if(sending)return;if(q.voice)return resolveVoice(q.proposalId,false);queue=queue.filter(x=>x!==q);review=false;renderQueue()},'ccd-action'))
   else if(q.commandId&&['unknown','queued','accepted','started'].includes(q.state))state.append(btn('Сверить',()=>checkReceipt(q),'ccd-action'))
   row.append(a,e('p','ccd-queue-prompt',q.prompt||(q.kind==='create-chat'?'Создать чат без запуска задачи':'Остановить конкретную активную задачу')),state);rows.append(row)
  }
 }
 function liveDraft(q){
  if(q.voice)return num(q.expiresAt)&&q.expiresAt>Date.now()
  const t=targetFor(q.targetProfileId),p=arr(t?.projects).find(x=>x.projectId===q.projectId),c=arr(p?.chats).find(x=>x.chatId===q.chatId)
  if(q.kind==='create-chat')return !!t&&!stale(t)&&t.epoch===q.targetEpoch&&p?.canCreate===true&&arr(p.createAccess).includes(q.access)&&!!q.title&&q.chatId===null
  return !!t&&t.epoch===q.targetEpoch&&!!p&&!!c&&(q.kind==='start'?c.access===q.access:q.access==='read')&&caps(t,c).includes(q.kind)&&(q.kind==='start'||c.turnId===q.turnId)
 }
 function receipt(q,r){
  if(!r||!valid(r.commandId)||q.commandId&&q.commandId!==r.commandId||!Object.hasOwn(receipts,r.state)||r.state==='draft')return false
  q.commandId=r.commandId;q.state=r.state;q.code=str(r.code,'').slice(0,160);if(q.kind==='create-chat'&&valid(r.chatId))q.createdChatId=r.chatId;return true
 }
 async function resolveVoice(proposalId,accept,fromQueue=false){
  const q=queue.find(x=>x.voice&&x.proposalId===proposalId&&x.state==='draft')
  if(!q||!allowed()||sending&&!fromQueue||fromQueue&&!opened)return false
  if(!liveDraft(q)){q.state='rejected';q.code='Предложение устарело.';onVoiceResolved(proposalId);renderQueue();return true}
  q.state='confirming';renderQueue()
  try{
   if(!accept){await call('command-center:control-discard',{proposalId});queue=queue.filter(x=>x!==q)}
   else{const r=await call('command-center:control-confirm',{proposalId});if(!receipt(q,r)){q.state=['rejected','cancelled'].includes(r?.state)?'rejected':'unknown';q.code=r?.state==='cancelled'?'Отменено пользователем':str(r?.code,'Нет подтверждённой квитанции. Не повторяйте автоматически.')}}
  }catch(err){q.state='unknown';q.code=describe(err)}
  finally{onVoiceResolved(proposalId);if(!queue.some(x=>x.state==='draft'))review=false;renderQueue();if(opened)refresh(true)}
  return true
 }
 async function dispatchQueue(){
  if(!review||sending||!opened||!allowed())return
  const pending=queue.filter(q=>q.state==='draft');if(!pending.length)return;sending=true;renderQueue()
  // Native confirmations are sequential; accepted profiles execute independently.
  for(const q of pending){
   if(q.state!=='draft')continue
   if(q.voice){await resolveVoice(q.proposalId,true,true);continue}
   if(!opened||!allowed()||!liveDraft(q)){q.state='rejected';q.code='Контекст, разрешение или срок изменились. Подготовьте новое поручение.';continue}
   q.state='confirming';renderQueue();const payload={targetProfileId:q.targetProfileId,targetEpoch:q.targetEpoch,projectId:q.projectId,chatId:q.chatId,kind:q.kind,access:q.access,...(q.title?{title:q.title}:{}),...(q.prompt?{prompt:q.prompt}:{}),...(q.turnId?{turnId:q.turnId}:{})}
   try{const r=await call('command-center:control-submit',payload);if(!receipt(q,r)){q.state=['rejected','cancelled'].includes(r?.state)?'rejected':'unknown';q.code=r?.state==='cancelled'?'Отменено пользователем':str(r?.code,'Нет подтверждённой квитанции. Не повторяйте автоматически.')}}
   catch(err){q.state='unknown';q.code=describe(err)}renderQueue()
  }
  sending=false;review=false;renderQueue();refresh(true)
 }
 async function checkReceipt(q){
  if(!q.commandId||!allowed()||q.checking)return;q.checking=true
  try{const r=await call('command-center:control-status',{commandId:q.commandId});if(receipt(q,r))renderQueue()}
  catch{q.code='Квитанция пока недоступна. Повторно не отправляем.';renderQueue()}finally{q.checking=false}
 }
 function voiceProposal(p){
  if(!p||!valid(p.proposalId)||!num(p.expiresAt)||p.expiresAt<=Date.now()||!valid(p.targetProfileId)||!valid(p.projectId)||(p.kind==='create-chat'?p.chatId!==null||!str(p.title,''):!valid(p.chatId))||!Object.hasOwn(actions,p.kind)||!['read','write'].includes(p.access)||queue.some(q=>q.proposalId===p.proposalId))return false
  if(!['stop','create-chat'].includes(p.kind)&&!str(p.prompt,''))return false
  queue.push({localId:crypto.randomUUID(),voice:true,state:'draft',proposalId:p.proposalId,expiresAt:p.expiresAt,profileName:str(p.profileName,'Рабочий профиль'),projectName:str(p.projectName,'Проект'),chatName:p.kind==='create-chat'?str(p.title,'Новый чат'):str(p.chatTitle,'Чат'),provider:str(p.provider),model:str(p.model),targetProfileId:p.targetProfileId,targetEpoch:p.targetEpoch,projectId:p.projectId,chatId:p.chatId,kind:p.kind,access:p.access,title:p.title,prompt:p.prompt,turnId:p.turnId})
  review=true;renderQueue();return true
 }
 function voiceClear(ids){for(const id of arr(ids))onVoiceResolved(id);queue=queue.filter(q=>q.state!=='draft'||!arr(ids).includes(q.proposalId));if(!queue.some(q=>q.state==='draft'))review=false;renderQueue()}
 async function configure(){
  if(!permission||!opened||!allowed()||allowButton.disabled)return
  const enabled=channelEnabled.checked===true,senders=enabled?[...senderList.querySelectorAll('input:checked')].map(x=>x.value):[]
  allowButton.disabled=true
  try{const result=await call('command-center:control-configure',{enabled,senders}),matched=result?.enabled===enabled&&Array.isArray(result.senders)&&result.senders.length===senders.length&&senders.every(x=>result.senders.includes(x));await refresh(true);say(matched?(enabled?'Разрешение сохранено.':'Разрешение отозвано.'):'Изменение не подтверждено; разрешение не предполагается.') }
  catch(err){say(describe(err))}finally{allowButton.disabled=permission?.configurable!==true}
 }
 function drawPermission(){
  // Discoverable even when main denies configuration. Never turn a denial
  // into an enabled control or use read-only readiness as dispatch authority.
  allowPanel.hidden=false;permissionStatus.textContent=channelReadinessText(readiness,permission)
  const configurable=permission?.configurable===true&&Array.isArray(permission.senders)&&typeof permission.enabled==='boolean'
  channelEnabled.disabled=allowButton.disabled=!configurable
  if(!configurable){permissionKey='';channelEnabled.checked=false;senderList.replaceChildren();return}
  const ids=roster.filter(p=>id(p)!==profileId()&&p.status!=='archived'),key=JSON.stringify([permission.enabled,permission.senders,ids.map(p=>[id(p),p.name])]);if(key===permissionKey)return;permissionKey=key;channelEnabled.checked=permission.enabled===true
  senderList.replaceChildren(...ids.map(p=>{const label=e('label','ccd-sender'),box=e('input');box.type='checkbox';box.value=id(p);box.checked=permission.enabled&&permission.senders.includes(box.value);box.onchange=()=>{if(box.checked)channelEnabled.checked=true};label.append(box,e('span','',str(p.name,'Рабочий профиль')));return label}))
 }
 async function refresh(manual=false){
  if(!opened||!allowed()||refreshing)return;refreshing=true;refreshButton.disabled=true;const g=++generation
  try{
   const [r,t,config,ready]=await Promise.allSettled([profiles?.()??Promise.resolve([]),call('command-center:control-targets',{}),call('command-center:control-config',{}),call('command-center:readiness',{})])
   if(!opened||g!==generation||!allowed())return
   if(r.status==='fulfilled')roster=arr(r.value?.profiles??r.value).filter(p=>valid(id(p)));else if(config.status==='fulfilled'&&Array.isArray(config.value?.profiles))roster=config.value.profiles.map(p=>({...p,current:id(p)===config.value.currentProfileId}));else roster=roster.map(p=>({...p,running:null,live:null,statusInfo:null,identity:null}))
   if(t.status==='fulfilled'){
    targets=arr(t.value?.targets??t.value).filter(x=>valid(id(x))&&valid(x.epoch)&&Array.isArray(x.projects))
    for(const x of targets)if(!roster.some(p=>id(p)===id(x)))roster.push({profileId:id(x),name:x.name})
   }else targets=[]
   permission=config.status==='fulfilled'?config.value:t.status==='fulfilled'?t.value?.config:null
   readiness=permission?.readiness??(ready.status==='fulfilled'?ready.value:null)
   canCreateProfile=r.status==='fulfilled'&&r.value?.manage===true&&typeof createProfile==='function';createProfileBtn.hidden=!canCreateProfile;profileCapacity=Number.isFinite(r.value?.limit)&&roster.length<r.value.limit;createProfileBtn.disabled=profileCreating||!profileCapacity;createProfileBtn.title=createProfileBtn.disabled?'Достигнут лимит профилей':''
   now=Date.now();live.textContent='Обновлено '+new Date(now).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit',second:'2-digit'})
   if(t.status==='rejected')say('Канал межпрофильных команд недоступен. Статистика и ручное открытие профиля остаются доступны.');else if(manual)say('')
   if(!roster.some(p=>id(p)===selected))selected=id(roster.find(p=>p.current))||id(roster[0])||''
   voice.disabled=!voiceAvailable();voice.title=voice.disabled?'Windsurf недоступен в текущем режиме':'Открыть Windsurf';voiceStatus.textContent=voice.disabled?'Голосовое окно сейчас недоступно в этом режиме.':'Голосовое окно доступно; нажмите, чтобы открыть.'
   renderProfiles();updateDraft();drawPermission();renderQueue();timeline.update({roster,targets});timeline.refresh()
   for(const q of queue.filter(q=>q.commandId&&['queued','accepted','started','unknown'].includes(q.state)))checkReceipt(q)
  }finally{refreshing=false;refreshButton.disabled=false}
 }
 const draftChanged=()=>{scheduleRequest=null;receiptPanel.hidden=true;updateDraft()}
 const targetChanged=()=>{preferredLaunch='';act.input.value='';launch.input.value='';draftChanged()}
 pf.input.onchange=()=>choose(pf.input.value);pr.input.onchange=()=>{ch.input.value='';targetChanged()};ch.input.onchange=()=>targetChanged();act.input.onchange=()=>{preferredLaunch='';launch.input.value='';draftChanged()};prompt.oninput=()=>draftChanged();titleInput.oninput=()=>draftChanged();access.input.onchange=()=>draftChanged();launch.input.onchange=()=>{preferredLaunch=launch.input.value;draftChanged()};due.oninput=()=>{dueInitialized=true;draftChanged()};offset.oninput=()=>draftChanged();miss.input.onchange=()=>draftChanged()
 renderProfiles();updateDraft();renderQueue();drawPermission()
 return {activate(){opened=true;timeline.activate();refresh(true)},deactivate(){opened=false;++generation;timeline.deactivate()},refresh,voiceProposal,voiceClear,resolveVoice,clear(){opened=false;++generation;scheduleRequest=null;dueInitialized=false;preferredLaunch='';due.value='';receiptPanel.hidden=true;timeline.clear();roster=[];targets=[];permission=null;readiness=null;canCreateProfile=false;profileCapacity=false;createProfileBtn.hidden=true;permissionKey='';selected='';queue=[];review=false;prompt.value='';titleInput.value='';renderProfiles();updateDraft();drawPermission();renderQueue()}}
}
