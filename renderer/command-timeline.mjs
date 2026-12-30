// Read-only 24-hour timeline of actual profile/target/schedule metadata.
// No predicted provider resets or cross-profile scheduled authority.
const DAY=86400000,MIN=60000,FRESH=45000;
const arr=x=>Array.isArray(x)?x:[];
const n=x=>Number.isSafeInteger(x)&&x>0;
const id=x=>x?.profileId||x?.id;
const statusLabels={planned:'Запланировано','waiting-limit':'Ждёт лимит','waiting-network':'Ждёт сети','waiting-context':'Ждёт исходного проекта','waiting-busy':'Ждёт свободного агента',paused:'Приостановлено',starting:'Запускается',completed:'Выполнено',error:'Ошибка',cancelled:'Отменено',uncertain:'Исход неизвестен'};
const active=new Set(['working','thinking','reading','editing','checking','tool','approval','responding','started','running','active']);
const safe=(v,f='Неизвестно')=>typeof v==='string'&&v.trim()?v.replace(/[\x00-\x1f\x7f]/g,' ').slice(0,120):f;
const usable=(s,now)=>!!s&&s.authorized!==false&&s.stale!==true&&s.fresh!==false&&n(s.lastSeen??s.asOf??s.updatedAt)&&Math.abs(now-(s.lastSeen??s.asOf??s.updatedAt))<=FRESH;
const clock=t=>n(t)?new Date(t).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'}):'—';
const full=t=>n(t)?new Date(t).toLocaleString('ru-RU',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}):'Не подтверждено';
export function buildTimeline({now=Date.now(),profileId,roster,targets,schedules}){
 const end=now+DAY,allowedIds=new Set(arr(targets).map(id).filter(Boolean));if(profileId)allowedIds.add(profileId);
 const source=new Map(arr(roster).filter(p=>allowedIds.has(id(p))).map(p=>[id(p),p]));
 if(profileId&&!source.has(profileId))source.set(profileId,{id:profileId,name:'Текущий профиль',current:true});
 for(const t of arr(targets))if(allowedIds.has(id(t))&&!source.has(id(t)))source.set(id(t),{id:id(t),name:'Разрешённый профиль'});
 const lanes=[];
 for(const [pid,p] of source){
  const local=pid===profileId,t=arr(targets).find(x=>id(x)===pid),live=p.live||p.statusInfo||null;
  const fresh=usable(live,now)&&p.running!==false;
  const quotas=['5 часов','7 дней'].map(label=>{
   const q=fresh?arr(live.quotas).find(x=>x.label===label):null;
   const good=q&&Number.isFinite(q.remainingPercent)&&q.remainingPercent>=0&&q.remainingPercent<=100;
   const reset=good&&n(q.resetAt)&&q.resetAt>now?q.resetAt:null;
   return {label,remaining:good?q.remainingPercent:null,resetAt:reset,confirmed:!!reset,inside:!!reset&&reset<=end};
  });
  const tasks=[];
  if(t&&t.stale!==true)for(const project of arr(t.projects))for(const c of arr(project.chats)){
   if(c.turnId&&active.has(c.status)){
    const start=fresh&&live.task?.projectId===project.projectId&&live.task?.chatId===c.chatId&&n(live.startedAt)&&live.startedAt<=now?live.startedAt:null;
    tasks.push({projectId:project.projectId,chatId:c.chatId,turnId:c.turnId,title:safe(c.title,'Чат'),projectName:safe(project.name,'Проект'),state:c.status,startedAt:start});
   }
  }
  const plan=local?arr(schedules).filter(s=>s.profileId===profileId).map(s=>{
   const due=n(s.eligibleAt)?s.eligibleAt:s.trigger==='quota'&&n(s.resetAt)?s.resetAt+(s.offsetMinutes||0)*MIN:n(s.dueAt)?s.dueAt:null;
   return {...s,eligibleAt:due,inside:!!due&&due<=end,projected:s.trigger==='quota',position:due?Math.max(0,Math.min(1,(due-now)/DAY)):null};
  }):[];
  lanes.push({id:pid,name:safe(p.name,local?'Текущий профиль':'Разрешённый профиль'),local,fresh,quotas,tasks,plan});
 }
 return {now,end,lanes:lanes.sort((a,b)=>Number(b.local)-Number(a.local)),scope:profileId};
}
function e(tag,cls='',txt=''){const x=document.createElement(tag);if(cls)x.className=cls;if(txt!=='')x.textContent=String(txt);return x}
const btn=(txt,f,cls='ct-action')=>{const b=e('button',cls,txt);b.type='button';b.onclick=f;return b};
function select(label,opts){const wrap=e('label','ct-field',label),s=e('select');s.setAttribute('aria-label',label);for(const [v,t] of opts){const o=e('option','',t);o.value=v;s.append(o)}wrap.append(s);return{wrap,s}}
const dateValue=t=>new Date(t-new Date(t).getTimezoneOffset()*60000).toISOString().slice(0,16);
export function mountCommandTimeline({host,call,notify=()=>{},allowed=()=>true,profileId,openChat,openProfile,now=Date.now}){
 const section=e('section','ct-section'),heading=e('div','ct-heading'),title=e('div');title.append(e('p','ct-kicker','РАСПИСАНИЕ'),e('h3','','Ближайшие 24 часа'),e('p','ct-help','Подтверждённые сбросы и фактические задачи. Запуск только при открытом исходном профиле и свежей проверке.'))
 const refresh=btn('Обновить',()=>load()),legend=e('div','ct-legend');legend.append(e('span','ct-legend-real','● Сброс подтверждён'),e('span','ct-legend-plan','◆ План / условие'),e('span','ct-legend-unknown','— Неизвестно'));heading.append(title,refresh)
 const axes=e('div','ct-axis'),lanes=e('div','ct-lanes'),message=e('p','ct-help');message.setAttribute('role','status')
 const editor=e('form','ct-editor'),editTitle=e('strong','','Перенос задания'),editScope=e('p','ct-help');
 const trigger=select('Условие',[['queue','В очередь'],['timer','В заданное время'],['quota','После подтверждённого сброса']])
 const whenLabel=e('label','ct-field','Дата и время (местное)'),when=e('input');when.type='datetime-local';when.setAttribute('aria-label','Дата переноса');whenLabel.append(when)
 const offsetLabel=e('label','ct-field','Через минут после сброса'),offset=e('input');offset.type='number';offset.min='0';offset.max='180';offset.step='1';offset.value='5';offset.setAttribute('aria-label','Смещение после сброса');offsetLabel.append(offset)
 const missed=select('Если ПК был закрыт',[['pause','Приостановить и спросить'],['run-when-open','Запустить после входа и проверки']])
 const fields=e('div','ct-edit-fields');fields.append(trigger.wrap,whenLabel,offsetLabel,missed.wrap)
 const buttons=e('div','ct-edit-actions'),save=e('button','ct-primary','Подтвердить перенос');save.type='submit';buttons.append(btn('Закрыть',()=>closeEditor()),save)
 editor.append(editTitle,editScope,fields,buttons);editor.hidden=true;section.append(heading,legend,axes,lanes,message,editor);host.append(section)
 let data={roster:[],targets:[],schedules:[]},model=null,editing=null,loaded=false,busy=false,epoch=0,activeUI=false,drag=null;
 function syncEdit(){whenLabel.hidden=trigger.s.value!=='timer';when.required=trigger.s.value==='timer';offsetLabel.hidden=trigger.s.value!=='quota'}
 trigger.s.onchange=syncEdit;
 function closeEditor(){editing=null;editor.hidden=true}
 function say(x){message.textContent=x||''}
 function openEditor(row,due){
  if(!row.editable||row.profileId!==profileId())return;
  editing={id:row.id,revision:row.revision,profileId:row.profileId};editTitle.textContent='Перенести поручение';editScope.textContent=safe(row.projectName)+' / '+safe(row.chatTitle)+' · '+safe(row.promptPreview,'Без текста')
  trigger.s.value=due?'timer':row.trigger;when.value=dateValue(due||Math.max(now()+MIN,row.dueAt||row.eligibleAt||now()+5*MIN));offset.value=String(row.offsetMinutes||0);missed.s.value=row.missedPolicy==='run-when-open'?'run-when-open':'pause';syncEdit();editor.hidden=false;trigger.s.focus();
 }
 async function load(){
  if(!activeUI||!allowed()||busy)return;const g=epoch;busy=true;refresh.disabled=true;
  try{const r=await call('command-center:schedule-list',{});if(g!==epoch||!activeUI||!allowed())return;
   if(r?.profileId!==profileId())throw Error('scope');data={...data,schedules:arr(r.rows)};loaded=true;draw();
  }catch{if(g===epoch){loaded=false;data={...data,schedules:[]};draw();say('Расписание текущего профиля недоступно.')}}finally{if(g===epoch){busy=false;refresh.disabled=false}}
 }
 async function mutate(op,payload){
  if(!activeUI||!allowed()||busy)return false;const g=epoch;busy=true;save.disabled=true;
  try{const r=await call(op,payload);if(g!==epoch||!activeUI||!allowed())return false;
   if(!r?.ok){say(r?.state==='cancelled'?'Изменение не подтверждено.':'Результат не подтверждён.');return false}
   if(r.row){data={...data,schedules:[...data.schedules.filter(x=>x.id!==r.row.id),r.row]};loaded=true;draw()}
   say(op.endsWith('cancel')?'Ожидающее поручение отменено.':'Расписание обновлено; запуск только после проверки.');closeEditor();return true
  }catch(err){if(g===epoch)say(safe(err?.message,'Действие недоступно.'));return false}finally{if(g===epoch){busy=false;save.disabled=false}}
 }
 editor.onsubmit=async ev=>{ev.preventDefault();if(!editing||editing.profileId!==profileId())return closeEditor();
  const dueAt=new Date(when.value).getTime(),off=Number(offset.value);
  if(trigger.s.value==='timer'&&(!Number.isFinite(dueAt)||dueAt<=now()))return say('Выберите будущее время.');
  if(trigger.s.value==='quota'&&(!Number.isInteger(off)||off<0||off>180))return say('Смещение 0–180 минут.');
  await mutate('command-center:schedule-edit',{id:editing.id,revision:editing.revision,requestId:crypto.randomUUID(),trigger:trigger.s.value,...(trigger.s.value==='timer'?{dueAt}:{}),...(trigger.s.value==='quota'?{offsetMinutes:off}:{}),missedPolicy:missed.s.value});
 }
 function marker(track,pos,label,cls,act){
  const m=btn(label,act||(()=>{}),'ct-marker '+cls);m.style.left=(pos*100).toFixed(3)+'%';m.title=label;if(!act)m.disabled=true;track.append(m);return m
 }
 function draw(){
  model=buildTimeline({now:now(),profileId:profileId(),...data});axes.replaceChildren();lanes.replaceChildren();
  for(let i=0;i<=6;i++){const t=model.now+i*4*60*MIN;const slot=e('span','',i===0?'Сейчас':clock(t));axes.append(slot)}
  for(const lane of model.lanes){
   const item=e('article','ct-lane'),head=e('header','ct-lane-head'),label=e('strong','',lane.name),badges=e('div','ct-quota-badges');
   for(const q of lane.quotas){const b=e('span','ct-quota-badge',q.label+' · '+(q.remaining===null?'—':Math.round(q.remaining)+'%')+' · '+(q.confirmed?'сброс '+full(q.resetAt):'сброс неизвестен'));b.dataset.known=String(q.confirmed);if(q.remaining===0)b.dataset.critical='true';badges.append(b)}
   head.append(label,badges);item.append(head);
   const track=e('div','ct-track');track.setAttribute('aria-label','Горизонт 24 часа · '+lane.name);item.append(track)
   for(let i=1;i<6;i++){const tick=e('i','ct-tick');tick.style.left=(i/6*100)+'%';track.append(tick)}
   for(const q of lane.quotas)if(q.inside){marker(track,(q.resetAt-model.now)/DAY,'● '+q.label+' '+clock(q.resetAt),'ct-reset',null)}
   const localPlan=lane.plan.filter(x=>x.editable||x.status==='starting')
   for(const row of localPlan.filter(x=>x.inside&&x.position!==null)){
    const m=marker(track,row.position,'◆ '+clock(row.eligibleAt),'ct-plan'+(row.projected?' ct-projected':''),()=>openEditor(row));
    m.title=safe(row.chatTitle)+' · '+(row.projected?'Условие, не обещание запуска':'План')+' · '+full(row.eligibleAt)
    if(row.editable&&row.trigger==='timer'){
     m.draggable=true;m.ondragstart=ev=>{drag={id:row.id,revision:row.revision,profileId:row.profileId};ev.dataTransfer?.setData('text/plain','chatik-schedule');if(ev.dataTransfer)ev.dataTransfer.effectAllowed='move'}
     m.ondragend=()=>{drag=null}
    }
   }
   if(lane.local){track.ondragover=ev=>{if(drag?.profileId===profileId()){ev.preventDefault();if(ev.dataTransfer)ev.dataTransfer.dropEffect='move'}};
    track.ondrop=ev=>{ev.preventDefault();const d=drag;drag=null;if(!d||d.profileId!==profileId())return;const row=localPlan.find(x=>x.id===d.id&&x.revision===d.revision&&x.trigger==='timer'&&x.editable);if(!row)return;
     const rect=track.getBoundingClientRect();if(!(rect.width>0))return;const frac=Math.max(0,Math.min(1,(ev.clientX-rect.left)/rect.width));const t=Math.max(now()+5*MIN,Math.round((model.now+frac*DAY)/(5*MIN))*5*MIN);openEditor(row,t);say('Проверьте и подтвердите новое время.');}
   }
   const rows=e('div','ct-lane-rows');
   for(const task of lane.tasks){const r=e('article','ct-row');r.append(e('strong','',task.projectName+' / '+task.title),e('small','',task.startedAt?'Активно с '+full(task.startedAt):'Активная задача · время начала неизвестно'));if(lane.local&&openChat)r.append(btn('Открыть чат',()=>openChat({profileId:lane.id,projectId:task.projectId,chatId:task.chatId,turnId:task.turnId})));else if(!lane.local&&openProfile)r.append(btn('Открыть профиль',()=>openProfile(lane.id)));rows.append(r)}
   for(const s of lane.plan.slice().sort((a,b)=>(a.eligibleAt||Infinity)-(b.eligibleAt||Infinity))){
    const r=e('article','ct-row');r.dataset.status=s.status;
    const desc=s.trigger==='queue'?'Очередь · когда свободно':s.projected?(s.offsetMinutes||0)+' мин после подтверждённого сброса · не гарантия':full(s.eligibleAt);
    r.append(e('strong','',safe(s.projectName)+' / '+safe(s.chatTitle)),e('small','',(statusLabels[s.status]||'Неизвестно')+' · '+desc),e('span','ct-prompt',safe(s.promptPreview,'Промпт скрыт')));
    if(s.editable){const acts=e('div','ct-row-actions');acts.append(btn('Перенести',()=>openEditor(s)),btn('Отменить',()=>mutate('command-center:schedule-cancel',{id:s.id,revision:s.revision})));r.append(acts)}
    rows.append(r);
   }
   if(!rows.children.length)rows.append(e('p','ct-help',lane.local?(loaded?'Нет активных или запланированных задач.':'Расписание ещё не подтверждено.'):'Нет подтверждённых активных задач; планирование в этом профиле не расширено.'));
   item.append(rows);lanes.append(item)
  }
  if(!model.lanes.length)lanes.append(e('p','ct-help','Нет разрешённых данных по профилям.'));
 }
 function update(value){if(value?.roster)data={...data,roster:arr(value.roster)};if(value?.targets)data={...data,targets:arr(value.targets)};if(Array.isArray(value?.schedules)){data={...data,schedules:value.schedules};loaded=true}draw()}
 return {activate(){activeUI=true;epoch++;draw();load()},deactivate(){activeUI=false;epoch++;busy=false;refresh.disabled=false;save.disabled=false;closeEditor()},clear(){activeUI=false;epoch++;busy=false;loaded=false;data={roster:[],targets:[],schedules:[]};closeEditor();draw()},update,refresh:load};
}

