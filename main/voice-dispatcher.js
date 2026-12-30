'use strict'
// A narrow, proposal-only Gemini dispatcher. Broker is the sole execution authority.
const ID=/^[A-Za-z0-9._:-]{1,256}$/
const need=(v,msg)=>{if(!v)throw Error(msg)}
const id=v=>{need(typeof v==='string'&&ID.test(v),'Invalid ID');return v}
const label=(v,n=100)=>typeof v==='string'?v.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g,' ').slice(0,n):''
const text=(v,n=12000)=>{need(typeof v==='string'&&v.trim()&&v.length<=n&&!/[\u0000]/.test(v),'Invalid prompt');return v.trim()}
const str={type:'STRING'},access={type:'STRING',enum:['read','write']}
const tool=(name,description,props,required=[])=>({name,description,dispatcherOnly:true,parameters:{type:'OBJECT',properties:props,required}})
const selectors={profileId:str,projectId:str,chatId:str}
const TOOLS=[
 tool('list_profiles','List opted-in, available Chatik workspace profile IDs, names, actual status and active-task counts. Read only.',{}),
 tool('get_profile_status','Read the actual state of one opted-in profile, no account details or transcripts.',{profileId:str},['profileId']),
 tool('list_profile_projects','Read project names and IDs plus actual new-chat availability and permitted access. No files or paths.',{profileId:str},['profileId']),
 tool('list_profile_chats','Read existing chat IDs, titles and actual start/steer/stop capability for one selected project. No chat messages.',{profileId:str,projectId:str},['profileId','projectId']),
 tool('list_tasks','Read current active task IDs, status and scope in one opted-in profile; no prompt or result content.',{profileId:str},['profileId']),
 tool('propose_new_chat','Prepare creation of one named chat in the selected existing project, optionally with one exact task to start after creation. Only permitted when project canCreate is true and access is available. If no task was requested, omit prompt. Never executes automatically.',{profileId:str,projectId:str,title:str,access,prompt:str},['profileId','projectId','title','access']),
 tool('propose_task','Prepare one exact, visible task proposal for an existing chat. Never starts automatically. First use the list tools and confirm the exact profile, project, chat and access with the user.',{...selectors,access,prompt:str},['profileId','projectId','chatId','access','prompt']),
 tool('propose_steer','Prepare an exact clarification for a currently active task ID. Never sends automatically; wait for explicit visible approval.',{...selectors,turnId:str,prompt:str},['profileId','projectId','chatId','turnId','prompt']),
 tool('propose_stop','Prepare stop for one exact currently active task ID. Never stops automatically; wait for explicit visible approval.',{...selectors,turnId:str},['profileId','projectId','chatId','turnId'])
]
const DESCRIPTORS=new Map(TOOLS.map(t=>[t.name,t]))
const status=v=>['working','running','idle','available','waiting','waiting-limit','waiting-quota','starting','paused','offline','unavailable','unknown','completed','failed','cancelled','error','preparing','thinking','reading','editing','checking','approval','responding'].includes(v)?v:'unknown'
function createVoiceDispatcher({authorized,targets,prepare,discard=()=>{},emit=()=>{},now=Date.now}){
 const seen=new Map(),pending=new Map(),preparing=new Map();let session=null
 function clear(){const ids=[...pending.keys()];pending.clear();preparing.clear();seen.clear();session=null;for(const k of ids)try{discard(k)}catch{}if(ids.length)emit({kind:'command-center:voice-clear',ids})}
 function verifySession(scope){need(scope?.dispatcher===true&&typeof scope.dispatcherSession==='string'&&authorized(scope)===true,'Dispatcher unavailable');if(session!==scope.dispatcherSession){clear();session=scope.dispatcherSession}}
 function settle(id){pending.delete(id)}
 function prune(){for(const [k,v] of pending)if(v.until<=now()){pending.delete(k);try{discard(k)}catch{}}}
 function sanitizeTarget(t){
  if(!t||typeof t.profileId!=='string'||!ID.test(t.profileId)||typeof t.epoch!=='string'||!t.epoch||t.epoch.length>256||t.available!==true)return null
  const projects=(Array.isArray(t.projects)?t.projects:[]).slice(0,40).filter(p=>p&&ID.test(p.id||'')).map(p=>({id:p.id,name:label(p.name),canCreate:p.canCreate===true,createAccess:p.canCreate===true&&Array.isArray(p.createAccess)?[...new Set(p.createAccess.filter(x=>['read','write'].includes(x)))]:[],unavailableReason:label(p.unavailableReason,180),chats:(Array.isArray(p.chats)?p.chats:[]).slice(0,80).filter(c=>c&&ID.test(c.id||'')&&['read','write'].includes(c.access)).map(c=>({id:c.id,title:label(c.title),access:c.access,model:label(c.model,60),effort:label(c.effort,30),canStart:c.canStart===true,canSteer:c.canSteer===true,canStop:c.canStop===true,unavailableReason:label(c.unavailableReason,180)}))}))
  const tasks=(Array.isArray(t.tasks)?t.tasks:[]).slice(0,80).filter(a=>a&&ID.test(a.projectId||'')&&ID.test(a.chatId||'')&&ID.test(a.turnId||'')&&['read','write'].includes(a.access)&&projects.some(p=>p.id===a.projectId&&p.chats.some(c=>c.id===a.chatId))).map(a=>({projectId:a.projectId,chatId:a.chatId,turnId:a.turnId,access:a.access,status:status(a.status),startedAt:Number.isFinite(a.startedAt)?a.startedAt:null}))
  return {profileId:t.profileId,epoch:t.epoch,name:label(t.name),status:status(t.status),projects,tasks}
 }
 async function fresh(scope){
  verifySession(scope);const token=session,raw=await targets();need(authorized(scope)===true&&session===token,'Dispatcher session ended')
  return (Array.isArray(raw)?raw:[]).slice(0,20).map(sanitizeTarget).filter(Boolean)
 }
 function select(rows,p){const t=rows.find(t=>t.profileId===id(p));need(t,'Profile is not available');return t}
 function profileMeta(t){return {profileId:t.profileId,name:t.name,status:t.status,activeTasks:t.tasks.length}}
 function readTarget(t){
  seen.set(t.profileId,t.epoch)
  return t
 }
 function argsFor(name,args){
  need(DESCRIPTORS.has(name)&&args&&typeof args==='object'&&!Array.isArray(args),'Unsupported tool')
  const d=DESCRIPTORS.get(name).parameters,keys=Object.keys(args)
  need(keys.every(k=>Object.hasOwn(d.properties,k))&&d.required.every(k=>Object.hasOwn(args,k)),'Invalid parameters')
  return args
 }
 async function invoke(name,args,scope){
  args=argsFor(name,args||{});verifySession(scope);prune()
  const rows=await fresh(scope)
  if(name==='list_profiles')return {profiles:rows.map(t=>profileMeta(readTarget(t)))}
  const t=select(rows,args.profileId)
  if(name==='get_profile_status')return profileMeta(readTarget(t))
  if(name==='list_profile_projects')return {profileId:t.profileId,projects:readTarget(t).projects.map(({id,name,canCreate,createAccess,unavailableReason})=>({id,name,canCreate,createAccess,unavailableReason}))}
  if(name==='list_tasks')return {profileId:t.profileId,tasks:readTarget(t).tasks}
  const project=t.projects.find(x=>x.id===id(args.projectId));need(project,'Unknown project')
  if(name==='list_profile_chats')return {profileId:readTarget(t).profileId,projectId:project.id,chats:project.chats}
  need(seen.get(t.profileId)===t.epoch,'Profile changed; list its state again')
  const creating=name==='propose_new_chat',kind=creating?'create-chat':name==='propose_task'?'start':name==='propose_steer'?'steer':'stop'
  const chat=creating?null:project.chats.find(x=>x.id===id(args.chatId));need(creating||chat,'Unknown chat')
  const cmd={targetProfileId:t.profileId,targetEpoch:t.epoch,projectId:project.id,chatId:creating?null:chat.id,kind,access:creating?args.access:kind==='start'?chat.access:'read'}
  if(creating){
   need(project.canCreate&&project.createAccess.includes(args.access),'New chat unavailable in selected project')
   need(typeof args.title==='string'&&args.title.trim()&&args.title.trim().length<=65&&!/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(args.title),'Invalid new chat title')
   cmd.title=args.title.trim()
   if(args.prompt!==undefined){need(typeof args.prompt==='string'&&args.prompt.length<=12000&&!/[\u0000]/.test(args.prompt),'Invalid prompt');if(args.prompt.trim())cmd.prompt=text(args.prompt)}
  }else if(kind==='start'){
   need(args.access===chat.access,'Selected access differs from the chat');need(chat.canStart,'Chat is not ready to start')
   need(!t.tasks.some(a=>a.projectId===project.id&&a.chatId===chat.id),'Chat already has an active task')
   cmd.prompt=text(args.prompt)
  }else{
   const turn=t.tasks.find(a=>a.projectId===project.id&&a.chatId===chat.id&&a.turnId===id(args.turnId));need(turn&&turn.access===chat.access,'Task is no longer active')
   need(kind==='steer'?chat.canSteer&&chat.access==='read':chat.canStop,'Requested active-task command is unavailable')
   cmd.turnId=turn.turnId;if(kind==='steer')cmd.prompt=text(args.prompt,8000)
  }
  const key=JSON.stringify(cmd),existing=[...pending.values()].find(x=>x.key===key)
  const result=p=>({ok:true,proposalCreated:true,proposalId:p.id,expiresAt:p.until,message:'Предложение показано пользователю. Команда не запускалась. Дождитесь явного подтверждения в интерфейсе.'})
  if(existing)return result(existing)
  if(preparing.has(key))return preparing.get(key)
  need(pending.size+preparing.size<4,'Confirm or dismiss pending proposals')
  const token=session
  const job=(async()=>{
  const p=await prepare(cmd)
  if(!p||typeof p.proposalId!=='string'||!ID.test(p.proposalId))throw Error('Proposal unavailable')
  const exact=p.targetProfileId===cmd.targetProfileId&&p.targetEpoch===cmd.targetEpoch&&p.projectId===cmd.projectId&&p.chatId===cmd.chatId&&p.kind===cmd.kind&&p.access===cmd.access&&p.actualAccess===(creating?cmd.access:chat.access)&&(p.prompt??null)===(cmd.prompt??null)&&(p.turnId??null)===(cmd.turnId??null)&&(p.title??null)===(cmd.title??null)&&Number.isFinite(p.expiresAt)&&p.expiresAt>now()&&p.expiresAt<=now()+300000
  if(!exact||!authorized(scope)||session!==token||pending.size>=4){try{discard(p.proposalId)}catch{}throw Error('Proposal changed or session ended')}
  const record={id:p.proposalId,key,until:p.expiresAt};pending.set(record.id,record)
  const proposal={proposalId:record.id,expiresAt:record.until,targetProfileId:cmd.targetProfileId,profileName:label(p.profileName),projectId:cmd.projectId,projectName:label(p.projectName),chatId:cmd.chatId,chatTitle:label(p.chatTitle),kind,access:cmd.access,actualAccess:p.actualAccess,...(cmd.title?{title:cmd.title}:{}),...(cmd.prompt?{prompt:cmd.prompt}:{}),...(cmd.turnId?{turnId:cmd.turnId}:{}),...(chat?.model?{model:chat.model}:{}),...(chat?.effort?{effort:chat.effort}:{})}
  emit({kind:'command-center:voice-proposal',proposal});return result(record)
  })()
  preparing.set(key,job)
  try{return await job}finally{if(preparing.get(key)===job)preparing.delete(key)}
 }
 return {invoke,clear,settle,has:name=>DESCRIPTORS.has(name)}
}
// Adapt only the broker's whitelisted, authenticated descriptor. Never forward identity.
function projectBrokerTargets(rows,nameFor=()=>null){
 return (Array.isArray(rows)?rows:[]).slice(0,20).map(t=>{
  const projects=(Array.isArray(t?.projects)?t.projects:[]).map(p=>({id:p.projectId,name:p.name,canCreate:p.canCreate===true,createAccess:p.createAccess,unavailableReason:p.unavailableReason,chats:(Array.isArray(p.chats)?p.chats:[]).map(c=>({id:c.chatId,title:c.title,access:c.access,canStart:c.canStart===true,canSteer:c.canSteer===true,canStop:c.canStop===true,unavailableReason:c.unavailableReason}))}))
  const tasks=(Array.isArray(t?.projects)?t.projects:[]).flatMap(p=>(Array.isArray(p.chats)?p.chats:[]).filter(c=>c.turnId).map(c=>({projectId:p.projectId,chatId:c.chatId,turnId:c.turnId,status:c.status,access:c.access})))
  return {profileId:t.profileId,epoch:t.epoch,name:nameFor(t.profileId)||t.profileId,available:true,status:t.busy?'working':'idle',projects,tasks}
 })
}
module.exports={TOOLS,createVoiceDispatcher,projectBrokerTargets}
