'use strict'
// Current-window commands are deliberately NOT peer commands. No ACL, mailbox,
// receiver capability, remote routing or implicit permission changes.
const crypto=require('node:crypto')
const MAX=128
const valid=v=>typeof v==='string'&&v.length>0&&v.length<=256
const prompt=v=>typeof v==='string'&&v.trim().length>0&&v.length<=12000
function createLocalDispatcher({profileId,snapshot,authorized,execute,now=Date.now,uuid=crypto.randomUUID}={}){
 let context=null,epoch=null,identity=null,generation=0,pending=null
 const receipts=new Map(),controls=new Map()
 const available=()=>{try{return authorized()===true}catch{return false}}
 function current(){
  let s;try{s=available()?snapshot():null}catch{}
  if(!s||!valid(s.scopeKey)||!Array.isArray(s.projects)||!s.projects.length){
   if(context!==null){context=null;epoch=identity=null;generation++}return null
  }
  if(context!==s.scopeKey){context=s.scopeKey;epoch=uuid();identity=crypto.randomBytes(32).toString('hex');generation++}
  return {profileId,epoch,identity,local:true,provider:'codex',busy:!!s.busy,projects:s.projects,...(s.tasksKnown===true?{tasksKnown:true,activeTasks:s.activeTasks}:{}),asOf:now()}
 }
 function target(){
  const s=current()
  if(!s)return null
  if(pending)return {...s,busy:true,projects:s.projects.map(p=>({...p,canCreate:false,createAccess:[],chats:p.chats.map(c=>({...c,canStart:false}))}))}
  return s
 }
 function validIntent(i,s){
  if(!i||!s||i.targetProfileId!==profileId||i.targetEpoch!==s.epoch||i.identity!==s.identity||!['create-chat','start','steer','stop'].includes(i.kind))return false
  const p=s.projects.find(x=>x.projectId===i.projectId),c=p?.chats?.find(x=>x.chatId===i.chatId)
  if(!p)return false
  if(i.kind==='create-chat')return i.chatId===null&&p.canCreate===true&&p.createAccess?.includes(i.access)&&typeof i.title==='string'&&i.title.trim()&&i.title.length<=65&&!/[\x00-\x1f\x7f]/.test(i.title)&&(i.prompt===undefined||prompt(i.prompt))
  if(i.kind==='start')return !!c&&c.canStart===true&&c.access===i.access&&prompt(i.prompt)
  return !!c&&valid(c.turnId)&&c.turnId===i.turnId&&i.access==='read'&&(i.kind==='stop'?c.canStop===true:c.canSteer===true&&c.access==='read'&&prompt(i.prompt))
 }
 function view(r){return {commandId:r.commandId,state:r.state,code:r.code,at:r.at,...(r.chatId?{chatId:r.chatId}:{})}}
 function submit(intent,{confirmed=false}={}){
  const control=['stop','steer'].includes(intent?.kind)
  if(confirmed!==true||!control&&pending||control&&controls.size>=4||!validIntent(intent,current()))throw Error('Local command context changed or unavailable')
  const s=current(),g=generation,id=uuid(),i={...intent},r={commandId:id,state:'queued',code:'local-confirmed',at:now(),chatId:i.chatId}
  const job={id,g};if(control)controls.set(id,job);else pending=job
  while(receipts.size>=MAX)receipts.delete(receipts.keys().next().value)
  receipts.set(id,r)
  const guard=()=>(control?controls.get(id)===job:pending===job)&&g===generation&&validIntent(i,current())
  const report=(state,code,chatId)=>{
   if(!['accepted','finished','rejected','unknown'].includes(state)||typeof code!=='string'||code.length>80||!receipts.has(id))return
   if(['finished','rejected','unknown'].includes(r.state))return
   r.state=state;r.code=code;r.at=now();if(valid(chatId))r.chatId=chatId
  }
  Promise.resolve().then(async()=>{
   if(!guard()){report('rejected','scope-changed');return}
   try{const result=await execute(i,{guard,report,commandId:id});if(!result||!['accepted','finished','rejected','unknown'].includes(result.state))report('unknown','result-unverified');else report(result.state,result.code||'result-unverified',result.chatId)}
   catch{report('unknown','result-unverified')}
  }).finally(()=>{if(control)controls.delete(id);else if(pending===job)pending=null})
  return view(r)
 }
 function status(id){const r=receipts.get(id);return r?view(r):null}
 function clear(){generation++;context=null;epoch=identity=null;pending=null;controls.clear();receipts.clear()}
 return {target,submit,status,clear}
}
module.exports={createLocalDispatcher}
