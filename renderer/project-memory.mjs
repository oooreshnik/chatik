// Small project / memory dialogs; native DOM and textContent only.
export function projectMemoryUI({call,element,notify,error,confirm,getDB,getChat,onState,onProject,onMove}){
 const el=(tag,cls='',text='')=>{let e=document.createElement(tag);e.className=cls;e.textContent=text;return e}
 const button=(text,fn,cls='')=>{let b=el('button',cls,text);b.type='button';b.onclick=async()=>{try{await fn()}catch(e){notify(error(e))}};return b}
 const input=(value='',multiline=false)=>{let e=el(multiline?'textarea':'input');e.value=value;e.maxLength=multiline?2000:80;return e}
 const label=(title,field)=>{let l=el('label','pm-field',title);l.append(field);return l}
 let dialog
 function open(title){dialog?.remove();const d=dialog=el('dialog','pm-dialog');const head=el('div','pm-head');head.append(el('h2','',title),button('×',()=>d.close()));d.setAttribute('aria-label',title);head.lastChild.setAttribute('aria-label','Закрыть');d.append(head);document.body.append(d);d.addEventListener('close',()=>{d.remove();if(dialog===d)dialog=null},{once:true});d.showModal();return d}
 const section=(d,title)=>{let s=el('section','pm-section');if(title)s.append(el('h3','',title));d.append(s);return s}
 const refresh=async()=>{const state=await call('state'),current=getDB();if(state?.root===current?.root&&state?.workProfile?.id===current?.workProfile?.id)onState(state);return state}
 async function projectMenu(root){
  const projects=await call('projects:list'),p=projects.find(x=>x.root===root)
  if(!p)return
  const d=open('Проект'),s=section(d,'Настройки проекта'),name=input(p.name),description=input(p.description,true)
  s.append(label('Название',name),label('Описание',description),el('small','pm-path',p.root),el('small','pm-path',p.github?'GitHub: '+p.github:'GitHub не подключён'))
  s.append(button('Сохранить',async()=>{await call('projects:edit',{id:p.id,expectedRoot:p.root,name:name.value,description:description.value});await refresh();d.close();notify('Проект сохранён')}))
  const actions=section(d,'Действия')
  if(p.root!==getDB().root&&p.status==='active')actions.append(button('Привязать другую папку',async()=>{
   if(!await confirm('Привязать другую папку?',p.name+' — файлы не перемещаются, история останется, но старые ссылки и сессии отключатся; GitHub потребуется подключить заново.','Выбрать папку','replace'))return
   const result=await call('projects:bind',{id:p.id,expectedRoot:p.root});if(result){await refresh();d.close();notify('Папка привязана')}
  }))

  actions.append(button('Память проекта',async()=>{if(getDB().root!==p.root){d.close();if(!await onProject(p.root))return}await memory('project')}))
  if(p.root!==getDB().root&&p.status==='active')for(const [status,title] of [['archived','Архивировать'],['removed','Убрать из приложения']])actions.append(button(title,async()=>{if(!await confirm(title+'?',p.name+'\nФайлы, история и репозиторий останутся на диске.',title,'replace'))return;await call('projects:status',{id:p.id,expectedRoot:p.root,status});await refresh();d.close()}))
  if(p.root===getDB().root)actions.append(el('small','','Для смены папки, архивации или удаления сначала откройте другой проект.'))
  if(p.status!=='active')actions.append(button('Восстановить в список',async()=>{await call('projects:status',{id:p.id,expectedRoot:p.root,status:'active'});await refresh();d.close()}))
 }
 async function allProjects(){
  const projects=await call('projects:list'),d=open('Проекты')
  for(const [status,title] of [['active','Активные'],['archived','Архив'],['removed','Убраны из приложения']]){
   const s=section(d,title),list=projects.filter(p=>p.status===status)
   if(!list.length){s.append(el('small','','Нет проектов'));continue}
   for(const p of list){const r=el('div','pm-row');r.append(el('span','',p.name+' · '+p.chatCount+' чатов'),button('…',()=>projectMenu(p.root)));s.append(r)}
  }
 }
 async function moveChat(chat){
  const projects=await call('projects:list'),d=open('Переместить чат'),s=section(d,chat.title)
  s.append(el('p','','История останется в чате, но контекст агента будет начат заново. Ссылки на старые файлы и контрольные точки отключатся. Память чата потребует повторного включения.'))
  const targets=projects.filter(p=>p.status==='active'&&p.root!==chat.root)
  if(!targets.length)s.append(el('small','','Сначала добавьте другой проект.'))
  for(const p of targets)s.append(button(p.name,async()=>{if(!await confirm('Переместить чат?',p.name+'\nРабочая папка изменится. Файлы не перемещаются.','Переместить','replace'))return;await call('projects:moveChat',{id:chat.id,projectId:p.id});d.close();await refresh();await onMove(p.root,chat.id)}))
 }
 async function memory(initial='account'){
  const d=open('Память'),tabs=el('div','pm-tabs'),body=section(d,'')
  d.insertBefore(tabs,body)
  async function render(scope){
   const chat=getChat(),args={scope,chatId:chat?.id},data=await call('memory:list',args)
   body.replaceChildren()
   const row=el('div','pm-row'),toggle=el('input');toggle.type='checkbox';toggle.checked=data.enabled
   toggle.onchange=async()=>{try{await call('memory:toggle',{enabled:toggle.checked});await render(scope)}catch(e){notify(error(e));toggle.checked=!toggle.checked}}
   let tl=el('label','','Использовать сохранённую память ');tl.append(toggle);row.append(tl);body.append(row)
   body.append(el('small','','Записи хранятся в локальном профиле Чатика, а не аккаунте Codex. При смене аккаунта Codex использование памяти отключается; после проверки вы можете включить её вручную. Только выбранные сведения передаются агенту при отправке запроса.'))
   for(const m of data.entries){const item=el('div','pm-entry'),field=input(m.text,true);field.maxLength=1600
    const enabled=el('input');enabled.type='checkbox';enabled.checked=m.enabled
    const status=el('label','','Учитывать запись ');status.append(enabled)
    item.append(field,el('small','',new Date(m.createdAt).toLocaleString('ru')+' · '+(m.source==='command'?'команда':'вручную')),status,
     button('Сохранить',async()=>{await call('memory:edit',{...args,id:m.id,text:field.value,enabled:enabled.checked});await render(scope)}),
     button('Удалить',async()=>{if(await confirm('Удалить запись?','Эта запись больше не будет использоваться.','Удалить','delete')){await call('memory:remove',{...args,id:m.id});await render(scope)}}))
    body.append(item)
   }
   const add=input('',true);add.maxLength=1600;add.placeholder='Что нужно запомнить?';body.append(add,button('Добавить',async()=>{await call('memory:add',{...args,text:add.value});await render(scope)}))
  }
  for(const [key,title] of [['account','Личная'],['project','Проект'],['chat','Чат']]){const b=button(title,async()=>render(key));if(key==='chat'&&!getChat())b.disabled=true;tabs.append(b)}
  await render(initial==='chat'&&!getChat()?'project':initial)
 }
 return {projectMenu,allProjects,moveChat,memory}
}
