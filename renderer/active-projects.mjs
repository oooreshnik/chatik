// Read-only current-profile active-project indicator. No persistence or model calls.
const ID=/^[A-Za-z0-9._:-]{1,128}$/;
const statusLabels={
 queued:'В очереди',preparing:'Подготовка',starting:'Запуск',running:'Работает',working:'Работает',started:'Работает',
 stopping:'Останавливается',cancelling:'Отмена',canceling:'Отмена',waiting:'Ожидание',unknown:'Состояние неизвестно',
 reading:'Читает',editing:'Вносит правки',testing:'Проверяет',thinking:'Думает',tool:'Выполняет инструмент',
 pending:'Ожидает запуска',active:'Работает',approval:'Ожидает подтверждения',responding:'Формирует ответ',checking:'Проверяет'
};
const actionLabels={
 prepare:'Подготовка',preparing:'Подготовка',start:'Запуск',starting:'Запуск',read:'Читает',reading:'Читает',
 write:'Вносит правки',edit:'Вносит правки',editing:'Вносит правки',test:'Проверяет',testing:'Проверяет',
 tool:'Выполняет инструмент',thinking:'Думает',waiting:'Ожидание',running:'Работает',stop:'Останавливается',
 stopping:'Останавливается',unknown:'Состояние неизвестно',approval:'Ожидает подтверждения',responding:'Формирует ответ',checking:'Проверяет',working:'Работает',
 command:'Выполняет команду',file:'Работает с файлами',mcp:'Инструмент MCP',plan:'Работает по плану',context:'Обновляет контекст',model:'Состояние модели',warning:'Предупреждение',hook:'Служебное действие',web:'Веб-поиск',agent:'Работа агента','image-view':'Просматривает изображение','image-generation':'Создаёт изображение'
};
const providerLabels={codex:'Codex',claude:'Claude',light:'Чатик Lite',gemini:'Gemini'};
const clean=(x,n)=>typeof x==='string'?x.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,' ').trim().slice(0,n):'';
const id=x=>typeof x==='string'&&ID.test(x);
const stamp=x=>Number.isSafeInteger(x)&&x>0?x:null;
const label=(map,x,fallback='')=>typeof x==='string'&&Object.hasOwn(map,x)?map[x]:fallback;
export function normalizeActiveProjects(input){
 if(!input||input.known!==true||!Array.isArray(input.rows)||input.rows.length>128)return {known:false,rows:[]};
 const rows=[],keys=new Set(),turns=new Set();
 for(const row of input.rows){
  if(!row||![row.projectId,row.chatId,row.turnId].every(id))return {known:false,rows:[]};
  const key=row.projectId+'\u0000'+row.chatId+'\u0000'+row.turnId;
  if(keys.has(key))continue;
  if(turns.has(row.turnId))return {known:false,rows:[]}; // conflicting identity, not a smaller invented count
  keys.add(key);turns.add(row.turnId);
  rows.push({projectId:row.projectId,projectName:clean(row.projectName,96)||'Проект',chatId:row.chatId,
   chatTitle:clean(row.chatTitle,110)||'Чат',turnId:row.turnId,provider:label(providerLabels,row.provider),
   status:label(statusLabels,row.status,'Состояние неизвестно'),action:label(actionLabels,row.action),
   startedAt:stamp(row.startedAt),updatedAt:stamp(row.updatedAt)});
 }
 return {known:true,rows};
}
export function groupActiveProjects(snapshot){
 const map=new Map();
 for(const r of snapshot.rows||[]){
  if(!map.has(r.projectId))map.set(r.projectId,{projectId:r.projectId,name:r.projectName,rows:[]});
  map.get(r.projectId).rows.push(r);
 }
 return [...map.values()];
}
export function activeProjectLabel(n){
 if(!Number.isSafeInteger(n)||n<0)return 'Статус неизвестен';
 if(n===0)return 'Нет активных проектов';
 const mod=n%100,k=n%10;
 if(k===1&&mod!==11)return n+' проект работает';
 if(k>=2&&k<=4&&(mod<12||mod>14))return n+' проекта работают';
 return n+' проектов работают';
}
export function elapsedLabel(startedAt,now=Date.now()){
 if(!Number.isSafeInteger(startedAt)||!Number.isFinite(now)||startedAt>now)return 'Время неизвестно';
 const seconds=Math.floor((now-startedAt)/1000);
 if(seconds<0||seconds>30*86400)return 'Время неизвестно';
 const pad=n=>String(n).padStart(2,'0'),h=Math.floor(seconds/3600),m=Math.floor(seconds%3600/60),s=seconds%60;
 return h?h+':'+pad(m)+':'+pad(s):pad(m)+':'+pad(s);
}
export function mountActiveProjects({host,localStatus,openChat,notify=()=>{},now=Date.now,setTimer=setInterval,clearTimer=clearInterval}){
 if(!host||!localStatus||typeof openChat!=='function')return {update(){},clear(){},destroy(){}};
 const doc=host.ownerDocument,env=localStatus.parentElement;
 const el=(tag,cls,text)=>{const x=doc.createElement(tag);if(cls)x.className=cls;if(text!==undefined)x.textContent=text;return x};
 const trigger=el('button','project-active-toggle','· Статус неизвестен');
 trigger.type='button';trigger.hidden=true;trigger.setAttribute('aria-controls',host.id);trigger.setAttribute('aria-expanded','false');
 env.classList.add('project-active-environment');localStatus.insertAdjacentElement('afterend',trigger);
 host.hidden=true;
 let snapshot={known:false,rows:[]},visible=false,expanded=false,scopeEpoch=0,timer=null,destroyed=false;
 const elapsedNodes=new Map(),pending=new Set();
 function tick(){
  for(const [node,stamp] of elapsedNodes)node.textContent=elapsedLabel(stamp,now());
 }
 function stopTick(){if(timer!==null){clearTimer(timer);timer=null}}
 function close(focus=false){
  expanded=false;host.hidden=true;trigger.setAttribute('aria-expanded','false');stopTick();
  if(focus&&!trigger.hidden)trigger.focus();
 }
 function display(){
  const groups=groupActiveProjects(snapshot),label=snapshot.known?activeProjectLabel(groups.length):'Статус неизвестен';
  trigger.textContent=snapshot.known&&!groups.length?'· Нет задач':'· '+label;
  trigger.setAttribute('aria-label','На этом ПК · '+label+'. Показать активные задачи');
  trigger.title=label+' · открыть список';
  trigger.dataset.active=snapshot.known&&groups.length?'true':'false';
  // Room/local status remains its own independent button. In Lite/hidden status,
  // clear the panel entirely; never display inherited metadata across account modes.
  trigger.hidden=!visible||localStatus.hidden;
  if(trigger.hidden){close();return}
  if(!expanded)return;
  host.hidden=false;trigger.setAttribute('aria-expanded','true');
  stopTick();elapsedNodes.clear();
  const focused=doc.activeElement?.dataset?.activeTurn;
  host.replaceChildren();
  const heading=el('div','project-active-heading','Рабочие задачи');host.append(heading);
  if(!snapshot.known){host.append(el('div','project-active-empty','Статус не подтверждён.'));return}
  if(!groups.length){host.append(el('div','project-active-empty','Нет подтверждённых активных задач.'));return}
  let restoreFocus=null;
  for(const group of groups){
   const section=el('section','project-active-group');section.append(el('div','project-active-group-title',group.name));
   for(const row of group.rows){
    const button=el('button','project-active-chat');button.type='button';button.dataset.activeTurn=row.turnId;
    const target={projectId:row.projectId,chatId:row.chatId,turnId:row.turnId};
    const name=el('span','project-active-chat-title',row.chatTitle);button.append(name);
    const meta=el('span','project-active-meta');
    const status=el('span','project-active-status',[row.provider,row.action||row.status].filter(Boolean).join(' · '));
    const elapsed=el('span','project-active-elapsed',elapsedLabel(row.startedAt,now()));meta.append(status,elapsed);button.append(meta);
    elapsed.title='Время с начала зарегистрированной задачи';elapsedNodes.set(elapsed,row.startedAt);
    button.setAttribute('aria-label',group.name+' · '+row.chatTitle+' · '+(row.action||row.status)+'. Открыть работающий чат');
    button.disabled=pending.has(row.turnId);button.onclick=async()=>{
      if(destroyed||pending.has(target.turnId)||!snapshot.known||!snapshot.rows.some(r=>r.turnId===target.turnId&&r.chatId===target.chatId&&r.projectId===target.projectId)){
        notify('Задача уже недоступна.');return;
      }
      const epoch=scopeEpoch;pending.add(target.turnId);button.disabled=true;
      try{
        const result=await openChat(target);
        if(destroyed||epoch!==scopeEpoch)return;
        if(result===false||result?.ok===false)notify('Чат уже недоступен. Обновите список.');
        else close();
      }catch{
        if(!destroyed&&epoch===scopeEpoch)notify('Не удалось открыть работающий чат.');
      }finally{
        if(epoch===scopeEpoch){pending.delete(target.turnId);if(!destroyed&&expanded)display();}
      }
    };
    section.append(button);
    if(focused===row.turnId)restoreFocus=button;
   }
   host.append(section);
  }
  if(restoreFocus&&!restoreFocus.disabled)restoreFocus.focus();
  tick();timer=setTimer(tick,1000);
 }
 function update(value){
  if(destroyed)return;
  if(value===null||value===undefined){clear();return}
  snapshot=normalizeActiveProjects(value);visible=true;display();
 }
 function clear(){
  scopeEpoch++;snapshot={known:false,rows:[]};visible=false;pending.clear();close();elapsedNodes.clear();host.replaceChildren();trigger.hidden=true;
 }
 trigger.onclick=()=>{if(trigger.hidden)return;if(expanded)close();else{expanded=true;display()}};
 const onKey=e=>{if(e.key==='Escape'&&expanded){e.preventDefault();e.stopPropagation();close(true)}};
 host.addEventListener('keydown',onKey);trigger.addEventListener('keydown',onKey);
 return {update,clear,destroy(){if(destroyed)return;clear();destroyed=true;host.removeEventListener('keydown',onKey);trigger.removeEventListener('keydown',onKey);trigger.remove();env.classList.remove('project-active-environment')}};
}

