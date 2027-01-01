// Standalone planner page for Chatik 1.8.7. Renderer only requests typed operations.
import {plannerPreviewIdle,plannerPreviewText,plannerRunText} from './planner-preview-29.mjs'
export function mountPlanner({container,call,context,notify,decide,openChat,openArtifact,chooseProject,onClose,subscribe}){
 const el=(tag,cls='',text='')=>{const e=document.createElement(tag);e.className=cls;e.textContent=text;return e}
 const button=(text,action,cls='')=>{const b=el('button',cls,text);b.type='button';b.onclick=async()=>{try{await action()}catch(e){notify(String(e?.message||e))}};return b}
 const field=(tag,value='')=>{const e=el(tag);e.value=value;return e}
 const label=(title,node)=>{const l=el('label','pl-label',title);l.append(node);return l}
 function select(rows,value=''){const e=el('select');for(const r of rows){const o=el('option','',r.label);o.value=r.id;e.append(o)}if(rows.some(r=>r.id===value))e.value=value;return e}
 const fmt=timestamp=>timestamp?new Date(timestamp).toLocaleString('ru-RU'):'—'
 const stateLabel={open:'Открыта',done:'Завершена',archived:'В архиве',starting:'Подготовка',running:'Работает',result:'Результат готов',failed:'Ошибка',uncertain:'Проверить исход','waiting-quota':'Ожидает восстановления лимита',cancelled:'Отменено'}
 const priorityLabel={high:'Высокая',normal:'Обычная',low:'Низкая'}
 let mode='tasks',query='',filterProject='',filterPriority='',data={entries:[],events:[]},stats={},revision=0,dialog
 container.classList.add('chatik-planner')
 const head=el('div','pl-head'),heading=el('div','pl-heading')
 heading.append(el('small','','Рабочее пространство'),el('h2','','Ежедневник'))
 const profile=el('small','pl-profile'),overview=el('div','pl-overview'),navigation=el('nav','pl-nav'),filters=el('div','pl-filters'),rows=el('div','pl-rows'),graph=el('section','pl-graph'),tools=el('div','pl-tools')
 head.append(heading,profile,button('Закрыть',()=>onClose?.()))
 const add=button('+ Новая запись',()=>editor(), 'pl-primary')
 tools.append(add,button('Обновить',()=>refresh()))
 container.replaceChildren(head,overview,navigation,filters,tools,rows,graph)
 const tabs=[['tasks','Задачи'],['ideas','Идеи'],['notes','Заметки'],['projects','Проекты'],['done','Завершённые'],['archive','Архив']]
 for(const [key,title] of tabs){const b=button(title,()=>{mode=key;draw()});b.dataset.plTab=key;navigation.append(b)}
 const search=field('input');search.placeholder='Поиск';search.setAttribute('aria-label','Поиск записей');search.oninput=()=>{query=search.value.toLowerCase();draw()}
 const byProject=el('select');byProject.setAttribute('aria-label','Проект');byProject.onchange=()=>{filterProject=byProject.value;draw()}
 const byPriority=select([{id:'',label:'Любая важность'},{id:'high',label:'Высокая'},{id:'normal',label:'Обычная'},{id:'low',label:'Низкая'}]);byPriority.setAttribute('aria-label','Приоритет');byPriority.onchange=()=>{filterPriority=byPriority.value;draw()}
 filters.append(search,byProject,byPriority)
 function projects(){return context().projects||[]}
 function nameOf(id){return projects().find(p=>p.id===id)?.name||'Без проекта'}
 function overviewCard(title,value){const x=el('div','pl-counter');x.append(el('small','',title),el('strong','',String(value??0)));return x}
 function drawGraph(){
  graph.replaceChildren(el('h3','','Завершения за 14 дней'))
  const a=stats.series||[],max=Math.max(1,...a.map(x=>x.completed))
  const chart=el('div','pl-bars');chart.setAttribute('role','group');chart.setAttribute('aria-label','Количество завершений по дням')
  for(const d of a){const col=el('div','pl-bar-column'),bar=el('span','pl-bar'),label=el('small','',d.day.slice(8))
   col.title=d.day+': завершено '+d.completed+', открыто повторно '+d.reopened;bar.style.height=(100*d.completed/max)+'%';col.append(el('small','pl-bar-num',String(d.completed)),bar,label);chart.append(col)}
  graph.append(chart,el('small','','Считаются фактические отметки завершения, включая повторные завершения после открытия задачи.'))
 }
 function draw(){
  if(!container.isConnected)return
  const ctx=context(),ps=projects()
  profile.textContent='Профиль: '+(ctx.profileName||ctx.profile||'текущий')
  overview.replaceChildren(overviewCard('Открытые',stats.open),overviewCard('Завершённые',stats.done),overviewCard('Идеи',stats.ideas),overviewCard('Отметки завершения',stats.completionEvents))
  for(const b of navigation.children){const selected=b.dataset.plTab===mode;b.classList.toggle('selected',selected);b.setAttribute('aria-pressed',String(selected))}
  byProject.replaceChildren(...[{id:'',name:'Все проекты'},{id:'none',name:'Без проекта'},...ps].map(p=>{const o=el('option','',p.name);o.value=p.id;return o}));byProject.value=filterProject
  rows.replaceChildren()
  if(mode==='projects'){
   for(const p of ps){const group=el('section','pl-project');group.append(el('strong','',p.name),el('small','',String(data.entries.filter(e=>e.projectId===p.id&&e.kind==='task'&&e.status==='open').length)+' открытых задач'),button('Задачи проекта',()=>{filterProject=p.id;mode='tasks';draw()}));rows.append(group)}
   if(!ps.length)rows.append(el('p','pl-empty','Нет рабочих проектов. Создайте проект в Чатике.'))
   drawGraph();return
  }
  const include=e=>mode==='archive'?e.status==='archived':mode==='done'?e.kind==='task'&&e.status==='done':e.status==='open'&&e.kind===({tasks:'task',ideas:'idea',notes:'note'})[mode]
  const matched=data.entries.filter(e=>include(e)&&(!query||(e.title+' '+e.body+' '+e.category).toLowerCase().includes(query))&&(!filterProject||(e.projectId||'none')===filterProject)&&(!filterPriority||e.priority===filterPriority)).sort((a,b)=>(a.date||'9999').localeCompare(b.date||'9999')||({high:0,normal:1,low:2})[a.priority]-({high:0,normal:1,low:2})[b.priority]||b.updatedAt-a.updatedAt)
  for(const e of matched)rows.append(card(e))
  if(!matched.length)rows.append(el('p','pl-empty','Записей нет. Добавьте новую или измените фильтр.'))
  drawGraph()
 }
 function card(e){
  const item=el('article','pl-item'),title=el('div','pl-item-head'),details=el('div','pl-details'),acts=el('div','pl-actions')
  title.append(el('strong','',e.title),el('span','pl-badge',stateLabel[e.status]))
  details.append(el('small','','Проект: '+nameOf(e.projectId)),el('small','pl-priority',priorityLabel[e.priority]+' важность'),el('small','',e.date||'Без даты'))
  if(e.category)details.append(el('small','',e.category))
  item.append(title,details)
  if(e.body)item.append(el('p','pl-body',e.body))
  if(e.completion)item.append(el('small','pl-completion','Завершено '+fmt(e.completion.at)+(e.completion.kind==='manual'?' вручную':' · результат агента')))
  const running=e.attempts?.some(a=>['starting','running'].includes(a.status))
  const mutate=async(action,extras={})=>{await call('planner:'+action,{id:e.id,revision:e.revision,...extras});await refresh()}
  if(e.status==='open'){
   const edit=button('Изменить',()=>editor(e));edit.disabled=!!running;acts.append(edit)
   if(e.kind==='task'){
    const done=button('Завершить',()=>mutate('done'));const delegate=button('Поручить агенту',()=>delegation(e),'pl-primary')
    done.disabled=delegate.disabled=!!running;acts.append(done,delegate)
   }
  }else if(e.status==='done')acts.append(button('Открыть повторно',()=>mutate('reopen')))
  if(e.status==='archived')acts.append(button('Восстановить',()=>mutate('restore')))
  else{const archive=button('В архив',async()=>{if(await decide('Архивировать запись?',e.title,'Архивировать','replace'))await mutate('archive')});archive.disabled=!!running;acts.append(archive)}
  item.append(acts)
  for(const a of [...(e.attempts||[])].reverse()){
   const attempt=el('section','pl-attempt');attempt.append(el('strong','',stateLabel[a.status]||'Проверить'),el('small','',' · '+a.agent+' · '+a.model+' · '+a.access),el('small','',fmt(a.finishedAt||a.createdAt)))
   if(a.summary)attempt.append(el('p','pl-body',a.summary))
   if(openChat)attempt.append(button('Открыть исходный чат',()=>openChat({profile:a.profile,projectId:a.projectId,root:a.root,chatId:a.chatId})))
   if(a.verified&&openArtifact)for(const rel of a.artifacts||[])attempt.append(button(rel,()=>openArtifact({profile:a.profile,projectId:a.projectId,root:a.root,chatId:a.chatId,rel}),'pl-artifact'))
   if(e.status==='open'&&a.verified&&a.status==='result')attempt.append(button('Подтвердить результат и завершить',async()=>{if(await decide('Результат проверен?',e.title,'Завершить','replace'))await mutate('confirm-result',{attemptId:a.id,consent:true})},'pl-primary'))
   item.append(attempt)
  }
  return item
 }
 function modal(title){
  if(dialog?.isConnected)dialog.remove()
  const d=el('dialog','pl-dialog'),top=el('div','pl-head')
  top.append(el('h3','',title),button('×',()=>d.close()));d.setAttribute('aria-label',title);top.lastChild.setAttribute('aria-label','Закрыть');d.append(top);document.body.append(d);dialog=d;d.addEventListener('close',()=>d.remove(),{once:true});d.showModal();return d
 }
 async function editor(e){
  const d=modal(e?'Изменить запись':'Новая запись'),kind=select([{id:'task',label:'Задача'},{id:'idea',label:'Идея'},{id:'note',label:'Заметка'}],e?.kind||({ideas:'idea',notes:'note'})[mode]||'task')
  const title=field('input',e?.title||''),body=field('textarea',e?.body||''),date=field('input',e?.date||'');date.type='date';title.maxLength=220;body.maxLength=40000
  const priority=select([{id:'normal',label:'Обычная'},{id:'high',label:'Высокая'},{id:'low',label:'Низкая'}],e?.priority)
  const project=select([{id:'',label:'Без проекта'},...projects().map(p=>({id:p.id,label:p.name}))],e?.projectId||filterProject)
  const category=field('input',e?.category||'');category.maxLength=80
  d.append(label('Тип',kind),label('Название',title),label('Описание',body),label('Проект',project),label('Категория',category),label('Дата',date),label('Важность',priority),
  button('Сохранить',async()=>{await call(e?'planner:edit':'planner:add',{id:e?.id,revision:e?.revision,kind:kind.value,title:title.value,body:body.value,projectId:project.value||null,category:category.value,date:date.value,priority:priority.value});d.close();await refresh()},'pl-primary'))
 }
 async function delegation(e){
  const d=modal('Поручение агенту'),ctx=context()
  d.append(el('p','','Профиль: '+(ctx.profileName||ctx.profile)+'. Другие профили открываются отдельно; данные поручения между аккаунтами автоматически не передаются.'))
  const project=select(projects().filter(p=>p.status!=='archived'&&p.status!=='removed').map(p=>({id:p.id,label:p.name})),e.projectId||ctx.projectId)
  const chat=el('select'),agent=el('select'),model=el('select'),effort=el('select'),access=select([{id:'read',label:'Чтение'},{id:'write',label:'Правки в проекте'}])
  const prompt=field('textarea',e.title+(e.body?'\n\n'+e.body:''));prompt.maxLength=100000
  const auto=el('input');auto.type='checkbox'
  const reviewed=el('input');reviewed.type='checkbox'
  const hasUncertain=e.attempts?.some(a=>['uncertain','waiting-quota'].includes(a.status))
  const hint=el('small','pl-hint')
  const options=(select,items,value)=>{select.replaceChildren(...items.map(r=>{const o=el('option','',r.label);o.value=r.id;return o}));if(items.some(r=>r.id===value))select.value=value}
  const scopedChats=()=>context().chats?.filter(c=>c.projectId===project.value)||[]
  const scopedAgents=()=>context().agents?.filter(a=>a.projectId===undefined||a.projectId===project.value)||[]
  const updateEfforts=()=>{
   const a=scopedAgents().find(x=>x.id===agent.value),m=(a?.models||[]).find(x=>x.id===model.value)
   options(effort,(m?.efforts||[]).map(x=>({id:x,label:x})),ctx.effort)
  }
  const updateModels=()=>{
   const a=scopedAgents().find(x=>x.id===agent.value)
   options(model,(a?.models||[]).map(m=>({id:m.id,label:m.label||m.id})),ctx.model);updateEfforts()
  }
  const updateChat=()=>{const c=scopedChats().find(x=>x.id===chat.value);if(c)access.value=c.access==='write'?'write':'read';hint.textContent=project.value===context().projectId?'Проверьте точные права выбранного чата.':'Сначала явно откройте выбранный проект в Чатике.'}
  const updateProject=()=>{
   options(chat,scopedChats().map(x=>({id:x.id,label:x.title})),ctx.chatId)
   options(agent,scopedAgents().map(x=>({id:x.id,label:x.label||x.id})),ctx.agent);updateModels();updateChat()
  }
  project.onchange=updateProject;chat.onchange=updateChat;agent.onchange=updateModels;model.onchange=updateEfforts;updateProject()
  if(e.projectId){project.disabled=true}
  d.append(label('Проект',project),label('Чат',chat),label('Агент',agent),label('Модель',model),label('Глубина',effort),label('Запрошенный доступ',access),hint)
  if(chooseProject)d.append(button('Открыть выбранный проект',async()=>{if(project.value&&project.value!==context().projectId){d.close();await chooseProject(project.value)}}))
  d.append(label('Точный промпт',prompt),label('Закрыть задачу автоматически, только если результат подтверждён системой',auto))
  if(hasUncertain)d.append(label('Я проверил предыдущий неопределённый результат и разрешаю новое поручение',reviewed))
  // Explicit read-only check, independent of the existing native delegation.
  let previewGeneration=0
  const previewStatus=el('p','pl-hint',plannerPreviewIdle);previewStatus.setAttribute('role','status');previewStatus.style.whiteSpace='pre-line'
  const previewRequest=()=>({id:e.id,revision:e.revision,profile:context().profile,projectId:project.value,chatId:chat.value,agent:agent.value,model:model.value,effort:effort.value,access:access.value})
  const preview=button('Проверить план 2.9',async()=>{
   const generation=++previewGeneration,snapshot=previewRequest();preview.disabled=true
   previewStatus.textContent='Читаю текущий контекст и состояние лимитов…'
   try{
    const result=await call('orchestrator:planner-preview',snapshot)
    if(d.isConnected&&generation===previewGeneration&&JSON.stringify(snapshot)===JSON.stringify(previewRequest()))previewStatus.textContent=plannerPreviewText(result)
   }catch{if(d.isConnected&&generation===previewGeneration)previewStatus.textContent=plannerPreviewText(null)}
   finally{if(d.isConnected&&generation===previewGeneration)preview.disabled=false}
  })
  for(const control of [project,chat,agent,model,effort,access]){
   const old=control.onchange
   control.onchange=()=>{old?.();previewGeneration++;preview.disabled=false;previewStatus.textContent=plannerPreviewIdle}
  }
  d.append(preview,previewStatus)
  const run29=button('Проверить и запустить по плану 2.9',async()=>{
   run29.disabled=true;preview.disabled=true;send.disabled=true
   previewGeneration++;previewStatus.textContent='Проверяю аккаунт, маршрут и лимиты; затем потребуется отдельное подтверждение.'
   try{
    const result=await call('orchestrator:planner-run',{...previewRequest(),prompt:prompt.value.trim(),autoClose:auto.checked})
    if(d.isConnected)previewStatus.textContent=plannerRunText(result)
    notify(plannerRunText(result))
    if(result?.state==='recorded'||result?.state==='review-required')d.close()
    await refresh()
   }finally{if(d.isConnected){run29.disabled=false;preview.disabled=false;send.disabled=false}}
  },'pl-primary')
  const send=button('Проверить и подтвердить',async()=>{
   send.disabled=true
   try{
    const p=await call('planner:prepare',{id:e.id,revision:e.revision,profile:context().profile,projectId:project.value,chatId:chat.value,agent:agent.value,model:model.value,effort:effort.value,access:access.value,prompt:prompt.value,autoClose:auto.checked,reviewedPrior:reviewed.checked})
    const detail=['Профиль: '+ctx.profileName,'Проект: '+nameOf(p.projectId),'Папка: '+p.root,'Чат: '+(scopedChats().find(c=>c.id===p.chatId)?.title||p.chatId),'Агент: '+p.agent,'Модель: '+p.model+' / '+p.effort,'Доступ: '+(p.access==='write'?'Правки':'Чтение'),'Промпт ('+p.prompt.length+' символов):\n'+p.prompt.slice(0,2000)+(p.prompt.length>2000?'\n[полный текст виден в поле поручения]':'')].join('\n')
    if(!await decide('Отправить поручение?',detail,'Запустить','replace')){await call('planner:discard-proposal',{proposalId:p.id});return}
    d.close()
    // Start is explicitly approved. The durable ledger is updated by main while the provider runs.
    notify('Поручение отправляется в исходный чат')
    await call('planner:start',{proposalId:p.id,consent:true})
    await refresh()
   }finally{if(send.isConnected)send.disabled=false}
  },'pl-primary')
  d.append(run29,send)
 }
 async function refresh(){
  const seq=++revision
  try{
   const [next,nextStats]=await Promise.all([call('planner:list'),call('planner:stats',{days:14})])
   if(seq!==revision||!container.isConnected)return
   if(next.profile!==context().profile)return
   data=next;stats=nextStats;draw()
  }catch(e){if(seq===revision){rows.replaceChildren(el('p','pl-empty',String(e?.message||e)));notify(String(e?.message||e))}}
 }
 const unsubscribe=subscribe?.(e=>{if(!container.hidden&&e?.kind==='planner:change'&&e.profile===context().profile)refresh()})
 refresh()
 return {refresh,show(){container.hidden=false;refresh()},hide(){container.hidden=true;if(dialog?.open)dialog.close()},dispose(){revision++;unsubscribe?.();dialog?.remove();container.replaceChildren()}}
}
