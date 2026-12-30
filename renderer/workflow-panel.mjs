// Standalone serial workflow controls; main remains sole authorization authority.
// Mount only when workflow IPC + local Pro guard are enabled and verified.
export function mountWorkflow({container,call,context,notify,decide,subscribe,onClose,openChat,openArtifact}){
 const el=(tag,cls='',text='')=>{const n=document.createElement(tag);n.className=cls;n.textContent=text;return n}
 const label=(title,node)=>{const l=el('label','wf-field',title);l.append(node);return l}
 const button=(title,fn,cls='')=>{const b=el('button',cls,title);b.type='button';b.onclick=async()=>{try{await fn(b)}catch(e){notify(String(e?.message||e))}};return b}
 const fmt=x=>x?new Date(x).toLocaleString('ru-RU'):'—'
 const status={draft:'Черновик',running:'Работает',paused:'Пауза',pending:'Ожидает',starting:'Подготовка',completed:'Подтверждён',cancelled:'Отменено',failed:'Ошибка','waiting-quota':'Лимит','approval-required':'Нужно решение',uncertain:'Проверить исход',blocked:'Нет результата'}
 let seq=0,stageId=0,disposed=false,starting=false,editor=null
 const head=el('header','wf-head'),title=el('div','')
 title.append(el('small','','Рабочее пространство'),el('h2','','Цепочки агентов'))
 head.append(title,button('Обновить',()=>refresh()),button('Закрыть',()=>onClose?.()))
 const intro=el('p','wf-hint','Последовательно отправляйте утверждённые этапы в отдельные чаты текущего проекта. Только подтверждённые результаты передают указанные файлы дальше. При ошибке, сомнительном результате или лимите автоповтора нет.')
 const add=button('+ Новая цепочка',()=>plan(),'wf-primary'),forms=el('section','wf-forms'),rows=el('section','wf-rows')
 container.classList.add('chatik-workflow');container.replaceChildren(head,intro,add,forms,rows)
 function options(select,items,value){
  select.replaceChildren(...items.map(r=>{const o=el('option','',r.label);o.value=r.id;return o}))
  if(items.some(r=>r.id===value))select.value=value
 }
 function plan(){
  const ctx=context(),project=ctx.projects?.find(x=>x.id===ctx.projectId)
  const chats=ctx.chats?.filter(c=>c.projectId===ctx.projectId)||[]
  const agents=ctx.agents?.filter(a=>!a.projectId||a.projectId===ctx.projectId)||[]
  if(!project||chats.length<2||!agents.length)throw Error('Нужны открытый проект, вход в Codex и минимум два существующих чата.')
  forms.replaceChildren()
  const form=el('div','wf-card'),name=el('input');name.placeholder='Например: Сценарий → Ролик → Проверка';name.maxLength=160
  form.append(el('h3','','Новый план'),el('p','wf-hint',(ctx.profileName||ctx.profile)+' · '+project.name),label('Название',name))
  const list=el('div','wf-steps');form.append(list)
  const editors=[]
  function rebuildInputs(){
   let previous=[]
   editors.forEach((s,i)=>{
    s.heading.textContent='Этап '+(i+1)
    const old=[...s.inputs.selectedOptions].map(o=>o.value)
    options(s.inputs,previous.map(r=>({id:JSON.stringify(r),label:r.fromLabel+' · '+r.path})))
    for(const o of s.inputs.options)o.selected=old.includes(o.value)
    for(const path of paths(s.outputs.value))previous.push({from:s.id,fromLabel:'Этап '+(i+1),path})
   })
  }
  const paths=value=>value.split('\n').map(s=>s.trim()).filter(Boolean)
  function stage(){
   if(editors.length>=8)return
   const card=el('fieldset','wf-stage'),heading=el('legend'),chat=el('select'),agent=el('select'),model=el('select'),effort=el('select'),access=el('output')
   const prompt=el('textarea'),outputs=el('textarea'),inputs=el('select'),approval=el('input')
   prompt.maxLength=50000;prompt.placeholder='Точный промпт этапа';outputs.placeholder='draft.txt\n(относительный путь на строку)';outputs.maxLength=6000;inputs.multiple=true;inputs.size=3;approval.type='checkbox'
   const id='stage-'+(++stageId)
   const used=new Set(editors.map(s=>s.chat.value)),choice=chats.find(c=>!used.has(c.id))?.id
   options(chat,chats.map(c=>({id:c.id,label:c.title||c.id})),choice)
   options(agent,agents.map(a=>({id:a.id,label:a.label||a.id})),ctx.agent)
   const fillEffort=()=>{const a=agents.find(a=>a.id===agent.value),m=a?.models?.find(m=>m.id===model.value);options(effort,(m?.efforts||[]).map(x=>({id:x,label:x})),ctx.effort)}
   const fillModel=()=>{const a=agents.find(a=>a.id===agent.value);options(model,(a?.models||[]).map(m=>({id:m.id,label:m.label||m.id})),ctx.model);fillEffort()}
   const fillAccess=()=>{access.value=chats.find(c=>c.id===chat.value)?.access==='write'?'Правки':'Чтение'}
   chat.onchange=fillAccess;agent.onchange=fillModel;model.onchange=fillEffort;fillModel();fillAccess()
   const row={id,card,heading,chat,agent,model,effort,prompt,outputs,inputs,approval}
   editors.push(row);list.append(card)
   card.append(heading,label('Чат',chat),label('Агент',agent),label('Модель',model),label('Глубина',effort),label('Текущие права чата',access),label('Промпт',prompt),label('Выходные файлы (заявленные пути)',outputs),label('Входные файлы предыдущих этапов (выберите нужные)',inputs),label('Отдельное подтверждение перед этапом',approval),button('Убрать этап',()=>{if(editors.length<=2)return;editors.splice(editors.indexOf(row),1);card.remove();rebuildInputs()}))
   outputs.oninput=rebuildInputs;rebuildInputs()
  }
  stage();stage()
  form.append(button('+ Этап',stage),button('Сохранить неизменяемый план',async b=>{
   if(context().profile!==ctx.profile||context().projectId!==ctx.projectId)throw Error('Профиль или проект изменился')
   b.disabled=true
   try{
    await call('workflow:create',{profile:ctx.profile,projectId:ctx.projectId,title:name.value,steps:editors.map(s=>({id:s.id,chatId:s.chat.value,agent:s.agent.value,model:s.model.value,effort:s.effort.value,access:chats.find(c=>c.id===s.chat.value)?.access,prompt:s.prompt.value,outputs:paths(s.outputs.value),inputs:[...s.inputs.selectedOptions].map(o=>{const {from,path}=JSON.parse(o.value);return {from,path}}),requiresApproval:s.approval.checked}))})
    forms.replaceChildren();editor=null;await refresh()
   }finally{if(b.isConnected)b.disabled=false}
  },'wf-primary'),button('Отмена',()=>{forms.replaceChildren();editor=null}))
  forms.append(form);editor=form;name.focus()
 }
 function card(r){
  const n=el('article','wf-card'),heading=el('div','wf-head')
  heading.append(el('strong','',r.title),el('span','wf-badge',status[r.status]||'Проверить'))
  n.append(heading,el('small','wf-hint',r.root+' · '+fmt(r.updatedAt)),el('p','',r.message||'Черновик не запускается без подтверждения.'))
  const list=el('ol','wf-journal')
  for(const a of r.steps){
   const item=el('li','wf-stage-result')
   item.append(el('h4','',a.id+' · '+(status[a.status]||'Проверить')),el('small','wf-hint',a.chatId+' · '+a.agent+' · '+a.model+' / '+a.effort+' · '+a.access+(a.requiresApproval?' · с подтверждением':'')))
   const details=el('details');details.append(el('summary','','Утверждаемый промпт и файлы'),el('pre','',a.prompt),el('p','','Вход: '+a.inputs.map(x=>x.from+'/'+x.path).join(', ')),el('p','','Выход: '+a.outputs.join(', ')))
   item.append(details)
   if(a.summary)item.append(el('p','',a.summary))
   if(openChat)item.append(button('Исходный чат',()=>openChat({profile:r.profile,projectId:r.projectId,root:r.root,chatId:a.chatId})))
   if(a.verified&&openArtifact)for(const f of a.artifacts)item.append(button(f.path,()=>openArtifact({profile:r.profile,projectId:r.projectId,root:r.root,chatId:a.chatId,rel:f.path})))
   list.append(item)
  }
  n.append(list)
  const actions=el('div','wf-head')
  if(['draft','paused'].includes(r.status)){
   const next=r.steps.find(a=>a.status==='pending')
   const b=button(r.status==='draft'?'Запустить цепочку':'Продолжить',async b=>{
    if(starting||!next)return
    if(!await decide('Подтвердить последовательную отправку?',r.title+' · '+r.root+'\nПроверьте все промпты, доступ и файлы в карточках. Этапы автоотправляются последовательно; отдельное согласие у помеченных этапов.','Запустить','replace'))return
    if(starting)return;starting=true;b.disabled=true
    try{await call('workflow:start',{id:r.id,revision:r.revision,consent:true,approvalStepId:next.requiresApproval?next.id:null})}
    finally{starting=false;await refresh()}
   },'wf-primary');b.disabled=starting||!next;actions.append(b)
  }
  if(r.status==='running')actions.append(button('Пауза после этапа',async()=>{await call('workflow:pause',{id:r.id,revision:r.revision});await refresh()}))
  if(['draft','paused','running'].includes(r.status))actions.append(button(r.status==='running'?'Отменить следующие этапы':'Отменить',async()=>{if(await decide('Отмена цепочки?',r.status==='running'?'Текущая задача не будет автоматически прервана. Следующих этапов не будет.':r.title,'Отменить','replace')){await call('workflow:cancel',{id:r.id,revision:r.revision});await refresh()}}))
  n.append(actions);return n
 }
 async function refresh(){
  const i=++seq,c=context()
  try{
   const next=await call('workflow:list');if(disposed||i!==seq)return
   if(next.profile!==context().profile||c.profile!==context().profile){rows.replaceChildren();forms.replaceChildren();editor=null;return}
   rows.replaceChildren(...next.runs.map(card));if(!next.runs.length)rows.append(el('p','wf-hint','Нет цепочек. Создайте план из двух этапов.'))
  }catch(e){if(!disposed&&i===seq){rows.replaceChildren();notify(String(e?.message||e))}}
 }
 const unsub=subscribe?.(e=>{if(!container.hidden&&e?.kind==='workflow:change'&&e.profile===context().profile)refresh()})
 refresh()
 return {refresh,show(){container.hidden=false;refresh()},hide(){container.hidden=true;forms.replaceChildren();editor=null},dispose(){disposed=true;seq++;unsub?.();container.replaceChildren();editor=null}}
}
