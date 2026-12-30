// Real Chatik-managed read-only Codex workers; no simulated progress.
const ACTIVE=new Set(['queued','preparing','running','stopping'])
const STATUS={queued:'В очереди',preparing:'Подготовка',running:'Работает',stopping:'Останавливается',completed:'Готово',failed:'Ошибка',cancelled:'Остановлен',unknown:'Не подтверждён'}
const COLORS=new Set(['cyan','violet','amber','pink','green','blue']),ICONS=new Set(['orbit','diamond','pulse','prism','grid','ring']),ROLES=new Set(['research','review','test','design','analysis','helper'])
const ID=/^[A-Za-z0-9._:-]{1,128}$/
const validId=x=>typeof x==='string'&&ID.test(x),text=(x,n=24000)=>typeof x==='string'?x.slice(0,n):''
export function normalizeChild(r,s){
 if(!r||!s||!validId(r.id)||r.chatId!==s.chatId||r.projectId!==s.projectId||!Object.hasOwn(STATUS,r.status)||r.provider!=='codex'||r.access!=='read'||!ROLES.has(r.role))return null
 return {id:r.id,chatId:r.chatId,projectId:r.projectId,parentTurnId:validId(r.parentTurnId)?r.parentTurnId:null,source:r.source==='parent'?'parent':'user',role:r.role,label:text(r.label,80),color:COLORS.has(r.color)?r.color:'blue',icon:ICONS.has(r.icon)?r.icon:'ring',status:r.status,prompt:text(r.prompt,8000),result:text(r.result),model:text(r.model,64),startedAt:Number.isSafeInteger(r.startedAt)?r.startedAt:null,updatedAt:Number.isSafeInteger(r.updatedAt)?r.updatedAt:null,endedAt:Number.isSafeInteger(r.endedAt)?r.endedAt:null,terminalVerified:r.terminalVerified===true,stopRequested:r.stopRequested===true,truncated:r.truncated===true,events:(Array.isArray(r.events)?r.events:[]).slice(-32).filter(e=>e&&['started','updated','completed','failed'].includes(e.phase)).map(e=>({label:text(e.label,80),phase:e.phase,durationMs:Number.isSafeInteger(e.durationMs)&&e.durationMs>=0?e.durationMs:null,fileCount:Number.isSafeInteger(e.fileCount)&&e.fileCount>=0?e.fileCount:null}))}
}
export function elapsedChild(r,now=Date.now()){
 if(!Number.isSafeInteger(r?.startedAt)||r.startedAt>now)return ''
 const t=Math.max(0,Math.floor(((r.endedAt&&r.endedAt>=r.startedAt?r.endedAt:now)-r.startedAt)/1000)),h=Math.floor(t/3600),m=Math.floor(t%3600/60)
 return (h?h+':':'')+String(m).padStart(2,'0')+':'+String(t%60).padStart(2,'0')
}
export function mountSubagents({host,call,notify=()=>{},allowed=()=>true,selection=()=>({}),copyText=async t=>navigator.clipboard.writeText(t)}){
 if(!host||typeof call!=='function')return {select(){},event(){},refresh(){},clear(){}}
 const doc=host.ownerDocument,el=(tag,cls,t)=>{const n=doc.createElement(tag);if(cls)n.className=cls;if(t!==undefined)n.textContent=t;return n},button=(cls,t)=>{const b=el('button',cls,t);b.type='button';return b}
 let scope=null,rows=[],service=null,generation=0,flight=false,timer=null,formOpen=false,lastReady=null,opened=false
 const expanded=new Set()
 host.classList.add('subagent-panel','subagent-compact');host.hidden=true
 const trigger=button('subagent-trigger','Субагенты'),badge=el('span','subagent-badge'),popover=el('div','subagent-popover')
 badge.hidden=true;trigger.append(badge);trigger.setAttribute('aria-expanded','false');trigger.setAttribute('aria-haspopup','dialog');popover.setAttribute('role','dialog');popover.setAttribute('aria-label','Субагенты текущего чата');popover.setAttribute('popover','auto');popover.hidden=true;host.append(trigger,popover)
 const heading=el('div','subagent-head'),titles=el('div','subagent-title'),count=el('span','subagent-count',''),add=button('subagent-add','+ Субагент'),hint=el('div','subagent-hint'),form=el('div','subagent-form'),role=el('select','subagent-role'),prompt=el('textarea','subagent-prompt'),send=button('subagent-send','Запустить после подтверждения'),cancel=button('subagent-cancel','Закрыть'),actions=el('div','subagent-form-actions'),list=el('div','subagent-list')
 titles.append(el('strong',null,'Субагенты'),el('small',null,'Отдельные реальные задачи Codex'));heading.append(titles,count,add)
 role.setAttribute('aria-label','Роль субагента');prompt.setAttribute('aria-label','Поручение субагенту');prompt.placeholder='Что проверить или исследовать?';prompt.maxLength=8000;prompt.rows=3
 actions.append(cancel,send);form.append(role,prompt,el('small',null,'Только чтение. Отдельный запрос расходует лимиты Codex. Подтверждение обязательно.'),actions);popover.append(heading,hint,form,list)
 const exact=s=>!!scope&&!!s&&scope.chatId===s.chatId&&scope.projectId===s.projectId&&scope.profileId===s.profileId
 function times(){for(const n of list.querySelectorAll('[data-child-elapsed]'))n.textContent=elapsedChild(rows.find(x=>x.id===n.dataset.childElapsed))}
 function tick(){const a=opened&&rows.some(r=>ACTIVE.has(r.status));if(a&&timer===null)timer=setInterval(times,1000);else if(!a&&timer!==null){clearInterval(timer);timer=null}}
 function upsert(raw){const r=normalizeChild(raw,scope);if(!r)return;const i=rows.findIndex(x=>x.id===r.id);if(i<0){rows.push(r)}else {const old=rows[i];if(!ACTIVE.has(old.status)&&ACTIVE.has(r.status)||old.updatedAt&&r.updatedAt&&old.updatedAt>r.updatedAt)return;rows[i]=r}rows=rows.slice(-16)}
 function position(){
  if(!opened)return
  const r=trigger.getBoundingClientRect(),width=Math.min(410,Math.max(240,window.innerWidth-24)),room=Math.max(100,r.top-16)
  popover.style.width=width+'px';popover.style.maxHeight=Math.min(520,room)+'px'
  popover.style.left=Math.max(12,Math.min(window.innerWidth-width-12,r.right-width))+'px'
  popover.style.top=Math.max(8,r.top-popover.offsetHeight-8)+'px'
 }
 function close(focus=false){
  if(!opened)return
  opened=false;trigger.setAttribute('aria-expanded','false');try{if(popover.matches(':popover-open'))popover.hidePopover()}catch{}popover.hidden=true;tick()
  if(focus&&!host.hidden)trigger.focus({preventScroll:true})
 }
 trigger.onclick=()=>{
  if(host.hidden)return
  if(opened)return close(true)
  opened=true;trigger.setAttribute('aria-expanded','true');popover.hidden=false
  try{popover.showPopover?.()}catch{}
  render();position()
 }
 popover.addEventListener('toggle',e=>{if(e.newState==='closed'&&opened&&!popover.matches(':popover-open')){opened=false;popover.hidden=true;trigger.setAttribute('aria-expanded','false');tick()}})
 doc.addEventListener('pointerdown',e=>{if(opened&&!host.contains(e.target))close()},true)
 doc.addEventListener('keydown',e=>{if(opened&&e.key==='Escape'){e.preventDefault();close(true)}},true)
 window.addEventListener('resize',position)
 function render(){
  host.hidden=!scope||!allowed();if(host.hidden){if(timer!==null){clearInterval(timer);timer=null}return}
  const active=rows.filter(r=>ACTIVE.has(r.status)).length;count.textContent=active?active+' в работе':rows.length?rows.length+' задач':''
  badge.hidden=!active;badge.textContent=active?String(active):'';trigger.setAttribute('aria-label',active?'Субагенты: '+active+' в работе':'Субагенты текущего чата')
  if(!opened){tick();return}
  add.disabled=flight||!service?.available||!service.canStart||active>=(service?.maxActive||2);send.disabled=add.disabled||!prompt.value.trim();form.hidden=!formOpen
  hint.textContent=!service?'Проверяем доступность локального Codex…':!service.available?'Субагенты недоступны в этом режиме.':!service.canStart?'Запуск недоступен: активные правки, текущий запрос или лимит двух субагентов.':'Реальные Codex-процессы • только чтение • до двух одновременно'
  if(service?.roles){const previous=role.value;role.replaceChildren(...service.roles.filter(x=>ROLES.has(x.id)).map(x=>{const n=el('option',null,text(x.label,80));n.value=x.id;return n}));if([...role.options].some(x=>x.value===previous))role.value=previous}
  list.replaceChildren()
  for(const r of rows){
   const d=el('details','subagent-card subagent-'+r.color);d.dataset.childId=r.id;d.open=expanded.has(r.id);d.addEventListener('toggle',()=>{if(d.open)expanded.add(r.id);else expanded.delete(r.id)})
   const summary=el('summary','subagent-summary'),mark=el('span','subagent-mark subagent-icon-'+r.icon);mark.setAttribute('aria-hidden','true')
   const t=el('span','subagent-card-title'),clock=el('span','subagent-time',elapsedChild(r));clock.dataset.childElapsed=r.id
   t.append(el('strong',null,r.label||'Субагент'),el('small',null,(r.source==='parent'?'По запросу агента':'По запросу пользователя')+(r.model?' · '+r.model:'')))
   summary.append(mark,t,el('span','subagent-status '+(ACTIVE.has(r.status)?'is-active':''),STATUS[r.status]),clock)
   const body=el('div','subagent-card-body');body.append(el('div','subagent-prompt-text',r.prompt))
   if(r.events.length){const feed=el('div','subagent-feed');for(const e of r.events){const line=el('div','subagent-feed-row');line.append(el('span',null,e.label||'Действие'),el('small',null,({started:'начато',updated:'в работе',completed:'завершено',failed:'ошибка'})[e.phase]));if(e.durationMs!==null)line.append(el('small',null,Math.round(e.durationMs/1000)+' с'));if(e.fileCount!==null)line.append(el('small',null,e.fileCount+' файлов'));feed.append(line)}body.append(feed)}
   if(r.result){body.append(el('pre','subagent-result',r.result));const b=button('subagent-copy',r.status==='completed'&&r.terminalVerified?'Копировать результат':'Копировать частичный текст');b.onclick=async()=>{try{await copyText(r.result);notify('Текст скопирован')}catch{notify('Не удалось скопировать текст')}};body.append(b)}
   if(r.truncated)body.append(el('small','subagent-warning','Показан ограниченный объём результата.'))
   if(['completed','cancelled','unknown'].includes(r.status)&&!r.terminalVerified)body.append(el('small','subagent-warning','Завершение провайдером не подтверждено.'))
   if(ACTIVE.has(r.status)){const stop=button('subagent-stop','Остановить только этого субагента');stop.disabled=r.stopRequested||r.status==='stopping';stop.onclick=async()=>{const pin={...scope};stop.disabled=true;try{const result=await call('subagents:stop',{chatId:pin.chatId,projectId:pin.projectId,id:r.id});if(exact(pin)){upsert(result);render()}}catch{if(exact(pin)){notify('Не удалось остановить субагента');render()}}};body.append(stop)}
   d.append(summary,body);list.append(d)
  }
  tick();position()
 }
 async function refresh(){
  if(!scope||!allowed())return;const pin={...scope},seq=generation
  try{const x=await call('subagents:state',{chatId:pin.chatId,projectId:pin.projectId});if(seq!==generation||!exact(pin))return;service=x;for(const row of Array.isArray(x?.rows)?x.rows:[])upsert(row);render()}catch{if(seq===generation&&exact(pin)){service={available:false,canStart:false};render()}}
 }
 async function select(next,history=[],ready=Promise.resolve(true)){
  if(!next||!allowed()||!validId(next.chatId)||!validId(next.projectId)||!validId(next.profileId)){clear();return}
  if(exact(next)){for(const r of history)upsert(r);render();if(ready!==lastReady){lastReady=ready;try{if(await ready&&exact(next))await refresh()}catch{}}return}
  const seq=++generation;close();scope={...next};service=null;rows=[];expanded.clear();formOpen=false;flight=false;prompt.value='';lastReady=ready
  for(const r of history)upsert(r);render();try{if(await ready&&seq===generation&&exact(next))await refresh();else if(seq===generation){service={available:false,canStart:false};render()}}catch{}
 }
 function clear(){++generation;close();scope=null;rows=[];service=null;lastReady=null;formOpen=false;prompt.value='';expanded.clear();flight=false;host.hidden=true;badge.hidden=true;badge.textContent='';if(timer!==null){clearInterval(timer);timer=null}}
 function event(e){if(e?.kind!=='subagent:change'||!scope||e.chatId!==scope.chatId||e.projectId!==scope.projectId||!allowed())return;const prev=rows.find(r=>r.id===e.child?.id)?.status;upsert(e.child);render();if(prev&&ACTIVE.has(prev)&&!ACTIVE.has(e.child?.status))void refresh()}
 add.onclick=()=>{if(add.disabled)return;formOpen=!formOpen;render();if(formOpen)prompt.focus()};cancel.onclick=()=>{formOpen=false;render()};prompt.oninput=()=>{send.disabled=add.disabled||!prompt.value.trim()}
 send.onclick=async()=>{if(!scope||flight||!service?.canStart||!prompt.value.trim()||!ROLES.has(role.value))return;const pin={...scope},seq=generation,input={chatId:pin.chatId,projectId:pin.projectId,role:role.value,prompt:prompt.value.trim(),...selection()};flight=true;render();try{const r=await call('subagents:start',input);if(seq===generation&&exact(pin)){if(r.child){upsert(r.child);prompt.value='';formOpen=false}render();await refresh()}}catch{if(seq===generation&&exact(pin))notify('Субагент не запущен. Проверьте проект, права и состояние Codex.')}finally{if(seq===generation){flight=false;render()}}}
 return {select,event,refresh,clear}
}
