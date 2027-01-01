'use strict'
// Trusted main-only projection, not a transport, IPC endpoint or device service.
// All fields crossing the boundary are fixed strings, opaque hashes or enums.
const crypto=require('node:crypto')
const {VERSION,eventEnvelope}=require('./portable-events')
const MAX_SLOTS=4, DEVICE_TTL=120000, ACK_TIMEOUT=5000, SLOT_GRACE=5000, SEND_GAP=1100
const STAGES=new Map([['thinking','THINKING'],['reading','READING'],['editing','EDITING'],['checking','CHECKING'],['tool','TOOL'],['approval','CHECK PC'],['responding','RESPONDING'],['planning','PLANNING'],['testing','TESTING'],['building','BUILDING'],['reviewing','REVIEWING']])
const TASK_STATES=new Set(['queued','scheduled','running','waiting','waiting-quota','completed','cancelled','failed','unknown'])
const TERMINAL=new Set(['completed','failed','cancelled'])
const RETRY=new Set(['busy','timeout','unavailable','unconfirmed','full'])
const ACKS=new Set(['accepted',...RETRY,'denied','invalid','conflict','storage_error','duplicate'])
const EVENT_FIELDS=new Set(['schemaVersion','eventId','kind','scope','at','state','revision','confirmed','stage'])
const SCOPE_FIELDS=['profileId','projectId','chatId','taskId']
const hash=text=>crypto.createHash('sha256').update(text,'utf8').digest('hex')
const exactScope=x=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===SCOPE_FIELDS.length&&SCOPE_FIELDS.every(k=>Object.hasOwn(x,k))
const scopeKey=scope=>JSON.stringify(SCOPE_FIELDS.map(k=>scope[k]))
const eventIdentity=scope=>'m5-task:'+hash('chatik:m5:task:v1:'+scopeKey(scope))
// Bridge bridge/tasks.py control_id('task', event_id) uses the leading 32 bits.
const wireIdentity=eventId=>{const h=hash('task:'+eventId).slice(0,8);return h==='00000000'?'00000001':h}
function validDisplayText(text){
 return typeof text==='string'&&text.trim().length>0&&[...text].length<=48&&Buffer.byteLength(text,'utf8')<=96&&/^[\x20-\x7e\u0401\u0410-\u044f\u0451]+$/u.test(text)
}
function normalize(input){
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!EVENT_FIELDS.has(k))||!exactScope(input.scope)||input.schemaVersion!==VERSION||input.kind!=='task.status'||!TASK_STATES.has(input.state)||!Number.isSafeInteger(input.revision)||input.revision<0)return null
 if(Object.hasOwn(input,'confirmed')&&typeof input.confirmed!=='boolean'||Object.hasOwn(input,'stage')&&!STAGES.has(input.stage)||input.stage&&input.state!=='running')return null
 try{
  const e=eventEnvelope(input)
  // Provider prose, tool-exit code or predicted task end are not proof.
  // Caller must mark a completed *logical task*, not merely a finished turn.
  return {...e,state:e.state==='completed'&&input.confirmed!==true?'unknown':e.state,...(input.stage?{stage:input.stage}:{})}
 }catch{return null}
}
function taskRequest(scope,slot,state,stage){
 const event_id=eventIdentity(scope),wire=state==='running'?'R':state==='completed'?'D':state==='failed'?'E':null
 if(!wire)return null
 const label=wire==='R'?(STAGES.get(stage)||'RUNNING'):wire==='D'?'DONE':'ERROR'
 const text='P'+slot+' #'+event_id.slice(-8).toUpperCase()+' '+label
 if(!validDisplayText(text))throw Error('Invalid bounded device text')
 return Object.freeze({kind:'task',event_id,text,state:wire})
}
// No timers, workers, files, bridge discovery or credentials. 'next' merely
// offers one command to the caller. The caller may use a FAKE transport in QA.
function createM5TaskProjection({authorizeScope=()=>false,profileSlot=()=>null,now=Date.now,freshnessMs=90000,refreshMs=45000,maxRecords=256}={}){
 if(typeof authorizeScope!=='function'||typeof profileSlot!=='function'||typeof now!=='function'||!Number.isSafeInteger(freshnessMs)||freshnessMs<1000||freshnessMs>=DEVICE_TTL||!Number.isSafeInteger(refreshMs)||refreshMs<1000||refreshMs>=DEVICE_TTL||!Number.isSafeInteger(maxRecords)||maxRecords<MAX_SLOTS||maxRecords>1024)throw Error('Invalid M5 projection configuration')
 const rows=new Map(),wireIds=new Map(),reservations=new Map()
 let seq=0,inflight=null,lastOfferedAt=-Infinity
 const time=()=>{const t=now();if(!Number.isSafeInteger(t)||t<0)throw Error('Invalid local clock');return t}
 const fresh=(at,t)=>at<=t&&t-at<=freshnessMs
 function slotFor(scope){
  // Recheck the permission at ingestion AND dispatch, including retries.
  try{
   const copy=Object.freeze({...scope})
   if(authorizeScope(copy)!==true)return null
   const slot=profileSlot(copy)
   return Number.isInteger(slot)&&slot>=1&&slot<=5?slot:null
  }catch{return null}
 }
 function ingest(input){
  const e=normalize(input),t=time()
  if(!e||!fresh(e.at,t))return false
  const slot=slotFor(e.scope)
  if(slot===null)return false
  const key=scopeKey(e.scope),old=rows.get(key)
  if(old&&(e.revision<=old.revision||e.at<old.at||slot!==old.slot||TERMINAL.has(old.state)&&old.state!==e.state))return false
  if(!old&&rows.size>=maxRecords)return false // bounded session ledger; never evict a terminal fence
  const wireId=wireIdentity(eventIdentity(e.scope))
  if(wireIds.has(wireId)&&wireIds.get(wireId)!==key)return false // no wrong-card overwrite within this ledger
  wireIds.set(wireId,key)
  const request=taskRequest(e.scope,slot,e.state,e.stage)
  rows.set(key,{
   ...old,key,wireId,scope:Object.freeze({...e.scope}),slot,state:e.state,at:e.at,revision:e.revision,request,
   ackRevision:old?.ackRevision??-1,ackAt:old?.ackAt??null,ackRequest:old?.ackRequest??null,
   retryAt:old?.retryAt??0,failures:old?.failures??0,blocked:old?.blocked??false
  })
  return true
 }
 function prune(t){for(const [id,until] of reservations)if(t>=until)reservations.delete(id)}
 function settle(result,t){
  const a=inflight
  if(!a)return false
  inflight=null
  const row=rows.get(a.key)
  // The card may already be on the device when transport times out.
  // Reserve conservatively on uncertain results; do not confuse queued inbox
  // responses with a TASK acknowledgement.
  if(result==='accepted'||['timeout','unavailable','unconfirmed'].includes(result))reservations.set(a.wireId,t+DEVICE_TTL+SLOT_GRACE)
  else if(a.previousReservation===null)reservations.delete(a.wireId)
  else reservations.set(a.wireId,a.previousReservation)
  if(!row)return true
  if(result==='accepted'){
   row.ackRevision=Math.max(row.ackRevision,a.public.revision)
   row.ackAt=t;row.ackRequest=a.public.request;row.retryAt=0;row.failures=0
  }else if(RETRY.has(result)){
   row.failures=Math.min(8,row.failures+1)
   row.retryAt=t+Math.min(30000,(result==='full'?10000:2000)*2**(row.failures-1))
  }else row.blocked=true // conflict, denial, invalid input: no blind retry, explicit rebind required
  return true
 }
 function next(){
  const t=time()
  if(inflight&&t-inflight.offeredAt>=ACK_TIMEOUT)settle('timeout',t)
  if(inflight||t-lastOfferedAt<SEND_GAP)return null
  prune(t)
  const eligible=[...rows.values()].filter(r=>{
   if(r.blocked||!r.request||!fresh(r.at,t)||r.retryAt>t||slotFor(r.scope)!==r.slot||r.revision<=r.ackRevision)return false
   if(!reservations.has(r.wireId)&&reservations.size>=MAX_SLOTS)return false
   // Genuine higher-revision snapshot needed; no generated keepalive from a
   // cached row. Unchanged terminal statuses do not keep occupying slots.
   if(r.ackRequest?.state===r.request.state&&r.ackRequest.text===r.request.text){
    if(r.request.state!=='R'||r.ackAt!==null&&t-r.ackAt<refreshMs)return false
   }
   return true
  })
  // Existing slots and terminal changes first. Remaining ties are stable.
  eligible.sort((a,b)=>Number(reservations.has(b.wireId))-Number(reservations.has(a.wireId))||Number(b.request.state!=='R')-Number(a.request.state!=='R')||a.at-b.at||(a.key<b.key?-1:a.key>b.key?1:0))
  const row=eligible[0]
  if(!row)return null
  const request=row.request,previousReservation=reservations.get(row.wireId)??null
  reservations.set(row.wireId,t+ACK_TIMEOUT+DEVICE_TTL+SLOT_GRACE)
  const offered=Object.freeze({attemptId:++seq,revision:row.revision,request})
  inflight={public:offered,key:row.key,wireId:row.wireId,offeredAt:t,previousReservation}
  lastOfferedAt=t
  return offered
 }
 function ack(attempt,result){
  const t=time()
  if(!inflight||inflight.public!==attempt||!ACKS.has(result)||t<inflight.offeredAt||t-inflight.offeredAt>=ACK_TIMEOUT)return false
  return settle(result,t)
 }
 // Opt-out/rebind clears *all* old projection rows and pending attempts.
 // Scope authority must still be disabled by the owner; clearing alone is not consent.
 function clear(){rows.clear();wireIds.clear();reservations.clear();inflight=null;lastOfferedAt=-Infinity}
 function status(){
  const t=time();prune(t)
  return Object.freeze({records:rows.size,reserved:reservations.size,pending:[...rows.values()].filter(r=>r.request&&r.revision>r.ackRevision&&fresh(r.at,t)&&!r.blocked&&slotFor(r.scope)===r.slot).length,blocked:[...rows.values()].filter(r=>r.blocked).length,inflight:!!inflight})
 }
 return Object.freeze({ingest,next,ack,clear,status})
}
module.exports={createM5TaskProjection,validDisplayText,MAX_SLOTS,DEVICE_TTL,ACK_TIMEOUT}
