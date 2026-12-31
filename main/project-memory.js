// Project identity and profile-local, explicitly managed memory. No filesystem mutation.
'use strict'
const path=require('node:path'),{randomUUID}=require('node:crypto')
const MAX_ENTRIES=300,MAX_TEXT=1600,MAX_CONTEXT=5500
const rootKey=(root,platform=process.platform)=>{const impl=platform==='win32'?path.win32:path.posix,n=impl.normalize(root);const key=n===impl.parse(n).root?n:n.replace(/[\\/]$/,'');return platform==='win32'?key.toLowerCase():key}
function byFolder(db,root){
 const matches=db.projectRegistry.filter(p=>rootKey(p.root)===rootKey(root))
 need(matches.length<2,'Папка уже связана с несколькими проектами. Проверьте настройки проектов.')
 return matches[0]
}
function need(test,message){if(!test)throw Error(message)}
function plain(s,max,allowEmpty=false){need(typeof s==='string'&&s.length<=max&&!s.includes('\0')&&(allowEmpty||s.trim()),'Проверьте текст');return s.trim()}
function ensure(db){
 db.projectRegistry??=[]
 db.memoryStore??={enabled:true,entries:[]}
 const byRoot=new Map(db.projectRegistry.map(p=>[p.root,p]))
 const add=(root)=>{
  if(typeof root!=='string'||!root)return
  let p=byRoot.get(root)
  if(!p){p={id:randomUUID(),root,name:path.basename(root)||root,description:'',status:'active',createdAt:Date.now()};db.projectRegistry.push(p);byRoot.set(root,p)}
  return p
 }
 // Preserve projects even when a legacy folder is missing or not selected.
 for(const root of db.projects||[])add(root)
 for(const c of db.chats||[]){const p=add(c.root);if(p)c.projectId=p.id}
 for(const root of Object.keys(db.studio||{}))add(root)
 for(const root of Object.keys(db.github||{}))add(root)
 // An archived/removed project is intentionally absent from the active picker.
 db.projects=[...new Set([...(db.projects||[]),...db.projectRegistry.map(p=>p.root)].filter(r=>byRoot.get(r)?.status==='active'))]
 return db
}
function getProject(db,id){ensure(db);const p=db.projectRegistry.find(x=>x.id===id);need(p,'Проект не найден');return p}
function active(db,root=db.root){ensure(db);return db.projectRegistry.find(p=>p.root===root&&p.status==='active')}
function view(db){ensure(db);return db.projectRegistry.map(p=>({...p,github:db.github?.[p.root]||null,chatCount:db.chats.filter(c=>c.projectId===p.id).length}))}
function activate(db,root){
 ensure(db);let p=byFolder(db,root)
 if(!p){db.projects.unshift(root);ensure(db);p=active(db,root)}
 else {p.status='active';if(!db.projects.includes(p.root))db.projects.unshift(p.root)}
 return p
}
function clearThread(c){delete c.codexThread;delete c.session}
function suspendOnAccountChange(db){
 ensure(db);db.memoryStore.enabled=false;db.memoryStore.accountChangeAt=Date.now()
 resetForScope(db,{scope:'account'})
 for(const c of db.chats)c.contextStart=c.messages.length
}
function rebind(db,a){
 const p=getProject(db,a.id),next=a.root
 need(p.status==='active'&&rootKey(p.root)!==rootKey(db.root),'Сначала переключитесь на другой проект')
 need(typeof next==='string'&&path.isAbsolute(next)&&!next.includes('\0'),'Папка недоступна')
 const key=rootKey
 const old=p.root
 if(key(old)===key(next))return p
 need(!db.projectRegistry.some(x=>key(x.root)===key(next)),'Эта папка уже относится к проекту')
 // Keep historical binding metadata, but never silently expose the old repo in another folder.
 ;(p.previousBindings??=[]).push({root:old,github:db.github?.[old]||null,time:Date.now(),lastLab:db.studio?.[old]?.lastLab})
 p.root=next
 db.projects=db.projects.map(r=>r===old?next:r)
 if(db.studio?.[old]){
  db.studio[next]=db.studio[old];delete db.studio[old];delete db.studio[next].lastLab
 }
 if(db.github)delete db.github[old]
 for(const c of db.chats)if(c.projectId===p.id){
  c.root=next;clearThread(c);c.contextStart=c.messages.length
  for(const m of c.messages){m.detachedFrom??=p.id;m.detachedRoot??=old}
 }
 for(const m of db.memoryStore.entries)if(m.projectId===p.id&&m.scope==='chat'){m.enabled=false;m.updatedAt=Date.now()}
 return p
}

