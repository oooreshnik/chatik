import {mountVoice} from './voice.mjs'
import {createModeHeroes} from './mode-heroes.mjs'
import './windsurf.css'
const roles={design:'Дизайнер',analysis:'Аналитик',test:'Тестировщик',research:'Исследователь',review:'Рецензент',helper:'Помощник'}
const art={design:'design-brand',analysis:'analytics',test:'code',research:'research',review:'teacher',helper:'writing'}
const labels={queued:'В очереди',starting:'Подготовка',running:'В работе',reviewing:'Проверка',blocked:'Нужен ответ',succeeded:'Готово',failed:'Ошибка',unknown:'Не подтверждено',cancelled:'Остановлено',stopping:'Останавливается',interrupted:'Прервано',paused:'Пауза очереди',integrating:'Итоговая проверка'}
const isLive=r=>['running','blocked','integrating','paused','stopping'].includes(r?.status)
const taskLimit=cfg=>cfg.maxTasks??cfg.count
const occupied=t=>['starting','running','reviewing','stopping'].includes(t.status)
const el=(tag,cls='',text='')=>{const n=document.createElement(tag);n.className=cls;n.textContent=text;return n}
const button=(text,action,cls='')=>{const b=el('button',cls,text);b.type='button';b.onclick=action;return b}
const time=n=>new Date(n).toLocaleTimeString('ru')
const model=t=>(t.model||'Настройки Codex')+' · '+(t.effort||'авто')
const norm=s=>s.toLocaleLowerCase('ru').replace(/ё/g,'е').trim().replace(/[.?!]+$/,'')
export function intent(value,tasks=[]){
 const text=norm(value)
 if(/^(открой|покажи) (результат|превью)$/.test(text))return {op:'result'}
 if(/^(останови|отмени) (всю команду|всех|команду)$/.test(text))return {op:'stop'}
 if(/^(пауза|приостанови очередь)$/.test(text))return {op:'pause'}
 if(/^(продолжи|возобнови очередь)$/.test(text))return {op:'resume'}
 if(/^добавь (?:(?:суб)?агента|шаг)(?:$|[\s:,-])/.test(text))return {op:'add',text:value.replace(/^добавь (?:(?:суб)?агента|шаг)[\s:,-]*/i,'')}
 const target=text.match(/^(что делает|статус|останови|смени модель|поменяй модель|уточни) (?:только )?([^:,]+)(?:[:,] (.+))?$/)
 if(target){
  const [,verb,who]=target
  const note=target[3]&&value.trim().slice(target[0].length-target[3].length)
  const hits=who==='следующего исполнителя'?tasks.filter(t=>t.status==='queued'&&t.actorId).slice(0,1):tasks.filter(t=>[t.name,roles[t.role],String(t.actorId)].some(name=>name&&[norm(name),norm(name)+'а'].includes(who)))
  if(hits.length!==1)return {op:'select'}
  return {op:verb==='останови'?'stop':verb.includes('модель')?'assign':verb==='уточни'?'steer':'status',taskId:hits[0].taskId,text:note}
 }
 return null
}
function requestConfig(goal,config){
 const count=norm(goal).match(/(?:^|\s)([1-6]|одного|двух|двое|трех|три|тремя|четырех|пяти|шести) (?:суб)?агент/)
 if(!count)return config
 const n=Number(count[1])||({одного:1,двух:2,двое:2,трех:3,три:3,тремя:3,четырех:4,пяти:5,шести:6})[count[1]]
 if(n>config.count)throw Error('В запросе больше агентов, чем разрешено в настройках команды.')
 return {...config,auto:false,count:n,slots:config.slots.slice(0,n)}
}
export function mountWindsurf({call,api,icon,decide,notify,context,prepare,models,openResult,canRecord,stateTimeoutMs=8000}){
 const page=el('dialog','wind')
 page.setAttribute('aria-label','Windsurf · команда Codex')
 page.innerHTML=`
 <div class="wind-top"><button class="wind-exit" aria-label="Вернуться к чату" title="К чату"></button><strong>Windsurf</strong><span class="wind-project"></span><button class="wind-settings">Команда</button><button class="wind-log">Журнал</button></div>
 <div class="wind-sky">
  <div class="wind-captain"><div class="wind-main-art"></div><div><small>Главный агент · Codex</small><h2></h2><p></p></div></div>
  <div class="wind-summary" hidden></div>
  <div class="wind-grid"></div>
 </div>
 <div class="wind-foot"><div class="wind-tools"></div><div class="wind-tip" role="status"></div>
  <div class="wind-voice" hidden><span></span><progress max="100"></progress><button>Отмена</button></div>
  <div class="wind-compose"><button class="wind-mic"></button><textarea rows="2" maxlength="2000" aria-label="Команда или цель" placeholder="Например, создай лендинг с тремя субагентами"></textarea><button class="wind-send"></button></div>
  <small class="wind-limits"></small>
 </div>
 <aside class="wind-drawer" aria-labelledby="windDrawerTitle" hidden><div><h3 id="windDrawerTitle"></h3><button aria-label="Закрыть панель"></button></div><section></section></aside>`
 document.body.append(page)
 const q=s=>page.querySelector(s),entry=q('textarea'),tip=q('.wind-tip'),drawer=q('aside'),panel=q('aside section'),grid=q('.wind-grid'),tools=q('.wind-tools')
 const heroes=createModeHeroes({root:q('.wind-sky'),page,limit:3,fps:20})
 document.addEventListener('visibilitychange',()=>page.classList.toggle('wind-hidden',document.hidden))
 let archive=[]
 const captain=el('span','mc-card-icon')
 q('.wind-main-art').append(captain)
 let scope=null,scopeRoot=null,run=null,config=null,pending=false,sequence=0,drawerMode='',timer,signature='',selectedId='',blocked=false,limit=2
 let stateReady=false,refreshing=false,refreshAgain=false,opening=false,openGeneration=0
 const bounded=async(operation,reason)=>{
  let timeout
  try{return await Promise.race([Promise.resolve().then(operation),new Promise((_,reject)=>{timeout=setTimeout(()=>reject(Error(reason)),stateTimeoutMs)})])}
  finally{clearTimeout(timeout)}
 }
 const msg=s=>{tip.textContent=s}
 const error=e=>msg(String(e.message||e).split('Error: ').pop())
 function stateFailure(e){
  stateReady=false
  q('.wind-summary').hidden=true
  const reason=String(e?.message||e).split('Error: ').pop().slice(0,320)
  q('.wind-captain h2').textContent=run?'Не удалось обновить команду':'Не удалось открыть команду'
  q('.wind-captain p').textContent=reason
  q('.wind-limits').textContent='Работа команды не изменена. Повторите проверку или вернитесь к чату.'
  q('.wind-send').disabled=q('.wind-settings').disabled=q('.wind-log').disabled=true
  const retry=()=>button('Повторить подключение',()=>void refresh(true),'wind-primary')
  tools.replaceChildren(retry())
  if(!drawer.hidden){panel.querySelector('.wind-state-failure')?.remove();const notice=el('div','wind-state-failure');notice.append(el('p','wind-error',reason),retry());panel.prepend(notice)}
  msg(reason);mic.sync()
 }
 const same=()=>{const c=context();return !!scope&&!!c&&c.root===scopeRoot&&['profileId','projectId','chatId'].every(k=>c[k]===scope[k])}
 const voiceNodes={voiceButton:q('.wind-mic'),voiceNotice:q('.wind-voice'),voiceStatus:q('.wind-voice span'),voiceProgress:q('progress'),voiceCancel:q('.wind-voice button'),prompt:entry}
 const mic=mountVoice({$:id=>voiceNodes[id],call,api,icon,decide,notify:msg,context:()=>scope,allowed:()=>page.open&&same()&&stateReady&&canRecord()})
 function field(title,node){const n=el('label','',title);n.append(node);return n}
 function select(choices,value){
  const n=el('select')
  for(const [id,title] of choices)n.add(new Option(title,id))
  if(value&&![...n.options].some(o=>o.value===String(value))){const o=new Option(value+' · недоступно',value);o.disabled=true;n.add(o)}
  n.value=String(value??'');return n
 }
 function editor(slot,i,lead=false){
  const box=el('fieldset'),legend=el('legend','',lead?'Главный агент':'Исполнитель '+(i+1))
  const catalogue=models().rows
  const m=select([['','По настройкам Codex'],...catalogue.map(x=>[x.model,x.name||x.model])],slot.model)
  const effort=select([],''),name=el('input'),tokens=el('input')
  tokens.type='number';tokens.min=0;tokens.max=1000000;tokens.value=slot.tokens||0
  name.maxLength=32;name.value=slot.name||''
  const role=select(Object.entries(roles),slot.role),minutes=el('input')
  minutes.type='number';minutes.min=1;minutes.max=15;minutes.value=slot.minutes||5
  const sync=value=>{
   const options=catalogue.find(x=>x.model===m.value)?.efforts||[]
   effort.replaceChildren(...select([['','Авто'],...options.map(x=>[x,x])],value).options)
   effort.value=value||'';effort.disabled=!options.length
  }
  sync(slot.effort);m.onchange=()=>sync('')
  box.append(legend)
  if(!lead)box.append(field('Имя',name),field('Роль',role))
  box.append(field('Модель',m),field('Рассуждение',effort))
  if(!lead)box.append(field('Минут на попытку',minutes),field('Порог токенов',tokens),el('small','','Инструменты Codex · только чтение'))
  panel.append(box)
  return ()=>({model:m.value,effort:effort.value,...(lead?{}:{name:name.value,role:role.value,minutes:Number(minutes.value),tokens:Number(tokens.value)})})
 }
 let drawerOpener=null
 function hideDrawer(){
  drawer.hidden=true;drawerMode='';panel.replaceChildren()
  for(const n of page.children)if(n!==drawer)n.inert=false
  const target=drawerOpener?.isConnected&&!drawerOpener.disabled?drawerOpener:entry
  drawerOpener=null;target.focus({preventScroll:true})
 }
 function showDrawer(mode,title){
  if(drawer.hidden)drawerOpener=page.contains(document.activeElement)?document.activeElement:entry
  drawerMode=mode;drawer.hidden=false;q('aside h3').textContent=title
  drawer.dataset.mode=mode;panel.scrollTop=0
  for(const n of page.children)if(n!==drawer)n.inert=true
  panel.replaceChildren();q('aside button').focus()
 }
 function edit(){
  showDrawer('settings','Команда · следующий запуск')
  const count=select(Array.from({length:6},(_,i)=>[i+1,i+1]),config.count)
  const maxTasks=el('input');maxTasks.type='number';maxTasks.min=config.count;maxTasks.max=12;maxTasks.step=1;maxTasks.value=taskLimit(config)
  const auto=el('input');auto.type='checkbox';auto.checked=config.auto
  const presets=el('div','wind-row')
  const limits=el('div','wind-fields')
  limits.append(field('Слотов исполнителей',count),field('Максимум шагов (до 12)',maxTasks))
  panel.append(el('p','','До '+limit+' процессов одновременно, до 30 минут на команду. Свободный слот берёт следующий шаг. Доступные модели и глубина зависят от каталога Codex.'),presets,limits,field('Автоподбор числа',auto))
  const lead=editor(config.lead,0,true),slots=Array.from({length:6},(_,i)=>editor(config.slots[i]||{role:Object.keys(roles)[i],minutes:5,...models().lead},i))
  const groups=[...panel.querySelectorAll('fieldset')].slice(1)
  count.onchange=()=>{
   const n=Number(count.value);groups.forEach((g,i)=>g.hidden=i>=n)
   maxTasks.min=n
   if(Number(maxTasks.value)<n)maxTasks.value=n
  };count.onchange()
  for(const [title,n,min] of [['Эконом',1,3],['Баланс',3,5],['Максимум',6,10]]){
   const b=button(title,()=>{count.value=n;maxTasks.value=n;count.onchange();for(const box of groups)box.querySelector('input[type=number]').value=min})
   b.title=n+' исполнителей · '+min+' мин';presets.append(b)
  }
  panel.append(el('p','','Каждый шаг запускает отдельный вызов Codex с подтверждением. При лимите шагов больше числа слотов исполнители получают новые поручения после освобождения. Порог на попытку проверяется после отчёта Codex; возможен перерасход. 0 отключает проверку. Денежный лимит недоступен.'),button('Сохранить',()=>act('settings',{config:{auto:auto.checked,count:Number(count.value),maxTasks:Number(maxTasks.value),lead:lead(),slots:slots.slice(0,Number(count.value)).map(f=>f())}}),'wind-primary'))
 }
 function items(){return run?[run.plan,...run.tasks,run.lead]:[]}
 function history(id=''){
  const t=items().find(x=>x.taskId===id)
  selectedId=id
  showDrawer('history',t?.name||'Журнал запуска')
  if(!run){panel.append(el('p','','Здесь появятся подтверждённые события.'));return}
  if(!t)for(const item of items())panel.append(button((item.actorId?'Слот '+item.actorId+' · ':'')+item.name+' · '+item.goal+' · '+labels[item.status],()=>history(item.taskId),'wind-list'))
  if(!t)for(const r of archive)panel.append(button('Ранее · '+r.goal,()=>{
   showDrawer('archive','Прошлый запуск')
   panel.append(el('strong','',r.goal))
   for(const step of r.tasks)panel.append(el('p','',step.name+' · '+labels[step.status]),el('p','',step.result?.summary||step.reason))
   for(const e of r.events)panel.append(el('p','wind-event',time(e.at)+' · '+e.id+' · '+labels[e.status]+' '+e.note))
  }))
  if(t){
   panel.append(el('strong','',t.goal),el('p','',t.output),el('p','',model(t)+' · '+t.minutes+' мин'),el('p','',t.reason))
   if(t.usage)panel.append(el('p','','Токены · вход '+t.usage.input+' · выход '+t.usage.output))
   if(t.result)for(const [key,label] of Object.entries({summary:'Вывод',changes:'Изменения',files:'Файлы',tests:'Проверки',blockers:'Блокеры',question:'Вопрос'})){
    const value=t.result[key]
    if(value?.length)panel.append(el('strong','',label),el('p','',Array.isArray(value)?value.join('\n'):value))
   }
   if(isLive(run)&&run.status!=='stopping'){
    const box=el('textarea');box.placeholder='Ответ или уточнение';box.maxLength=600
    const action=(title,op)=>panel.append(button(title,()=>act(op,{taskId:id,text:box.value})))
    if(['running','reviewing'].includes(t.status)){panel.append(box);action('Передать уточнение','steer')}
    if(['failed','cancelled','unknown','blocked'].includes(t.status)&&t.attempts<2&&t!==run.lead){panel.append(box);action('Повторить один раз','retry')}
    if(t.actorId&&['queued','blocked','failed','cancelled'].includes(t.status))panel.append(button('Сменить исполнителя или модель',()=>assign(t)))
    if(t!==run.lead&&['queued','starting','running','reviewing'].includes(t.status))action('Остановить шаг','stop')
   }
   panel.append(button('Весь журнал',()=>history()))
  }
  for(const e of run.events.slice().reverse())if(!id||e.id===id)panel.append(el('p','wind-event',time(e.at)+' · '+e.id+' · '+labels[e.status]+(e.note?' · '+e.note:'')))
 }
 function assign(t){
  showDrawer('assign','Следующий запуск шага')
  const slot=select(run.config.slots.map((x,i)=>[i+1,'Слот '+(i+1)+' · '+x.name]),t.actorId)
  panel.append(field('Слот выполнения',slot),el('p','','Настройки ниже относятся только к этому шагу; остальные шаги слота не меняются.'))
  const read=editor(t,t.actorId-1)
  panel.append(button('Применить',()=>act('assign',{taskId:t.taskId,actorId:Number(slot.value),slot:read()}),'wind-primary'))
 }
 function updateClock(){
  for(const n of grid.querySelectorAll('time')){
   const t=run.tasks.find(x=>x.taskId===n.dataset.id)
   if(!t?.startedAt)continue
   const secs=Math.max(0,Math.floor(((t.endedAt||Date.now())-t.startedAt)/1000))
   n.textContent=Math.floor(secs/60)+':'+String(secs%60).padStart(2,'0')
  }
 }
 function paint(){
  const live=isLive(run),tasks=run?.tasks||[],finished=tasks.filter(x=>x.status==='succeeded').length
  const cfg=live?run.config:config
  const main=run?.plan.status==='succeeded'?run.lead:run?.plan
  q('.wind-captain h2').textContent=run?.goal||'Что поручим команде?'
  q('.wind-captain p').textContent=run?[labels[run.status],run.plan.status!=='succeeded'?'Планирование':finished+' из '+tasks.length+' шагов · '+tasks.filter(occupied).length+' в работе',model(run.config.lead)].join(' · '):model(config.lead)
  q('.wind-captain').title=main?.reason||''
  const summary=q('.wind-summary')
  summary.hidden=!!run&&!tasks.length
  const queue=tasks.filter(t=>t.status==='queued').length
  const slots=(cfg.slots||[]).slice(0,cfg.count).map(s=>s.name||roles[s.role])
  const summaryText=run?'В очереди · '+queue+'   /   Параллельно до '+limit:(cfg.auto?'Автоподбор из команды':'Состав команды')
  const summaryKey=JSON.stringify([summaryText,finished,tasks.length,run?null:slots])
  if(summary.dataset.key!==summaryKey){
   summary.dataset.key=summaryKey;summary.replaceChildren()
   if(run){
    const progress=el('progress');progress.max=tasks.length||1;progress.value=finished;progress.setAttribute('aria-label','Выполненные шаги')
    summary.append(progress,el('small','',summaryText))
   }else if(slots.length)summary.append(el('small','',summaryText),el('span','',slots.join('  ·  ')))
  }
  const next=JSON.stringify(tasks.map(t=>[t.taskId,t.actorId,t.status,t.name,t.role,t.model,t.effort,t.reason,t.attempts,t.goal,t.dependsOn]))
  if(next!==signature){
   const focus=document.activeElement?.dataset.task
   signature=next;heroes.reset();captain.replaceChildren();heroes.attach(captain,'general');grid.replaceChildren()
   grid.dataset.count=tasks.length
   for(const [index,t] of tasks.entries()){
    const b=button('',()=>history(t.taskId),'wind-actor')
    b.dataset.state=t.status;b.dataset.task=t.taskId
    const info=el('span','wind-info'),title=el('strong','',t.name),clock=el('time')
    title.prepend(el('span','wind-order',String(index+1).padStart(2,'0')))
    clock.dataset.id=t.taskId
    const waiting=t.status==='queued'&&Array.isArray(t.dependsOn)&&t.dependsOn.some(id=>!tasks.some(x=>x.taskId===id&&x.status==='succeeded'))
    const slotBusy=t.status==='queued'&&tasks.some(x=>x!==t&&x.actorId===t.actorId&&occupied(x))
    info.append(title,el('small','','Слот '+t.actorId+' · '+(t.name===roles[t.role]?'':roles[t.role]+' · ')+model(t)),el('span','wind-task',t.goal),el('b','',waiting?'Ждёт зависимости':slotBusy?'Ждёт освобождения слота':labels[t.status]),clock)
    if(waiting){
     const deps=tasks.flatMap((x,i)=>t.dependsOn.includes(x.taskId)&&x.status!=='succeeded'?[i+1]:[])
     if(deps.length)info.append(el('small','wind-deps','После шагов · '+deps.join(', ')))
    }
    if(t.reason&&['failed','blocked','cancelled','unknown'].includes(t.status))info.append(el('small','',t.reason))
    const avatar=el('span','mc-card-icon')
    if(t.status!=='queued')heroes.attach(avatar,art[t.role])
    b.append(info,avatar);grid.append(b)
    if(t.taskId===focus)b.focus({preventScroll:true})
   }
   updateClock()
  }
  tools.replaceChildren()
  if(live){
   if(run.status!=='integrating'&&run.status!=='stopping'){
    tools.append(run.status==='paused'?button('Продолжить',()=>act('resume')):button('Пауза очереди',()=>act('pause')))
    if(tasks.length<taskLimit(cfg)&&run.plan.status==='succeeded')tools.append(button('+ Шаг',()=>add('')))
   }
   if(run.status!=='stopping')tools.append(button('Остановить всех',()=>act('stop'),'wind-stop'))
   if(run.status==='integrating')tools.append(button('К чату и подтверждениям',closePage))
  }
  if(run?.status==='succeeded')tools.append(button('Открыть результат',result))
  q('.wind-send').textContent=live?'Передать':'Запустить'
  q('.wind-send').disabled=blocked||pending||!stateReady
  q('.wind-limits').textContent=(blocked?'В другом чате действует команда. ':'')+(cfg.auto?'До ':'')+cfg.count+' слотов · до '+taskLimit(cfg)+' шагов · до '+limit+' одновременно · '+((live?run.write:context()?.write)?'запись только главным':'только чтение')+' · расход квоты Codex'
  entry.placeholder=live?'Команда или уточнение…':'Опишите цель команды…'
 }
 async function refresh(rebind=false){
  if(!page.open||!same()){if(page.open)stateFailure(Error('Выбранный чат изменился. Вернитесь к чату и откройте Windsurf снова.'));return}
  if(refreshing){refreshAgain=true;return}
  refreshing=true
  const id=++sequence,captured=scope
  const still=()=>sequence===id&&captured===scope&&same()&&page.open
  try{
   if(rebind){
    stateReady=false;q('.wind-send').disabled=q('.wind-settings').disabled=q('.wind-log').disabled=true
    q('.wind-captain h2').textContent='Проверяем подключение…';q('.wind-captain p').textContent=''
    tools.replaceChildren();msg('')
    if(!await bounded(()=>prepare(),'Выбранный чат не подтвердился вовремя. Повторите подключение.'))throw Error('Не удалось подтвердить выбранный чат. Проверьте авторизацию Codex.')
    if(!still()){if(sequence===id&&page.open)stateFailure(Error('Выбранный чат изменился. Вернитесь к чату и откройте Windsurf снова.'));return}
   }
   const data=await bounded(()=>call('windsurf:state',captured),'Команда не ответила вовремя. Повторите подключение.')
   if(!still()){if(sequence===id&&page.open)stateFailure(Error('Выбранный чат изменился. Вернитесь к чату и откройте Windsurf снова.'));return}
   if(!data||typeof data!=='object'||!Array.isArray(data.archive)||!Number.isInteger(data.limit))throw Error('Не удалось прочитать состояние команды. Повторите подключение.')
   const previous=run
   const nextConfig=data.config||{auto:true,count:3,maxTasks:3,lead:models().lead,slots:Object.keys(roles).map(role=>({role,minutes:5,...models().lead}))}
   if(!nextConfig.lead||!Array.isArray(nextConfig.slots)||data.run&&(!data.run.plan||!data.run.lead||!data.run.config?.lead||!Array.isArray(data.run.tasks)||!Array.isArray(data.run.events)||data.run.tasks.some(t=>!t||isLive(data.run)&&!Array.isArray(t.dependsOn))))throw Error('Состояние сохранённой команды не распознано. Данные не изменены.')
   run=data.run;archive=data.archive;blocked=data.busy;limit=data.limit;config=nextConfig
   stateReady=true;panel.querySelector('.wind-state-failure')?.remove();q('.wind-settings').disabled=q('.wind-log').disabled=false
   paint();mic.sync();msg(run?.events.at(-1)?.note||'')
   if(isLive(previous)&&run?.status==='succeeded'&&!drawerMode&&!entry.value&&!mic.active())await result(true)
  }catch(e){if(sequence===id&&page.open)stateFailure(e)}
  finally{
   if(sequence===id){refreshing=false;const again=refreshAgain;refreshAgain=false;if(again&&stateReady&&still())void refresh()}
  }
 }
 async function act(op,data={}){
  if(pending||!stateReady||!same()||!page.open)return
  const captured=scope,runId=run?.id
  pending=true;q('.wind-send').disabled=true
  try{
   if(['stop','steer','retry','add','assign'].includes(op)){
    const t=items().find(x=>x.taskId===data.taskId)
    const extra=op==='add'?[
     data.actorId?'Слот '+data.actorId:'Автовыбор слота',
     (data.dependsOn||[]).length?'После: '+data.dependsOn.map(id=>items().find(x=>x.taskId===id)?.goal||id).join('; '):'Независимый шаг',
     'Новый шаг потребует отдельного вызова Codex.'
    ]:op==='assign'&&data.actorId?['Слот '+data.actorId,'Модель: '+model(data.slot||{})]:[]
    if(!await decide('Подтвердите действие',[(t?.name||'Команда'),data.text||'',...extra,op==='stop'?'Остановить выполнение?':'Изменения относятся к текущему запуску.'].filter(Boolean).join('\n'),'Подтвердить',op==='stop'?'danger':'access'))return
   }
   if(!stateReady||!same()||captured!==scope||!page.open)return
   const x=await call('windsurf:'+op,{...captured,runId,...data})
   if(captured!==scope||!page.open)return
   if(op==='start'&&x.run?.id===runId){msg('Запуск отменён');return}
   if(op==='start'||op==='steer'||op==='add')entry.value=''
   if(!drawer.hidden)hideDrawer()
   msg(op==='settings'?'Настройки сохранены':op==='steer'?'Уточнение доставлено':'')
   await refresh()
  }catch(e){
   if(captured!==scope)return
   if(!drawer.hidden){panel.querySelector('.wind-error')?.remove();panel.prepend(el('p','wind-error',e.message));panel.scrollTop=0}
   else error(e)
  }finally{if(captured===scope){pending=false;q('.wind-send').disabled=blocked||!stateReady}}
 }
 function add(text){
  if(!run||run.tasks.length>=taskLimit(run.config)||run.plan.status!=='succeeded'||['integrating','stopping'].includes(run.status))return msg('Новый шаг сейчас недоступен.')
  showDrawer('add','Новый шаг в очередь')
  const area=el('textarea');area.value=text;area.maxLength=650;area.placeholder='Поручение'
  const slot=select([['','Автовыбор'],...run.config.slots.map((x,i)=>[i+1,'Слот '+(i+1)+' · '+x.name])],'')
  panel.append(field('Поручение',area),field('Исполнитель',slot),el('p','','Запустить только после выбранных шагов:'))
  const deps=run.tasks.map(t=>{
   const box=el('input');box.type='checkbox';panel.append(field(t.goal+' · '+labels[t.status],box))
   return {id:t.taskId,box}
  })
  panel.append(button('Добавить',()=>act('add',{text:area.value,...(slot.value?{actorId:Number(slot.value)}:{}),dependsOn:deps.filter(x=>x.box.checked).map(x=>x.id)}),'wind-primary'));area.focus()
 }
 async function result(auto=false){
  if(!run||!same())return
  const id=run.id,captured=scope
  if(await openResult(id,()=>{if(captured===scope)closePage()}))return
  if(auto!==true&&captured===scope)msg('Подтверждённое превью недоступно. Итог и файлы смотрите в чате.')
 }
 async function send(){
  const text=entry.value.trim()
  if(!config||!stateReady||pending)return
  if(!text)return msg('Введите цель или команду.')
  const action=intent(text,items().filter(x=>x.actorId))
  if(action){
   if(action.op==='result')return result()
   if(!isLive(run))return msg('Сейчас нет активной команды.')
   if(action.op==='select')return msg('Выберите исполнителя на экране или уточните имя.')
   if(action.op==='status')return history(action.taskId)
   if(action.op==='assign')return assign(items().find(t=>t.taskId===action.taskId))
   if(action.op==='add')return add(action.text)
   return act(action.op,action)
  }
  if(isLive(run)){
   const active=items().filter(t=>['running','reviewing'].includes(t.status))
   if(active.length===1)return act('steer',{text,taskId:active[0].taskId})
   showDrawer('choose','Кому передать уточнение?')
   if(!active.length)panel.append(el('p','','Нет исполнителя, готового принять уточнение. Откройте журнал для проверки блокеров.'))
   for(const t of active)panel.append(button(t.name+' · '+t.goal,()=>act('steer',{taskId:t.taskId,text})))
   return
  }
  try{await act('start',{goal:text,write:context().write,config:requestConfig(text,config)})}catch(e){error(e)}
 }
 q('.wind-send').onclick=send
 entry.onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();send()}}
 q('.wind-settings').onclick=()=>stateReady&&config&&edit()
 q('.wind-log').onclick=()=>stateReady&&history()
 q('aside button').append(icon('X'));q('aside button').onclick=hideDrawer
 q('.wind-exit').append(icon('X'));q('.wind-exit').onclick=closePage
 // Dialog close events are queued by Chromium. Reset synchronously and never
 // let a late event from the previous modal invalidate a newly opened scope.
 function resetView(){
  sequence++;openGeneration++;opening=false;pending=false;stateReady=false;refreshing=false;refreshAgain=false
  clearInterval(timer);heroes.reset();signature='';mic.cancel()
  hideDrawer();scope=scopeRoot=run=config=null;archive=[];entry.value='';msg('')
  grid.replaceChildren();tools.replaceChildren();captain.replaceChildren()
  const summary=q('.wind-summary');summary.hidden=true;summary.replaceChildren();delete summary.dataset.key
 }
 function closePage(){
  if(page.open)page.close()
  if(scope||opening||refreshing)resetView()
 }
 page.oncancel=e=>{e.preventDefault();if(!drawer.hidden)hideDrawer();else closePage()}
 page.onclose=()=>{if(!page.open&&scope)resetView()}
 async function open(){
  if(page.open||opening)return
  if(scope)resetView()
  opening=true
  const attempt=++openGeneration
  try{
   const prepared=await bounded(()=>prepare(),'Выбранный чат не подтвердился вовремя. Повторите открытие.')
   if(attempt!==openGeneration)return
   if(!prepared)return notify('Не удалось подтвердить выбранный чат для Windsurf.')
   const c=context()
   if(!c?.chatId)return notify('Выберите чат Codex в локальном проекте.')
   scope={profileId:c.profileId,chatId:c.chatId,projectId:c.projectId};scopeRoot=c.root
   q('.wind-project').textContent=c.project
   q('.wind-captain h2').textContent='Открываем команду…'
   q('.wind-captain p').textContent=q('.wind-limits').textContent=''
   q('.wind-send').textContent='Запустить'
   stateReady=false;q('.wind-settings').disabled=q('.wind-log').disabled=true
   page.showModal();opening=false;entry.focus();q('.wind-send').disabled=true;mic.sync()
   timer=setInterval(updateClock,1000);await refresh()
  }catch(e){if(attempt===openGeneration){if(page.open)stateFailure(e);else notify(e.message)}}
  finally{if(attempt===openGeneration)opening=false}
 }
 api.event(e=>{
  if(!page.open)return
  if(e.kind==='windsurf:change'&&stateReady&&same()&&e.profileId===scope.profileId&&e.chatId===scope.chatId&&e.projectId===scope.projectId)void refresh()
 })
 return {open,sync(){if(page.open&&!same())closePage()},close:closePage,recording:mic.active}
}
