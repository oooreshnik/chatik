const states={planned:'Запланировано','waiting-limit':'Ожидает лимита','waiting-network':'Ожидает сети','waiting-context':'Ожидает исходного проекта','waiting-busy':'Ожидает свободного агента',paused:'Приостановлено',starting:'Запускается',completed:'Выполнено',error:'Ошибка',cancelled:'Отменено',uncertain:'Проверьте чат'}
const editable=new Set(['planned','waiting-limit','waiting-network','waiting-context','waiting-busy','paused'])
const receiptStore='chatik.scheduled.pending-receipts.v1'
const receiptId=v=>typeof v==='string'&&/^[a-f0-9-]{36}$/i.test(v)
// Keep only an opaque payload hash + request ID in the profile's renderer store,
// never the prompt, local project path, account data or credentials. A lost
// response after a durable main-process save replays the same exact receipt.
export function createScheduleReceipts({storage,crypto=globalThis.crypto}={}){
 const store=()=>storage??globalThis.localStorage
 function load(){
  const raw=store().getItem(receiptStore)
  if(!raw)return []
  const rows=JSON.parse(raw)
  if(!Array.isArray(rows)||rows.length>32||rows.some(r=>!r||typeof r.hash!=='string'||!(/^[a-f0-9]{64}$/.test(r.hash))||!receiptId(r.id))||new Set(rows.map(r=>r.hash)).size!==rows.length)throw Error('Хранилище подтверждений расписания недоступно.')
  return rows
 }
 function persist(rows){store().setItem(receiptStore,JSON.stringify(rows))}
 async function prepare(payload,profile=''){
  const bytes=new TextEncoder().encode(JSON.stringify([profile,payload])),hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('')
  const rows=load(),old=rows.find(r=>r.hash===hash)
  if(old)return old
  if(rows.length>=32)throw Error('Слишком много неподтверждённых запросов. Проверьте уже созданные расписания.')
  const row={hash,id:crypto.randomUUID()};persist([...rows,row]);return row
 }
 function confirmed(row){if(!row)return;persist(load().filter(x=>x.hash!==row.hash||x.id!==row.id))}
 return {prepare,confirmed}
}
export function mountScheduled({call,api,context,available,canCreate,notify,decide,onResult}){
 const el=(tag,attrs={},text='')=>{const x=document.createElement(tag);for(const [k,v] of Object.entries(attrs))x.setAttribute(k,v);x.textContent=text;return x}
 const open=el('button',{type:'button',id:'scheduledButton',title:'Отложить сообщение: выбрать время или условие запуска','aria-label':'Отложить сообщение · запланированные сообщения'});open.append(el('span',{'aria-hidden':'true',class:'scheduled-launch-icon'},'◷'),el('span',{class:'scheduled-launch-text'},'Отложить'))
 const skills=document.getElementById('quickSkill');if(skills)skills.before(open);else document.getElementById('voiceButton')?.after(open)
 const badge=el('button',{type:'button',id:'scheduledChatBadge',class:'scheduled-chat-badge',hidden:'','aria-label':'Расписание текущего чата'})
 const taskState=document.getElementById('taskState')
 if(taskState)taskState.before(badge);else open.after(badge)
 badge.onclick=()=>open.click()
 const dlg=el('dialog',{class:'scheduled-dialog','aria-label':'Запланированные сообщения'})
 const heading=el('h2',{},'Отложенные сообщения'),close=el('button',{type:'button'},'Закрыть'),head=el('div',{class:'scheduled-head'});head.append(heading,close)
 const hint=el('p',{class:'scheduled-note'},'Запуск только в этом профиле и исходном проекте, с подтверждённой квотой. При выключенном ПК задачи не запускаются; после входа применяется выбранная политика пропущенного запуска. Приложение не меняет аккаунты и не обходит ограничения. Планируется только текст, без вложений.')
 const list=el('div',{class:'scheduled-list',role:'list'}),listHead=el('h3',{class:'scheduled-list-head'},'Моё расписание'),listStatus=el('p',{class:'scheduled-note',role:'status'});listStatus.hidden=true
 const form=el('form',{class:'scheduled-form'}),caption=el('h3',{},'Новое сообщение'),scope=el('p',{class:'scheduled-scope'}),prompt=el('textarea',{rows:'4',maxlength:'100000',placeholder:'Промпт для автоматической отправки',required:''})
 const trigger=el('select',{'aria-label':'Условие запуска'}),triggerLabel=el('label',{class:'schedule-option'},'Когда запускать');trigger.append(el('option',{value:'timer'},'В выбранные дату и время'),el('option',{value:'quota'},'После подтверждённого сброса 5-часового лимита'),el('option',{value:'queue'},'Когда агент освободится'));triggerLabel.append(trigger)
 const when=el('input',{type:'datetime-local','aria-label':'Дата и время (местное)',step:'60'}),whenLabel=el('label',{class:'schedule-option schedule-date-option'},'Дата и время · местное'),zone=el('small',{class:'scheduled-zone'});whenLabel.append(when,zone)
 const offset=el('input',{type:'number',min:'0',max:'180',step:'1','aria-label':'Минут после сброса',value:'0'}),offsetLabel=el('label',{class:'schedule-option'},'Минут после сброса');offsetLabel.append(offset)
 const missed=el('select',{'aria-label':'Если приложение было закрыто'});missed.append(el('option',{value:'run-when-open'},'Запустить после входа и проверки'),el('option',{value:'pause'},'Приостановить до моего подтверждения'));const missedLabel=el('label',{class:'schedule-option'},'Если приложение было закрыто');missedLabel.append(missed)
 const consent=el('input',{type:'checkbox',required:''}),label=el('label',{},'Подтверждаю автоматическую отправку этого промпта с указанной моделью и правами');label.prepend(consent)
 const save=el('button',{type:'submit',class:'scheduled-primary'},'Запланировать'),newButton=el('button',{type:'button'},'Новое сообщение'),status=el('p',{role:'status',class:'scheduled-note'}),readiness=el('p',{class:'scheduled-readiness',role:'status'}),buttons=el('div',{class:'scheduled-controls'});buttons.append(save,newButton)
 form.append(caption,scope,prompt,triggerLabel,whenLabel,offsetLabel,missedLabel,readiness,label,buttons,status);dlg.append(head,hint,form,listHead,listStatus,list);document.body.append(dlg)
 let currentEdit=null,loading=false,inFlight=false,formContext=null
 const receipts=createScheduleReceipts()
 const stamp=t=>t?new Date(t).toLocaleString('ru-RU'):'—'
 const pending=new Set([...editable,'starting'])
 let badgeScope='',badgeSeq=0,badgeRows=[]
 function getBadgeScope(){
  if(!available())return ''
  const c=context();return c.root&&c.projectId&&c.chatId?JSON.stringify([c.profile||'',c.root,c.projectId,c.chatId]):''
 }
 const localClock=(t,full=false)=>{
  const d=new Date(t),today=new Date()
  const date=full||d.toDateString()!==today.toDateString()?{day:'2-digit',month:'2-digit',year:'numeric'}:{}
  return d.toLocaleString('ru-RU',{...date,hour:'2-digit',minute:'2-digit'})
 }
 const countdown=(t,now)=>{
  const total=Math.max(0,Math.ceil((t-now)/1000)),days=Math.floor(total/86400),hours=Math.floor(total%86400/3600),mins=Math.floor(total%3600/60),sec=total%60
  return (days?days+'д ':'')+(hours?String(hours).padStart(2,'0')+':':'')+String(mins).padStart(2,'0')+':'+String(sec).padStart(2,'0')
 }
 function badgeLabel(r,full=false,now=Date.now()){
  if(r.trigger==='queue')return 'В очереди · '+(states[r.status]||r.status)
  const time=r.trigger==='quota'?r.resetAt+(r.offsetMinutes||0)*60000:r.dueAt
  const prefix=(r.trigger==='quota'?'Проверка ':'')+(Number.isFinite(time)&&time>0?localClock(time,full):'Без точного времени')
  let suffix
  if(r.status==='planned'&&time>now)suffix=(r.trigger==='quota'?'до проверки ':'через ')+countdown(time,now)
  else if(r.status==='planned')suffix=r.trigger==='quota'?'проверка квоты':'ожидает запуска'
  else suffix=states[r.status]||r.status
  return prefix+' · '+suffix
 }
 function paintBadge(){
  if(!badgeScope||!badgeRows.length||!available()||getBadgeScope()!==badgeScope){badge.hidden=true;return}
  const r=badgeRows[0],now=Date.now(),label=badgeLabel(r,false,now)
  badge.dataset.status=r.status
  badge.textContent='◷ '+(badgeRows.length>1?badgeRows.length+' · ':'')+label
  badge.title=badgeRows.map(x=>badgeLabel(x,true,now)).join('\n')
  badge.setAttribute('aria-label','Расписание текущего чата: '+badge.title.replaceAll('\n','; '))
  badge.hidden=false
 }
 async function refreshBadge(force=false){
  const key=getBadgeScope()
  if(key!==badgeScope){badgeScope=key;badgeSeq++;badgeRows=[];badge.hidden=true}
  else if(!force){paintBadge();return}
  if(!key)return
  const seq=++badgeSeq,[profile,root,projectId,chatId]=JSON.parse(key)
  try{
   const rows=await call('scheduled:list')
   if(seq!==badgeSeq||key!==getBadgeScope())return
   badgeRows=rows.filter(r=>r.root===root&&r.projectId===projectId&&r.chatId===chatId&&(!profile||r.profile===profile)&&pending.has(r.status)).map(({trigger,status,dueAt,resetAt,offsetMinutes})=>({trigger,status,dueAt,resetAt,offsetMinutes})).sort((a,b)=>(a.status==='paused')-(b.status==='paused')||((a.dueAt||a.resetAt||Infinity)-(b.dueAt||b.resetAt||Infinity)))
  }catch{if(seq===badgeSeq)badgeRows=[]}
  if(seq===badgeSeq)paintBadge()
 }
 setInterval(()=>{if(!badge.hidden)paintBadge()},1000)

 function timeValue(t){const date=new Date(t-new Date(t).getTimezoneOffset()*60000);return date.toISOString().slice(0,16)}
 function zoneLabel(t){const d=new Date(Number.isFinite(t)?t:Date.now()),mins=-d.getTimezoneOffset(),sign=mins<0?'−':'+';const off='UTC'+sign+String(Math.floor(Math.abs(mins)/60)).padStart(2,'0')+':'+String(Math.abs(mins)%60).padStart(2,'0');let name='';try{name=Intl.DateTimeFormat().resolvedOptions().timeZone||''}catch{}return off+(name?' · '+name:'') }
 function dateError(){if(trigger.value!=='timer')return '';const t=new Date(when.value).getTime();if(!Number.isFinite(t)||t<=Date.now()||t>Date.now()+365*86400000)return 'Выберите будущую дату и время не далее чем на год.';if(timeValue(t)!==when.value)return 'Выбранное местное время не существует. Укажите другое время.';return ''}
 function syncTrigger(){
  const timer=trigger.value==='timer';whenLabel.hidden=!timer;when.hidden=!timer;when.required=timer;when.disabled=inFlight||!timer;offsetLabel.hidden=trigger.value!=='quota';offset.disabled=inFlight||trigger.value!=='quota';
  when.setAttribute('min',timeValue(Date.now()+60000));when.setAttribute('max',timeValue(Date.now()+365*86400000));zone.textContent='Часовой пояс компьютера: '+zoneLabel(new Date(when.value).getTime());
  when.setCustomValidity?.(dateError());const t=new Date(when.value).getTime();save.textContent=currentEdit?'Подтвердить новое расписание':timer&&Number.isFinite(t)&&!dateError()?'Запланировать · '+localClock(t,true):'Запланировать';
  const reason=creationError();readiness.hidden=!reason;readiness.textContent=reason;save.disabled=inFlight;
 }
 function creationError(){
  if(!available())return 'Расписание недоступно в текущем рабочем режиме.'
  if(!canCreate(trigger.value))return trigger.value==='quota'?'Для проверки сброса квоты нужен свободный агент и подтверждённый аккаунт.':'Для отложенной отправки включите локальный режим Pro и войдите в Codex.'
  const c=target();if(!currentEdit&&contextKey(c)!==contextKey(context()))return 'Рабочий контекст изменился. Откройте новое сообщение.'
  if(!c.root||!c.projectId||!c.chatId||!c.model||!c.effort)return 'Выберите существующий проект и чат, модель и глубину рассуждения.'
  if(currentEdit&&(c.root!==context().root||c.projectId!==context().projectId))return 'Откройте исходный проект этого расписания, затем повторите изменение.'
  return dateError()
 }
 trigger.onchange=syncTrigger;when.oninput=syncTrigger;when.onchange=syncTrigger;offset.oninput=syncTrigger
 const contextKey=c=>JSON.stringify([c.profile,c.root,c.projectId,c.chatId,c.agent,c.model,c.effort,c.access])
 function target(){return currentEdit||formContext||context()}
 function reset(row=null){
  currentEdit=row;formContext=row?null:{...context()};consent.checked=false;caption.textContent=row?'Редактировать / возобновить':'Новое сообщение'
  const c=target();scope.textContent=[c.profileName||c.profile||'Текущий профиль',c.projectName||c.root||'Проект не выбран',c.chatTitle||c.chatId||'Существующий чат не выбран',c.model||'Выберите модель',c.effort||'Выберите глубину',c.access==='write'?'Запись':'Только чтение'].join(' · ')
  prompt.value=row?.prompt||c.draft||'';trigger.value=row?.trigger||'timer';offset.value=String(row?.offsetMinutes??0);missed.value=row?.missedPolicy==='pause'?'pause':'run-when-open';when.value=timeValue(row?.dueAt>Date.now()?row.dueAt:Date.now()+15*60000);syncTrigger()
  status.textContent=''
 }
 async function refresh(){
  if(loading||!dlg.open)return;loading=true
  try{
   const rows=await call('scheduled:list');if(!Array.isArray(rows))throw Error('Расписание недоступно.');list.replaceChildren();listStatus.hidden=true;listStatus.textContent=''
   if(!rows.length)list.append(el('p',{class:'scheduled-note'},'Пока ничего не запланировано.'))
   for(const r of rows.slice().sort((a,b)=>b.createdAt-a.createdAt)){
    const card=el('article',{role:'listitem',class:'scheduled-card'})
    card.append(el('strong',{},states[r.status]||r.status),el('small',{},r.trigger==='queue'?'Когда освободится агент':(r.trigger==='quota'?'Проверить сброс и смещение после ': 'Запуск после ')+stamp(r.trigger==='quota'?r.resetAt+(r.offsetMinutes||0)*60000:r.dueAt)),el('p',{},r.prompt.slice(0,240)),el('small',{},r.message||''),el('small',{},r.missedPolicy==='pause'?'Пропущенный запуск: ждёт подтверждения':'Пропущенный запуск: после входа и проверки'),el('small',{},[r.root,r.model,r.effort,r.access==='write'?'Запись':'Чтение'].join(' · ')))
    const actions=el('div',{class:'scheduled-controls'})
    if(editable.has(r.status)){
     const edit=el('button',{type:'button'},r.status==='paused'?'Возобновить':'Редактировать');edit.onclick=()=>{if(!inFlight)reset(r)};edit.hidden=r.strictReceipt===true;if(r.strictReceipt===true)actions.append(el('small',{class:'scheduled-note'},'Перенос и возобновление — в Командном центре.'))
     const cancel=el('button',{type:'button'},'Отменить');cancel.onclick=async()=>{if(inFlight)return;try{await call('scheduled:cancel',{id:r.id,revision:r.revision});if(currentEdit?.id===r.id)reset();await refresh()}catch(e){notify(String(e.message||e))}}
     actions.append(edit,cancel)
    }
    if(r.status!=='starting'&&r.strictReceipt!==true){const del=el('button',{type:'button'},'Удалить');del.onclick=async()=>{if(inFlight)return;if(!await decide('Удалить расписание?','Промпт не отправится автоматически. Удаляется только запись расписания.','Удалить','danger'))return;try{await call('scheduled:delete',{id:r.id});if(currentEdit?.id===r.id)reset();await refresh()}catch(e){notify(String(e.message||e))}};actions.append(del)}
    card.append(actions);list.append(card)
   }
  }catch(e){listStatus.hidden=false;listStatus.textContent=String(e?.message||'Расписание недоступно.')}finally{loading=false}
 }
 form.onsubmit=async e=>{
  e.preventDefault();if(inFlight)return;const reason=creationError();if(reason)return status.textContent=reason;
  const c=target();if(!consent.checked)return status.textContent='Подтвердите автоматическую отправку этого сообщения.'
  const payload={id:currentEdit?.id,revision:currentEdit?.revision,root:c.root,projectId:c.projectId,chatId:c.chatId,agent:c.agent,model:c.model,effort:c.effort,access:c.access,economy:c.economy===true,skipWorkspaceContext:c.skipWorkspaceContext===true,prompt:prompt.value,trigger:trigger.value,dueAt:trigger.value==='timer'?new Date(when.value).getTime():0,offsetMinutes:trigger.value==='quota'?Number(offset.value):0,missedPolicy:missed.value,receiptRequired:true,consent:true}
  const op=currentEdit?'scheduled:edit':'scheduled:create',controls=[prompt,trigger,when,offset,missed,consent,newButton,close,save];inFlight=true;for(const control of controls)control.disabled=true
  try{const receipt=await receipts.prepare(payload,c.profile);if(!currentEdit&&contextKey(c)!==contextKey(context()))throw Error('Рабочий контекст изменился. Запрос не отправлен.');payload.requestId=receipt.id;await call(op,payload);receipts.confirmed(receipt);reset();status.textContent='Сообщение сохранено. Автоматический запуск только после проверки.';await refresh()}catch(e){status.textContent=String(e?.message||'Не удалось подтвердить сохранение. Проверьте список.')+' · Повтор с теми же параметрами использует тот же запрос.';await refresh()}finally{inFlight=false;for(const control of controls)control.disabled=false;syncTrigger()}
 }
 newButton.onclick=()=>{if(!inFlight)reset()};close.onclick=()=>{if(!inFlight)dlg.close()};dlg.addEventListener('cancel',e=>{if(inFlight)e.preventDefault()})
 open.onclick=async()=>{if(!available()||inFlight)return;reset();if(!dlg.open)dlg.showModal();await refresh()}
 api.event(e=>{
  if(e?.kind==='scheduled:change'){refresh();refreshBadge(true)}
  if(e?.kind==='scheduled:starting')notify('Запускается запланированное сообщение.')
  if(e?.kind==='scheduled:result'){onResult?.(e);notify(e.verified===true?'Запланированная задача завершена.':'Запланированная задача: проверьте чат.');refresh()}
 })
 return {sync(){open.hidden=!available();refreshBadge();if(dlg.open&&!inFlight)syncTrigger()},open(){open.click()}}
}
