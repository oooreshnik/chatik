'use strict'
const crypto=require('node:crypto')
const {normalize}=require('./live-work')
const ROLES=Object.freeze({
 research:{label:'Исследователь',color:'cyan',icon:'orbit'},
 review:{label:'Рецензент',color:'violet',icon:'diamond'},
 test:{label:'Тестировщик',color:'amber',icon:'pulse'},
 design:{label:'Дизайнер',color:'pink',icon:'prism'},
 analysis:{label:'Аналитик',color:'green',icon:'grid'},
 helper:{label:'Помощник',color:'blue',icon:'ring'}
})
const ACTIVE=new Set(['queued','preparing','running','stopping'])
const FINAL=new Set(['completed','failed','cancelled','unknown'])
const MAX_ACTIVE=2,MAX_TEXT=24000,MAX_EVENTS=32,MAX_PER_CHAT=16,MAX_STORED=48
const ident=s=>typeof s==='string'&&/^[A-Za-z0-9._:-]{1,128}$/.test(s)?s:null
const text=(v,max)=>typeof v==='string'&&v.trim()&&v.length<=max&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u2028\u2029]/.test(v)?v.trim():null
const check=(v,msg)=>{if(!v)throw Error(msg)}
const copy=v=>structuredClone(v)
function sameScope(a,b){
 return !!a&&!!b&&['db','profileId','projectId','chatId','root','accountStamp','parentTurnId','model','effort'].every(k=>a[k]===b[k])
}
function validScope(s){
 return !!s&&s.db&&s.chat&&s.chat.id===s.chatId&&ident(s.profileId)&&ident(s.projectId)&&ident(s.chatId)&&typeof s.root==='string'&&s.root&&typeof s.accountStamp==='string'&&s.accountStamp&&(!s.parentTurnId||ident(s.parentTurnId))
}
function safeRecord(r){
 if(!r||!ident(r.id)||!ident(r.chatId)||!ident(r.projectId)||!Object.hasOwn(ROLES,r.role)||(!ACTIVE.has(r.status)&&!FINAL.has(r.status)))return null
 const meta=ROLES[r.role]
 return {id:r.id,chatId:r.chatId,projectId:r.projectId,parentTurnId:ident(r.parentTurnId)||null,source:r.source==='parent'?'parent':'user',provider:'codex',access:'read',role:r.role,label:meta.label,color:meta.color,icon:meta.icon,status:r.status,
  prompt:typeof r.prompt==='string'?r.prompt.slice(0,8000):'',model:typeof r.model==='string'?r.model.slice(0,64):'',effort:typeof r.effort==='string'?r.effort.slice(0,16):'',
  startedAt:Number.isSafeInteger(r.startedAt)?r.startedAt:null,updatedAt:Number.isSafeInteger(r.updatedAt)?r.updatedAt:null,endedAt:Number.isSafeInteger(r.endedAt)?r.endedAt:null,
  providerStarted:r.providerStarted===true,terminalVerified:r.terminalVerified===true,stopRequested:r.stopRequested===true,errorCode:typeof r.errorCode==='string'?r.errorCode.slice(0,64):null,
  result:typeof r.result==='string'?r.result.slice(0,MAX_TEXT):'',truncated:r.truncated===true,
  events:Array.isArray(r.events)?r.events.slice(-MAX_EVENTS).map(e=>{if(!e||!ident(e.itemId)||!['started','updated','completed','failed'].includes(e.phase))return null;const normalized=normalize({...e,itemId:e.itemId},Number.isSafeInteger(e.at)?e.at:Date.now());return normalized?{...normalized,itemId:e.itemId}:null}).filter(Boolean):[]}
}
function records(chat){
 return (Array.isArray(chat?.subagents)?chat.subagents:[]).map(safeRecord).filter(r=>r&&r.chatId===chat.id&&r.projectId===chat.projectId).slice(-MAX_PER_CHAT)
}
function updateRecord(chat,row){
 check(chat&&chat.id===row.chatId&&chat.projectId===row.projectId,'Child chat scope changed')
 const list=records(chat),value=safeRecord(row);check(value,'Invalid child record')
 const i=list.findIndex(x=>x.id===row.id)
 if(i>=0)list[i]=value;else list.push(value)
 while(list.length>MAX_PER_CHAT){const j=list.findIndex(x=>FINAL.has(x.status));if(j<0)break;list.splice(j,1)}
 chat.subagents=list
 return value
}
function pruneHistory(db,max=MAX_STORED){
 if(!Array.isArray(db?.chats))return
 const terminal=[]
 for(const c of db.chats){if(!Array.isArray(c.subagents))continue;c.subagents=records(c);for(const r of c.subagents)if(FINAL.has(r.status))terminal.push({c,r})}
 terminal.sort((a,b)=>(b.r.endedAt||b.r.updatedAt||0)-(a.r.endedAt||a.r.updatedAt||0))
 for(const {c,r} of terminal.slice(max)){c.subagents=c.subagents.filter(x=>x.id!==r.id)}
}
function recoverHistory(db,now=Date.now()){
 let changed=false
 for(const c of Array.isArray(db?.chats)?db.chats:[]){
  for(const r of Array.isArray(c.subagents)?c.subagents:[])if(ACTIVE.has(r.status)){
   r.status='unknown';r.errorCode='interrupted-restart';r.endedAt=r.updatedAt=now;r.terminalVerified=false;changed=true
  }
 }
 return changed
}
function createSubagentHarness({resolveScope,alive,confirm,launch,persist,emit,now=Date.now,uuid=crypto.randomUUID,maxActive=MAX_ACTIVE}={}){
 const active=new Map()
 let pending=null,closed=false
 const scopesEqual=(a,b)=>a.db===b.db&&a.profileId===b.profileId&&a.projectId===b.projectId&&a.chatId===b.chatId&&a.root===b.root&&a.accountStamp===b.accountStamp
 const publicList=scope=>records(scope.chat)
 function notify(entry,force=true){
  if(!alive(entry.scope))return false
  let row
  try{row=persist(entry.scope,entry.row)}catch{return false}
  if(force)try{emit(entry.scope,{kind:'subagent:change',chatId:row.chatId,projectId:row.projectId,parentTurnId:row.parentTurnId,child:row})}catch{}
  entry.onProgress?.({...row,usage:entry.usage})
  return true
 }
 function validIntent(input){
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!['chatId','projectId','parentTurnId','role','prompt','model','effort'].includes(k)))throw Error('Invalid subagent request')
  check(ident(input.chatId)&&ident(input.projectId),'Select exact child chat/project')
  check(Object.hasOwn(ROLES,input.role),'Choose a known subagent role')
  const prompt=text(input.prompt,8000);check(prompt,'Subagent prompt must be 1–8000 characters')
  check(!input.parentTurnId||ident(input.parentTurnId),'Invalid parent turn')
  return {...input,prompt}
 }
 function intentScope(input,source,sourceRef){
  const s=resolveScope(input,source,sourceRef);check(validScope(s),'Subagent scope unavailable');return s
 }
 function update(entry,status,errorCode=null){
  entry.row.status=status;entry.row.updatedAt=now()
  if(errorCode)entry.row.errorCode=errorCode
  if(FINAL.has(status))entry.row.endedAt=entry.row.updatedAt
  notify(entry);return entry.row
 }
 function onEvent(entry,e){
  if(active.get(entry.row.id)!==entry||!alive(entry.scope)){if(!entry.row.stopRequested){entry.row.stopRequested=true;try{entry.task?.stop()}catch{}}return}
  if(!e||typeof e!=='object')return
  const r=entry.row
  if(e.kind==='tokens'&&[e.input,e.output].every(n=>Number.isSafeInteger(n)&&n>=0)){
   entry.usage={input:e.input,output:e.output}
   entry.onProgress?.({id:r.id,status:r.status,usage:entry.usage})
  }
  if(e.kind==='provider-turn'||e.kind==='text'||e.kind==='live-work'){
   if(!r.providerStarted){r.providerStarted=true;if(!r.stopRequested)update(entry,'running')}
  }
  if(e.kind==='text'&&typeof e.value==='string'){
   const remain=Math.max(0,MAX_TEXT-r.result.length);r.result+=e.value.slice(0,remain);if(e.value.length>remain)r.truncated=true
   if(now()-entry.lastSave>=250){entry.lastSave=now();r.updatedAt=now();notify(entry)}
  }else if(e.kind==='live-work'){
   const detail=normalize(e.event);if(detail){
    const idx=r.events.findIndex(x=>x.itemId===detail.itemId)
    if(idx>=0&&['completed','failed'].includes(r.events[idx].phase))return
    if(idx>=0)r.events[idx]={...r.events[idx],...detail};else r.events.push(detail)
    r.events=r.events.slice(-MAX_EVENTS);r.updatedAt=now();notify(entry)
   }
  }else if(e.kind==='provider-terminal'&&e.terminal===true&&['completed','failed','cancelled'].includes(e.status)){
   entry.terminal=e.status;r.terminalVerified=true
  }else if(e.kind==='ask'&&typeof e.id==='string'){try{entry.task?.respond(e.id,false)}catch{}}
 }
 async function run(entry){
  let cleanup
  try{
   if(entry.row.stopRequested){update(entry,'cancelled','stopped-before-launch');return}
   update(entry,'preparing')
   const result=await launch(entry.scope,entry.row,{emit:e=>onEvent(entry,e),continue:()=>active.get(entry.row.id)===entry&&alive(entry.scope)&&!entry.row.stopRequested})
   cleanup=result?.cleanup;entry.task=result?.task
   check(entry.task&&typeof entry.task.stop==='function'&&entry.task.done&&typeof entry.task.done.then==='function','Subagent runtime unavailable')
   if(entry.row.stopRequested||!alive(entry.scope)){entry.row.stopRequested=true;entry.task.stop()}
   const failure=await entry.task.done
   if(entry.terminal==='completed'&&!entry.row.stopRequested&&!failure)update(entry,'completed')
   else if(entry.terminal==='cancelled'||entry.row.stopRequested)update(entry,'cancelled',entry.terminal?'provider-cancelled':'local-stop-terminal-unverified')
   else if(entry.terminal==='failed')update(entry,'failed','provider-failed')
   else update(entry,'unknown','terminal-unverified')
  }catch{
   if(entry.row.stopRequested)update(entry,'cancelled','stopped-before-launch')
   else update(entry,'failed','launch-failed')
  }finally{
   active.delete(entry.row.id);try{await cleanup?.()}catch{}
  }
 }
 async function start(input,{source='user',sourceRef=null,guard,onProgress}={}){
  check(!closed,'Subagent service unavailable')
  check(['user','parent'].includes(source),'Invalid subagent source')
  const req=validIntent(input)
  check(active.size<maxActive&&!pending,'Subagent limit or another confirmation pending')
  const scope=intentScope(req,source,sourceRef),reservation={scope};pending=reservation
  try{
   const accepted=await confirm(scope,req,source)
   if(!accepted||pending!==reservation||closed||guard&&!guard())return {cancelled:true}
   const current=intentScope(req,source,sourceRef)
   check(sameScope(scope,current)&&alive(scope)&&active.size<maxActive,'Subagent scope changed')
   const id=uuid(),at=now(),row={id,chatId:scope.chatId,projectId:scope.projectId,parentTurnId:scope.parentTurnId||null,source,provider:'codex',access:'read',role:req.role,prompt:req.prompt,model:scope.model||'',effort:scope.effort||'',status:'queued',startedAt:at,updatedAt:at,providerStarted:false,terminalVerified:false,stopRequested:false,result:'',events:[]}
   const entry={scope,row,task:null,terminal:null,lastSave:0,onProgress}
   active.set(id,entry)
   if(!notify(entry)){active.delete(id);throw Error('Subagent could not be saved')}
   const done=run(entry)
   // Never expose promises or provider controls across IPC.
   return guard?{child:safeRecord(row),finished:done.then(()=>safeRecord(row))}:{child:safeRecord(row)}
  }finally{if(pending===reservation)pending=null}
 }
 function list(scope){check(validScope(scope)&&alive(scope),'Subagent scope unavailable');return publicList(scope)}
 async function steer(scope,id,message){
  const entry=active.get(id)
  check(entry&&scopesEqual(scope,entry.scope)&&alive(scope)&&entry.row.status==='running'&&entry.task?.steer,'Уточнение недоступно.')
  check(text(message,800),'Укажите уточнение до 800 символов.')
  await entry.task.steer(message)
 }
 function stopCaptured(scope,id){
  const e=active.get(id);check(e&&validScope(scope)&&scopesEqual(scope,e.scope),'Subagent already ended or scope changed')
  if(e.row.stopRequested)return safeRecord(e.row)
  e.row.stopRequested=true;update(e,'stopping');try{e.task?.stop()}catch{}return safeRecord(e.row)
 }
 function stop(scope,id){
  check(alive(scope),'Subagent already ended or scope changed')
  return stopCaptured(scope,id)
 }
 function parentResult(scope,id){
  check(validScope(scope)&&alive(scope)&&ident(scope.parentTurnId),'Parent turn unavailable')
  const r=publicList(scope).find(x=>x.id===id&&x.parentTurnId===scope.parentTurnId&&x.source==='parent')
  check(r,'Child result outside parent scope')
  return {id:r.id,status:r.status,terminalVerified:r.terminalVerified,result:r.status==='completed'&&r.terminalVerified?r.result:'',truncated:r.truncated}
 }
 function cancelPending(){pending=null}
 function stopAll(){cancelPending();for(const e of active.values()){e.row.stopRequested=true;update(e,'stopping');try{e.task?.stop()}catch{}}}
 return {start,list,stop,stopCaptured,steer,parentResult,stopAll,cancelPending,close(){closed=true;stopAll()},count:()=>active.size,items:()=>[...active.values()].map(e=>({scope:e.scope,row:safeRecord(e.row)})),pending:()=>!!pending}
}
module.exports={ROLES,MAX_ACTIVE,MAX_TEXT,MAX_EVENTS,records,updateRecord,pruneHistory,recoverHistory,createSubagentHarness}
