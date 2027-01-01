'use strict'
// Main-only adapter. Actual local journal liveness and durable task-pool proof.
// No raw title/prompt/path, provider calls, timers, IPC or device discovery.
const {createHash}=require('node:crypto')
const {createM5TaskProjection,ACK_TIMEOUT}=require('./m5-task-projection')
const {VERSION}=require('./portable-events')
const ID=/^[A-Za-z0-9._:-]{1,128}$/
const PIPE_ID=/^[A-Za-z0-9._:-]{1,256}$/
const FIELDS=['profileId','projectId','chatId','deviceSession','consumerSession','routeEpoch']
const TASK_FIELDS=['profileId','projectId','chatId','taskId']
const ACTIVE=new Set(['thinking','reading','editing','checking','tool','approval','responding'])
const PROVIDERS=new Set(['codex','claude'])
const PROOFS={planner:new Set(['planner-receipt','user-marked']),scheduled:new Set(['recovery-ledger']),recovery:new Set(['recovery-ledger']),workflow:new Set(['workflow-receipts']),goal:new Set(['user-confirmed-criteria'])}
const TASK_RESULTS=new Set(['accepted','busy','unavailable','unconfirmed','full','conflict','invalid'])
const id=v=>typeof v==='string'&&ID.test(v)
const pipeId=v=>typeof v==='string'&&PIPE_ID.test(v)
const obj=v=>!!v&&typeof v==='object'&&!Array.isArray(v)
const exact=(v,ks)=>obj(v)&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k))
const timestamp=v=>Number.isSafeInteger(v)&&v>0
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex')
const key=v=>JSON.stringify(TASK_FIELDS.map(k=>v[k]))
const linkKey=v=>JSON.stringify([v.source,v.sourceId])
const samePipe=(a,b)=>!!a&&!!b&&FIELDS.every(k=>a[k]===b[k])
function pipeScope(v){
 if(!obj(v)||!FIELDS.every(k=>pipeId(v[k]))||!id(v.profileId)||v.authorized!==true||v.shareTasksEnabled!==true||v.connected!==true)return null
 const slot=v.profileSlot??1
 if(!Number.isInteger(slot)||slot<1||slot>5)return null
 return Object.freeze({...Object.fromEntries(FIELDS.map(k=>[k,v[k]])),slot})
}
const sameOwner=(a,b)=>samePipe(a,b)&&a.slot===b.slot
function sourceScope(v){return exact(v,FIELDS)&&FIELDS.every(k=>pipeId(v[k]))?v:null}
function freshAt(at,now,ms){return timestamp(at)&&at<=now&&now-at<=ms}
function taskScope(profileId,projectId,chatId,taskId){return {profileId,projectId,chatId,taskId}}
function logicalScope(row){return taskScope(row.profileId,row.projectId,row.chatId,'logical:'+hash([row.source,row.sourceId]))}
function turnScope(profileId,row){return taskScope(profileId,row.projectId,row.chatId,'turn:'+hash(row.turnId))}
function uniqueIndex(rows,k){
 const out=new Map(),bad=new Set()
 for(const row of rows){const i=k(row);if(i===null)continue;if(out.has(i))bad.add(i);else out.set(i,row)}
 for(const i of bad)out.delete(i)
 return {out,bad}
}
function poolRows(pool,profileId){
 if(!obj(pool)||pool.version!==1||pool.profileId!==profileId||!Array.isArray(pool.rows)||pool.rows.length>100||!Number.isSafeInteger(pool.total)||pool.total<pool.rows.length||typeof pool.truncated!=='boolean'||(!pool.truncated&&pool.total!==pool.rows.length)||!obj(pool.sources))return new Map()
 const {out}=uniqueIndex(pool.rows,v=>obj(v)&&Object.hasOwn(PROOFS,v.source)&&id(v.sourceId)?linkKey(v):null)
 for(const [k,r] of out)if(r.profileId!==profileId||!id(r.projectId)||!id(r.chatId)||pool.sources[r.source]?.state!=='ok'||!Array.isArray(r.issues)||r.issues.length||!timestamp(r.updatedAt))out.delete(k)
 return out
}
function linkRows(raw,pool,commands){
 if(raw===undefined)return {turns:new Map(),ambiguous:new Set()}
 if(!Array.isArray(raw)||raw.length>100)return {turns:new Map(),ambiguous:new Set(pool.keys())}
 const byTurn=new Map(),byPool=new Map(),ambiguous=new Set()
 for(const l of raw){
  if(!obj(l)||!Object.hasOwn(PROOFS,l.source)||!id(l.sourceId))continue
  const k=linkKey(l),r=pool.get(k)
  if(!r)continue
  const fields=['source','sourceId','projectId','chatId','turnId',...(l.source==='planner'?['attemptId']:[])]
  if(!exact(l,fields)||!id(l.turnId)||l.projectId!==r.projectId||l.chatId!==r.chatId||l.source==='planner'&&(!id(l.attemptId)||r.latestAttemptId!==l.attemptId)){ambiguous.add(k);continue}
  const cmd=commands.get(l.turnId)
  if(!cmd||cmd.projectId!==r.projectId||cmd.chatId!==r.chatId){ambiguous.add(k);continue}
  if(byPool.has(k)){ambiguous.add(k);continue}
  if(byTurn.has(l.turnId)){ambiguous.add(k);ambiguous.add(byTurn.get(l.turnId));continue}
  byPool.set(k,l.turnId);byTurn.set(l.turnId,k)
 }
 for(const k of ambiguous){const t=byPool.get(k);if(t!==undefined)byTurn.delete(t)}
 return {turns:byTurn,ambiguous}
}
function readCandidates(input,owner,now,freshnessMs){
 if(!obj(input)||input.profileId!==owner.profileId||!Array.isArray(input.commandRows)||input.commandRows.length>1200)return null
 const {out:commands}=uniqueIndex(input.commandRows,r=>obj(r)&&id(r.turnId)?r.turnId:null)
 for(const [k,r] of commands)if(!id(r.projectId)||!id(r.chatId)||!PROVIDERS.has(r.provider)||!timestamp(r.updatedAt)||r.updatedAt>now)commands.delete(k)
 const pool=poolRows(input.pool,owner.profileId),links=linkRows(input.links,pool,commands),activeLogical=new Set(),activeChats=new Set(),candidates=new Map()
 function add(scope,state,at,stage){
  if(!freshAt(at,now,freshnessMs))return
  const k=key(scope)
  if(candidates.has(k)){candidates.set(k,null);return}
  candidates.set(k,{scope,state,at,...(stage?{stage}:{})})
 }
 for(const cmd of commands.values()){
  if(cmd.active!==true||cmd.endedAt!==null||!ACTIVE.has(cmd.status)||cmd.quotaStop===true)continue
  activeChats.add(JSON.stringify([cmd.projectId,cmd.chatId]))
  const linked=links.turns.get(cmd.turnId),r=linked?pool.get(linked):null
  if(r){
   activeLogical.add(linked)
   if(r.status==='completed'||r.status==='failed'||r.status==='cancelled')continue
   if(r.source==='planner'&&!['starting','running'].includes(r.latestAttemptStatus))continue
   add(logicalScope(r),'running',cmd.updatedAt,cmd.status)
  }else add(turnScope(owner.profileId,cmd),'running',cmd.updatedAt,cmd.status)
 }
 for(const [k,r] of pool){
  if(links.ambiguous.has(k)||activeLogical.has(k)||r.status!=='completed'||!PROOFS[r.source].has(r.completionProof))continue
  // Do not guess which logical card a provider turn belongs to from a chat.
  if(activeChats.has(JSON.stringify([r.projectId,r.chatId])))continue
  add(logicalScope(r),'completed',r.updatedAt)
 }
 return [...candidates.values()].filter(Boolean)
}
function createM5TaskOutput29({readScope,readSources,send,now=Date.now,freshnessMs=90000,refreshMs=45000,maxRecords=256}={}){
 if(![readScope,readSources,send,now].every(f=>typeof f==='function'))throw Error('Invalid M5 task output owner')
 let bound=null,fence=null,pending=null,uncertain=false,revision=0
 const known=new Map(),allowed=new Set()
 function current(){try{return pipeScope(readScope())}catch{return null}}
 const clock=()=>{const t=now();if(!timestamp(t))throw Error('Invalid M5 task clock');return t}
 const authorized=scope=>!!bound&&!uncertain&&sameOwner(current(),bound)&&scope.profileId===bound.profileId&&allowed.has(key(scope))
 const projection=createM5TaskProjection({authorizeScope:authorized,profileSlot:s=>authorized(s)?bound.slot:null,now,freshnessMs,refreshMs,maxRecords})
 function clearRows(){pending=null;known.clear();allowed.clear();projection.clear()}
 function detach(){clearRows();bound=null;uncertain=false}
 function disconnect(){if(bound)fence=bound;detach()}
 function stopUncertain(){clearRows();uncertain=true}
 function adopt(scope){if(bound&&!sameOwner(bound,scope))detach();if(!bound)bound=scope}
 function observe(t){
  let input,rows
  try{input=readSources();rows=readCandidates(input,bound,t,freshnessMs)}catch{rows=null}
  allowed.clear()
  if(!rows||!sameOwner(current(),bound))return false
  for(const row of rows){
   const k=key(row.scope),previous=known.get(k),sig=JSON.stringify([row.state,row.stage??null,row.at])
   if(previous&&row.at<previous.at||previous?.state==='completed'&&row.state!=='completed')continue
   if(previous&&sig===previous.sig){allowed.add(k);continue}
   if(previous&&row.at===previous.at&&!(previous.state==='running'&&row.state==='completed'))continue
   if(!previous&&known.size>=maxRecords||revision>=Number.MAX_SAFE_INTEGER)continue
   allowed.add(k)
   const ok=projection.ingest({schemaVersion:VERSION,eventId:'m5-source:'+hash(k),kind:'task.status',scope:row.scope,at:row.at,state:row.state,revision:++revision,...(row.stage?{stage:row.stage}:{}),...(row.state==='completed'?{confirmed:true}:{})})
   if(ok)known.set(k,{at:row.at,state:row.state,sig});else allowed.delete(k)
  }
  return true
 }
 function tick(){
  let t,scope
  try{t=clock();scope=current()}catch{detach();return false}
  if(!scope){fence=null;detach();return false}
  if(fence&&sameOwner(fence,scope))return false
  fence=null;adopt(scope)
  if(uncertain)return false
  if(pending&&(t<pending.at||t-pending.at>=ACK_TIMEOUT)){stopUncertain();return false}
  if(!observe(t)||pending)return false
  const offered=projection.next()
  if(!offered)return false
  if(!sameOwner(current(),bound)){detach();return false}
  pending={offered,at:t}
  const record=Object.freeze({...offered.request,attempt_id:offered.attemptId})
  try{if(send(record)===true)return true}catch{}
  stopUncertain();return false
 }
 function receive(event,pipe){
  const proof=sourceScope(pipe),scope=current()
  if(!proof||!obj(event))return false
  if(event.kind==='channel'&&exact(event,['kind','role','state'])&&event.role==='control'){
   if(event.state==='disconnected'&&bound&&samePipe(proof,bound)){disconnect();return true}
   if(event.state==='connected'&&scope&&samePipe(proof,scope)&&fence&&sameOwner(fence,scope)){fence=null;return true}
   return false
  }
  if(!bound||!scope||uncertain||!sameOwner(scope,bound)||!samePipe(proof,bound)||!pending||!exact(event,['kind','attempt_id','result'])||event.kind!=='task-result'||event.attempt_id!==pending.offered.attemptId||!TASK_RESULTS.has(event.result))return false
  let t
  try{t=clock()}catch{stopUncertain();return false}
  if(t<pending.at||t-pending.at>=ACK_TIMEOUT){stopUncertain();return false}
  const a=pending.offered
  if(!projection.ack(a,event.result))return false
  pending=null;return true
 }
 function status(){const v=projection.status();return Object.freeze({state:uncertain?'uncertain':pending?'inflight':bound&&sameOwner(current(),bound)?'ready':'disconnected',records:v.records,reserved:v.reserved,pending:v.pending,blocked:v.blocked})}
 return Object.freeze({tick,receive,disconnect,status})
}
module.exports={createM5TaskOutput29}