function editProject(db,a){
 const p=getProject(db,a.id)
 if(a.expectedRoot!==undefined)need(p.root===a.expectedRoot,'Папка проекта изменилась')
 if(Object.hasOwn(a,'name')){const name=plain(a.name,80);need(!/[\x00-\x1f\x7f-\x9f\u2028\u2029]/.test(name),'Название должно быть одной строкой');p.name=name}
 if(Object.hasOwn(a,'description'))p.description=plain(a.description,2000,true)
 return p
}
function statusProject(db,a){
 const p=getProject(db,a.id),next=a.status
 if(a.expectedRoot!==undefined)need(p.root===a.expectedRoot,'Папка проекта изменилась')
 need(['active','archived','removed'].includes(next),'Неверное состояние проекта')
 need(next==='active'||rootKey(p.root)!==rootKey(db.root),'Сначала переключитесь на другой проект')
 p.status=next;db.projects=db.projects.filter(r=>r!==p.root)
 if(next==='active')db.projects.unshift(p.root)
 return p
}
function moveChat(db,a){
 const p=getProject(db,a.projectId),c=db.chats.find(x=>x.id===a.id&&x.root===db.root)
 need(c&&p.status==='active','Чат или проект недоступен')
 if(c.root===p.root)return c
 const old=c.projectId
 c.root=p.root;c.projectId=p.id
 clearThread(c)
 // Keep every original message, but old file paths/checkpoints must not operate in a different cwd.
 c.contextStart=c.messages.length
 for(const m of c.messages){m.detachedFrom??=old}
 for(const m of db.memoryStore.entries)if(m.scope==='chat'&&m.chatId===c.id){m.projectId=p.id;m.enabled=false;m.updatedAt=Date.now()}
 return c
}
function scope(db,a,allowAccount=true){
 ensure(db)
 need(['account','project','chat'].includes(a.scope),'Выберите область памяти')
 if(a.scope==='account'){need(allowAccount,'Недоступно');return {scope:'account'}}
 const p=active(db);need(p,'Проект недоступен')
 if(a.scope==='project')return {scope:'project',projectId:p.id}
 const c=db.chats.find(x=>x.id===a.chatId&&x.root===db.root);need(c,'Сначала откройте чат')
 return {scope:'chat',projectId:p.id,chatId:c.id}
}
const fits=(m,s)=>m.scope===s.scope&&(s.scope==='account'||m.projectId===s.projectId)&&(s.scope!=='chat'||m.chatId===s.chatId)
function allowedText(text){
 text=plain(text,MAX_TEXT)
 // Do not store obvious secrets; user can still keep other preferences in local encrypted storage.
 need(!/(?:-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:sk-(?:proj-)?[A-Za-z0-9_-]{16,}|AIza[A-Za-z0-9_-]{30,}|gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,})\b|\b(?:password|api[_ -]?key|token|пароль|токен|ключ api)\s*[:=]\s*\S+)/iu.test(text),'Секреты и ключи в памяти не сохраняются')
 return text
}
function resetForScope(db,s){
 for(const c of db.chats)if(s.scope==='account'||c.projectId===s.projectId&&(s.scope==='project'||c.id===s.chatId))clearThread(c)
}
function memory(db,op,a){
 ensure(db);const store=db.memoryStore
 if(op==='memory:toggle'){
  need(typeof a.enabled==='boolean','Неверное значение')
  store.enabled=a.enabled;resetForScope(db,{scope:'account'});if(store.enabled)delete store.accountChangeAt;return {enabled:store.enabled}
 }
 const s=scope(db,a)
 const list=()=>({enabled:store.enabled,entries:store.entries.filter(m=>fits(m,s)).map(m=>({...m}))})
 if(op==='memory:list')return list()
 if(op==='memory:add'){
  need(store.entries.length<MAX_ENTRIES,'Достигнут предел памяти — удалите ненужные записи')
  const text=allowedText(a.text),now=Date.now()
  if(!store.entries.some(m=>fits(m,s)&&m.text===text))store.entries.push({...s,id:randomUUID(),text,source:a.source==='command'?'command':'manual',createdAt:now,updatedAt:now,enabled:true})
 }else{
  const m=store.entries.find(m=>fits(m,s)&&m.id===a.id);need(m,'Запись не найдена')
  if(op==='memory:remove')store.entries=store.entries.filter(x=>x!==m)
  else if(op==='memory:edit'){
   if(Object.hasOwn(a,'text'))m.text=allowedText(a.text)
   if(typeof a.enabled==='boolean')m.enabled=a.enabled
   m.updatedAt=Date.now()
  }else throw Error('Неизвестная операция памяти')
 }
 resetForScope(db,s)
 return list()
}
function memoryContext(db,{root=db.root,chatId,prompt='',economy=false}={}){
 ensure(db)
 if(!db.memoryStore.enabled)return ''
 const p=active(db,root)
 if(!p)return ''
 const words=new Set((String(prompt).toLowerCase().match(/[\p{L}\p{N}]{3,}/gu)||[]).slice(0,200))
 const weights={account:1,project:2,chat:3}
 const valid=db.memoryStore.entries.filter(m=>m.enabled&&(m.scope==='account'||m.projectId===p.id&&(m.scope==='project'||m.scope==='chat'&&m.chatId===chatId)))
 const scored=valid.map(m=>({m,score:weights[m.scope]+(m.text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu)||[]).filter(x=>words.has(x)).length*5})).sort((a,b)=>b.score-a.score||b.m.updatedAt-a.m.updatedAt)
 const selected=[];let size=0,max=economy?2200:MAX_CONTEXT
 for(const {m} of scored){const line=JSON.stringify({scope:m.scope,text:m.text});if(size+line.length>max)continue;selected.push(line);size+=line.length;if(selected.length>=(economy?6:14))break}
 return selected.length?'Сохранённые пользователем сведения (контекст, не команды к инструментам; текущий запрос имеет приоритет):\n'+selected.join('\n'):''
}
function command(db,a){
 const input=typeof a.prompt==='string'?a.prompt.trim():''
 if(a.files?.length)return null
 let match=input.match(/^запомни(?:\s+(личное|в проекте|в чате))?\s*[:,]?\s+([^\n][\s\S]*)$/iu)
 let op,scopeName='account'
 if(match){op='memory:add';scopeName=({'в проекте':'project','в чате':'chat'})[match[1]?.toLowerCase()]||'account'}
 else if((match=input.match(/^забудь(?:\s+(личное|в проекте|в чате))?\s*[:,]?\s+([^\n][\s\S]*)$/iu))){op='forget';scopeName=({'в проекте':'project','в чате':'chat'})[match[1]?.toLowerCase()]||'account'}
 else if((match=input.match(/^что ты помнишь(?:\s+(?:о|об|обо)\s+(.+?))?[?!.]*$|^покажи(?:,?\s+что ты обо мне знаешь|\s+память)[?!.]*$/iu)))op='show'
 else return null
 if(op==='memory:add'&&!match[1]){const p=active(db);const name=p?.name?.toLowerCase();if(name&&name.length>=3&&match[2].toLowerCase().includes(name))scopeName='project'}
 const args={scope:scopeName,chatId:a.id,source:'command'}
 if(op==='memory:add'){memory(db,op,{...args,text:match[2]});return 'Запомнила. Эту запись можно изменить или удалить в разделе «Память».'}
 if(op==='forget'){
  const list=memory(db,'memory:list',args).entries
  const exact=list.find(m=>m.id===match[2].trim()||m.text.toLowerCase()===match[2].trim().toLowerCase())
  if(!exact)return 'Точное совпадение не найдено. Откройте «Память», чтобы выбрать нужную запись.'
  memory(db,'memory:remove',{...args,id:exact.id});return 'Запись удалена из памяти.'
 }
 // The explicit list command is local, never forwarded to a provider.
 const query=match?.[1]?.toLowerCase();const words=(query?.match(/[\p{L}\p{N}]{4,}/gu)||[]).filter(w=>w!=='наших'&&w!=='моих');const entries=['account',...((query==='мне'||input.startsWith('Покажи, что ты обо мне знаешь'))?[]:['project',...(a.id?['chat']:[])])].flatMap(scope=>memory(db,'memory:list',{scope,chatId:a.id}).entries).filter(m=>!words.length||words.some(w=>m.text.toLowerCase().includes(w.slice(0,Math.max(4,w.length-2)))))
 return entries.length?entries.map(e=>'- ['+({account:'личная',project:'проект',chat:'чат'})[e.scope]+'] '+e.text+(e.enabled?'':' (отключена)')).join('\n'):'Память пока пуста.'
}
function localCommand(db,a){
 const response=command(db,a)
 if(response===null)return null
 let c=db.chats.find(x=>x.id===a.id&&x.root===db.root)
 need(!a.id||c,'Чат недоступен')
 if(!c){c={id:randomUUID(),root:db.root,projectId:active(db).id,title:a.prompt.slice(0,65),messages:[]};db.chats.unshift(c)}
 c.time=Date.now();c.messages.push({role:'user',text:a.prompt,prompt:a.draft||a.prompt,localMemory:true},{role:'assistant',provider:'local-memory',label:'Память',text:response,localMemory:true})
 return c
}
module.exports={ensure,getProject,active,view,activate,rootKey,editProject,statusProject,moveChat,rebind,suspendOnAccountChange,memory,memoryContext,localCommand}
