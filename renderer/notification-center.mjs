/* One inbox view, two scoped entry points. Main is sole journal/read authority. */
const e=(tag,cls='',text='')=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!=='')n.textContent=String(text);return n}
const btn=(text,action,cls='nc-action')=>{const b=e('button',cls,text);b.type='button';b.onclick=action;return b}
const labels={'task-completed':'Задача завершена','task-error':'Ошибка задачи','task-cancelled':'Задача отменена','task-unknown':'Исход задачи не подтверждён','quota-reached':'Лимит достигнут','quota-restored':'Лимит восстановлен','alarm-ringing':'Будильник','alarm-missed':'Будильник пропущен','proxy-outage':'Прокси недоступен','proxy-restored':'Связь восстановлена','proxy-expired':'Срок прокси истёк','proxy-replaced':'Замена прокси подтверждена'}
const severity={info:'Информация',warning:'Внимание',high:'Важно'},source={agent:'Агент',provider:'Провайдер',alarm:'Будильник',proxy:'Прокси'}
const stamp=v=>Number.isFinite(v)?new Date(v).toLocaleString('ru-RU'):'Время не подтверждено'
const arr=v=>Array.isArray(v)?v:[]
function options(s,a){const old=s.value;s.replaceChildren(...a.map(([v,t])=>{const o=e('option','',t);o.value=v;return o}));s.value=a.some(x=>x[0]===old)?old:a[0]?.[0]||''}
export function mountNotificationCenter({host,localBadge,globalBadge,localButton,globalButton,call,profiles,profileId,allowed,openChat,openProfile,notify=()=>{},compactPreview=false}){
 const section=e('section','nc'),head=e('header','nc-head'),title=e('div'),heading=e('h3','','Уведомления'),subtitle=e('p','nc-help','Один журнал · локальные и разрешённые общие события.');title.append(heading,subtitle)
 const actions=e('div','nc-actions'),refresh=btn('Обновить',()=>load(true)),markAll=btn('Прочитать все доступные',()=>action('notifications:read',{scope,all:true}));const toggle=btn('Все уведомления',()=>{expanded=!expanded;if(!expanded)for(const x of [profile,type,level,read,period])x.value='';draw()});actions.append(refresh,markAll,toggle);toggle.hidden=!compactPreview;head.append(title,actions)
 const tabs=e('nav','nc-tabs'),local=btn('Этот профиль',()=>setScope('local')),global=btn('Все разрешённые',()=>setScope('all'));tabs.append(local,global)
 const controls=e('div','nc-controls')
 const select=(name,values)=>{const label=e('label','nc-field',name),s=e('select');s.setAttribute('aria-label',name);options(s,values);label.append(s);controls.append(label);s.onchange=draw;return s}
 const profile=select('Профиль',[['','Все']]),type=select('Событие',[['','Все типы'],...Object.entries(labels)]),level=select('Важность',[['','Все'],...Object.entries(severity)]),read=select('Чтение',[['','Все'],['unread','Непрочитанные'],['read','Прочитанные']]),period=select('Период',[['','Весь журнал'],['86400000','24 часа'],['604800000','7 дней'],['2592000000','30 дней']])
 const privacy=e('div','nc-privacy'),share=btn('Разрешить общую ленту',()=>action('notifications:sharing',{enabled:!snapshot?.sharing})),threshold=e('select');threshold.setAttribute('aria-label','Порог недоступности прокси');options(threshold,[['10','10 минут'],['20','20 минут'],['30','30 минут']]);threshold.onchange=()=>action('notifications:settings',{proxyMinutes:Number(threshold.value)})
 privacy.append(share,e('span','nc-help','Общая лента: только тип события, профиль и время, без текста чатов или файлов.'),e('label','nc-help','Подтверждённая недоступность прокси:'),threshold)
 const note=e('p','nc-note','Данные не получены'),rows=e('div','nc-rows');note.setAttribute('role','status');section.append(head,tabs,controls,privacy,note,rows);host.append(section)
 let scope='all',snapshot=null,names=new Map(),seq=0,busy=false,opened=false,last=0,badgeTimer=null,loading=false,expanded=!compactPreview
 const available=()=>allowed()
 function badge(el,n,button){if(!el)return;el.hidden=!Number.isSafeInteger(n)||n<=0;el.textContent=el.hidden?'':n>99?'99+':String(n);if(button)button.setAttribute('aria-label',button===localButton?'Уведомления текущего профиля'+(n>0?', непрочитанных '+n:''):'Командный центр'+(n>0?', непрочитанных '+n:''))}
 function badges(data){badge(localBadge,data?.healthy===true?data.localUnread:null,localButton);badge(globalBadge,data?.healthy===true?data.allUnread:null,globalButton)}
 function draw(){
  controls.hidden=privacy.hidden=tabs.hidden=!expanded;markAll.hidden=!expanded;toggle.textContent=expanded?'Свернуть уведомления':'Все уведомления';toggle.setAttribute('aria-expanded',String(expanded));
  local.setAttribute('aria-pressed',String(scope==='local'));global.setAttribute('aria-pressed',String(scope==='all'));global.disabled=!snapshot?.sharingAvailable;profile.disabled=scope==='local';share.hidden=!snapshot?.sharingAvailable;share.disabled=busy||!snapshot?.healthy;share.textContent=snapshot?.sharing?'Отключить общую ленту':'Разрешить общую ленту профиля';share.setAttribute('aria-pressed',String(!!snapshot?.sharing));threshold.disabled=busy||!snapshot?.healthy;if([10,20,30].includes(snapshot?.proxyMinutes))threshold.value=String(snapshot.proxyMinutes)
  markAll.disabled=busy||!snapshot?.healthy||!(scope==='local'?snapshot.localUnread:snapshot.allUnread);refresh.disabled=loading||busy;rows.replaceChildren()
  if(!snapshot?.healthy){note.textContent='Журнал недоступен или ещё не подтверждён.';return}
  note.textContent=scope==='local'?'Только события текущего профиля.':'Текущий профиль и свежие разрешённые события остальных профилей.'
  const raw=arr(snapshot.events),from=period.value?Date.now()-Number(period.value):0
  options(profile,[['','Все'],...new Set(raw.map(x=>x.profileId))].map(x=>Array.isArray(x)?x:[x,names.get(x)||'Рабочий профиль']))
  const filtered=raw.filter(x=>Object.hasOwn(labels,x.type)&&Object.hasOwn(severity,x.severity)&&(scope==='local'?x.local===true:!profile.value||x.profileId===profile.value)&&(!type.value||x.type===type.value)&&(!level.value||x.severity===level.value)&&(!read.value||(read.value==='read')===x.read)&&Number.isFinite(x.at)&&x.at>=from)
  for(const x of filtered.sort((a,b)=>b.at-a.at).slice(0,expanded?200:3)){const row=e('article','nc-row');row.dataset.severity=x.severity;row.dataset.read=String(!!x.read);const text=e('div','nc-text');text.append(e('strong','',labels[x.type]),e('small','', (x.local?'Этот профиль':names.get(x.profileId)||'Рабочий профиль')+' · '+stamp(x.at)+' · '+(source[x.source]||'Источник неизвестен')+(x.provider?' · '+x.provider:'')+(x.region?' · '+x.region:'')),e('span','nc-level',severity[x.severity]+' · '+(x.read?'Прочитано':'Новое')))
   const rowActions=e('div','nc-row-actions');if(!x.read)rowActions.append(btn('Прочитать',()=>action('notifications:read',{scope,eventId:x.eventId})))
   if(x.local&&x.chatId&&x.projectId&&openChat)rowActions.append(btn('Открыть чат',()=>openChat({profileId:profileId(),projectId:x.projectId,chatId:x.chatId})))
   else if(!x.local&&openProfile)rowActions.append(btn('Открыть профиль',()=>openProfile(x.profileId)))
   row.append(text,rowActions);rows.append(row)}
  if(!filtered.length)rows.append(e('p','nc-help','Нет доступных событий по выбранным фильтрам.'));else if(expanded&&filtered.length>200)rows.append(e('p','nc-help','Показаны 200 последних событий; уточните фильтр.'))
 }
 async function load(force=false){if(!available()||busy||loading||!opened&&!force||!force&&Date.now()-last<5000)return;const g=++seq;loading=true;refresh.disabled=true
  try{const [data,roster]=await Promise.all([call('notifications:list',{scope:opened?scope:'local'}),opened?Promise.resolve(profiles?.()).catch(()=>[]):[]]);if(g!==seq||!available())return;names=new Map(arr(roster?.profiles??roster).map(p=>[p.id||p.profileId,p.name||'Рабочий профиль']));snapshot=data;badges(data);last=Date.now();if(opened)draw()}
  catch{if(g===seq){snapshot=null;badges(null);if(opened)draw()}}finally{if(g===seq){loading=false;if(opened)draw()}}}
 async function action(op,a){if(!opened||!available()||busy)return;const g=++seq;busy=true;loading=false;draw()
  try{const v=await call(op,a);if(g!==seq||!available())return;snapshot=v;badges(v);last=0}
  catch(err){if(g===seq)notify('Уведомления: '+String(err?.message||err).slice(0,150))}finally{if(g===seq){busy=false;draw();load(true)}}}
 function setScope(value){if(value!=='all'&&value!=='local')return;scope=value;profile.value='';last=0;snapshot=null;++seq;loading=false;busy=false;draw();load(true)}
 function start(){if(!badgeTimer)badgeTimer=setInterval(()=>{if(available())load(true)},15000);if(localButton)localButton.hidden=!available();load(true)}
 function clear(){++seq;opened=false;loading=false;busy=false;snapshot=null;names.clear();badges(null);clearInterval(badgeTimer);badgeTimer=null;if(localButton)localButton.hidden=true;draw()}
 draw()
 return {activate(value='all'){opened=true;if(compactPreview){expanded=value==='local';if(!expanded)for(const x of [profile,type,level,read,period])x.value=''}setScope(value)},deactivate(){opened=false;snapshot=null;rows.replaceChildren();++seq;loading=false;busy=false},refresh:()=>load(false),event(){last=0;load(true)},sync:start,clear,section}
}
