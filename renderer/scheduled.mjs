const states={planned:'Запланировано','waiting-limit':'Ожидает лимита','waiting-network':'Ожидает сети','waiting-context':'Ожидает исходного проекта','waiting-busy':'Ожидает свободного агента',paused:'Приостановлено',starting:'Запускается',completed:'Выполнено',error:'Ошибка',cancelled:'Отменено',uncertain:'Проверьте чат'}
const editable=new Set(['planned','waiting-limit','waiting-network','waiting-context','waiting-busy','paused'])
export function mountScheduled({call,api,context,available,canCreate,notify,decide,onResult}){
 const el=(tag,attrs={},text='')=>{const x=document.createElement(tag);for(const [k,v] of Object.entries(attrs))x.setAttribute(k,v);x.textContent=text;return x}
 const open=el('button',{type:'button',id:'scheduledButton',title:'Запланированные сообщения','aria-label':'Запланированные сообщения'},'◷')
 const skills=document.getElementById('quickSkill');if(skills)skills.before(open);else document.getElementById('voiceButton')?.after(open)
 const badge=el('button',{type:'button',id:'scheduledChatBadge',class:'scheduled-chat-badge',hidden:'','aria-label':'Расписание текущего чата'})
 const taskState=document.getElementById('taskState')
 if(taskState)taskState.before(badge);else open.after(badge)
 badge.onclick=()=>open.click()
 const dlg=el('dialog',{class:'scheduled-dialog','aria-label':'Запланированные сообщения'})
 const heading=el('h2',{},'Запланированные сообщения'),close=el('button',{type:'button'},'Закрыть'),head=el('div',{class:'scheduled-head'});head.append(heading,close)
 const hint=el('p',{class:'scheduled-note'},'Запуск только в этом профиле и исходном проекте, с подтверждённой квотой. При выключенном ПК задачи не запускаются; после входа применяется выбранная политика пропущенного запуска. Приложение не меняет аккаунты и не обходит ограничения. Планируется только текст, без вложений.')
 const list=el('div',{class:'scheduled-list',role:'list'})
 const form=el('form',{class:'scheduled-form'}),caption=el('h3',{},'Новое сообщение'),scope=el('p',{class:'scheduled-scope'}),prompt=el('textarea',{rows:'4',maxlength:'100000',placeholder:'Промпт для автоматической отправки',required:''})
 const trigger=el('select',{'aria-label':'Условие запуска'});trigger.append(el('option',{value:'timer'},'В заданное время'),el('option',{value:'quota'},'После подтверждённого сброса 5-часового лимита'))
 const when=el('input',{type:'datetime-local','aria-label':'Дата и время (местное)'})
 const consent=el('input',{type:'checkbox',required:''}),label=el('label',{},'Подтверждаю автоматическую отправку этого промпта с указанной моделью и правами');label.prepend(consent)
 const save=el('button',{type:'submit'},'Запланировать'),newButton=el('button',{type:'button'},'Новое сообщение'),status=el('p',{role:'status',class:'scheduled-note'}),buttons=el('div',{class:'scheduled-controls'});buttons.append(save,newButton)
 form.append(caption,scope,prompt,trigger,when,label,buttons,status);dlg.append(head,hint,list,form);document.body.append(dlg)
 let currentEdit=null,loading=false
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
 function syncTrigger(){when.hidden=trigger.value!=='timer';when.required=trigger.value==='timer'}
 trigger.onchange=syncTrigger
 function target(){return currentEdit||context()}
 function reset(row=null){
  currentEdit=row;consent.checked=false;caption.textContent=row?'Редактировать / возобновить':'Новое сообщение'
  const c=target();scope.textContent=[c.profileName||c.profile||'Текущий профиль',c.projectName||c.root||'Проект не выбран',c.chatTitle||c.chatId||'Существующий чат не выбран',c.model||'Выберите модель',c.effort||'Выберите глубину',c.access==='write'?'Запись':'Только чтение'].join(' · ')
  prompt.value=row?.prompt||c.draft||'';trigger.value=row?.trigger||'timer';when.value=timeValue(row?.dueAt>Date.now()?row.dueAt:Date.now()+60000);syncTrigger()
  save.textContent=row?'Подтвердить новое расписание':'Запланировать';status.textContent=''
 }
 async function refresh(){
  if(loading||!dlg.open)return;loading=true
  try{
   const rows=await call('scheduled:list');list.replaceChildren()
   if(!rows.length)list.append(el('p',{class:'scheduled-note'},'Пока ничего не запланировано.'))
   for(const r of rows.slice().sort((a,b)=>b.createdAt-a.createdAt)){
    const card=el('article',{role:'listitem',class:'scheduled-card'})
    card.append(el('strong',{},states[r.status]||r.status),el('small',{},r.trigger==='queue'?'Когда освободится агент':(r.trigger==='quota'?'Проверить сброс и смещение после ': 'Запуск после ')+stamp(r.trigger==='quota'?r.resetAt+(r.offsetMinutes||0)*60000:r.dueAt)),el('p',{},r.prompt.slice(0,240)),el('small',{},r.message||''),el('small',{},[r.root,r.model,r.effort,r.access==='write'?'Запись':'Чтение'].join(' · ')))
    const actions=el('div',{class:'scheduled-controls'})
    if(editable.has(r.status)){
     const edit=el('button',{type:'button'},r.status==='paused'?'Возобновить':'Редактировать');edit.onclick=()=>reset(r);edit.hidden=r.strictReceipt===true;if(r.strictReceipt===true)actions.append(el('small',{class:'scheduled-note'},'Перенос и возобновление — в Командном центре.'))
     const cancel=el('button',{type:'button'},'Отменить');cancel.onclick=async()=>{try{await call('scheduled:cancel',{id:r.id,revision:r.revision});if(currentEdit?.id===r.id)reset();await refresh()}catch(e){notify(String(e.message||e))}}
     actions.append(edit,cancel)
    }
    if(r.status!=='starting'&&r.strictReceipt!==true){const del=el('button',{type:'button'},'Удалить');del.onclick=async()=>{if(!await decide('Удалить расписание?','Промпт не отправится автоматически. Удаляется только запись расписания.','Удалить','danger'))return;try{await call('scheduled:delete',{id:r.id});if(currentEdit?.id===r.id)reset();await refresh()}catch(e){notify(String(e.message||e))}};actions.append(del)}
    card.append(actions);list.append(card)
   }
  }catch(e){status.textContent=String(e?.message||'Расписание недоступно.')}finally{loading=false}
 }
 form.onsubmit=async e=>{
  e.preventDefault();if(!canCreate())return status.textContent='Нужны локальный режим, вход в Codex и свободный агент.'
  const c=target();if(!c.chatId||!c.model||!c.effort)return status.textContent='Выберите существующий чат, модель и глубину рассуждения.'
  if(!consent.checked)return
  const payload={id:currentEdit?.id,root:c.root,projectId:c.projectId,chatId:c.chatId,agent:c.agent,model:c.model,effort:c.effort,access:c.access,economy:c.economy===true,skipWorkspaceContext:c.skipWorkspaceContext===true,prompt:prompt.value,trigger:trigger.value,dueAt:new Date(when.value).getTime(),consent:true}
  save.disabled=true
  try{await call(currentEdit?'scheduled:edit':'scheduled:create',payload);reset();status.textContent='Сообщение сохранено. Автоматический запуск только после проверки.';await refresh()}catch(e){status.textContent=String(e?.message||'Не удалось сохранить сообщение.')}finally{save.disabled=false}
 }
 newButton.onclick=()=>reset();close.onclick=()=>dlg.close()
 open.onclick=async()=>{if(!available())return;reset();if(!dlg.open)dlg.showModal();await refresh()}
 api.event(e=>{
  if(e?.kind==='scheduled:change'){refresh();refreshBadge(true)}
  if(e?.kind==='scheduled:starting')notify('Запускается запланированное сообщение.')
  if(e?.kind==='scheduled:result'){onResult?.(e);notify(e.verified===true?'Запланированная задача завершена.':'Запланированная задача: проверьте чат.');refresh()}
 })
 return {sync(){open.hidden=!available();refreshBadge()},open(){open.click()}}
}
