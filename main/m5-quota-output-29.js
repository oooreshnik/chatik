'use strict'
// Main-only Chatik quota publication controller. It consumes the existing
// authenticated owner pipe and actual local/peer read-only quota proofs. No
// spawn, provider calls, file/peer discovery, account switching or renderer.
// Device output is exactly its existing CQ roster record; IDs remain private.
const crypto=require('node:crypto')
const {createQuotaRoster29}=require('./quota-roster-29')
const FIELDS=['profileId','projectId','chatId','deviceSession','consumerSession','routeEpoch']
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const profile=v=>v==='primary'||typeof v==='string'&&UUID.test(v)
const hex=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v)
const id=v=>typeof v==='string'&&/^[A-Za-z0-9._:-]{1,256}$/.test(v)
const exact=(v,ks)=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k))
const scopeOK=v=>exact(v,FIELDS)&&profile(v.profileId)&&FIELDS.every(k=>id(v[k]))
const eq=(a,b)=>scopeOK(a)&&scopeOK(b)&&FIELDS.every(k=>a[k]===b[k])
const hash=v=>crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex')
const min=1704067200,max=2147483647,ACK_TIMEOUT=35000,ALERT_TTL=90000
const sec=t=>Number.isSafeInteger(t)&&t>=min*1000&&t<(max+1)*1000?Math.floor(t/1000):null
const rowFields=['slot','observed_at','status','five_remaining','five_reset','week_remaining','week_reset']
function validRow(r,t){
 if(!exact(r,rowFields)||!['F','S','U'].includes(r.status)||!Number.isSafeInteger(r.observed_at)||!Number.isInteger(r.slot)||r.slot<0||r.slot>=5)return false
 if(['five_remaining','week_remaining'].some(k=>r[k]!==null&&(!Number.isInteger(r[k])||r[k]<0||r[k]>100)))return false
 if(['five_reset','week_reset'].some(k=>r[k]!==null&&(!Number.isInteger(r[k])||r[k]<min||r[k]>max)))return false
 if(r.status==='U')return r.observed_at===0&&[r.five_remaining,r.five_reset,r.week_remaining,r.week_reset].every(x=>x===null)
 return r.observed_at>=min&&r.observed_at<=t&&(r.status!=='F'||t-r.observed_at<=90)&&(r.five_remaining!==null||r.week_remaining!==null)
}
function createM5QuotaOutput29({binding,sources,now=Date.now,onCommitted=()=>{},onRestoreCandidate=()=>{},onStalled=()=>{}}={}){
 if(![binding,sources,now,onCommitted,onRestoreCandidate,onStalled].every(f=>typeof f==='function'))throw Error('Invalid quota device output')
 const local=createQuotaRoster29({now}),alerts=new Map()
 let bound=null,seq=0,rosterRevision=0,lastMapping=null,lastCommitted=null,pending=null,closed=false,lastClock=null,lastStatus='unknown'
 function forget(clearLocal=true){pending=null;lastCommitted=null;lastMapping=null;lastStatus='unknown';alerts.clear();if(clearLocal)local.clear()}
 function current(){
  let b
  try{b=binding()}catch{}
  if(closed||!b||b.authorized!==true||!scopeOK(b.scope)||typeof b.pipe?.send!=='function'||typeof b.pipe?.snapshot!=='function'){if(bound)forget();bound=null;return null}
  const scope=Object.freeze({...b.scope}),next={scope,pipe:b.pipe,localQuotaEnabled:b.localQuotaEnabled===true,notifyQuotaRestored:b.notifyQuotaRestored===true}
  if(!bound||bound.pipe!==next.pipe||!eq(bound.scope,next.scope)){forget();bound=next}
  else{
   if(bound.localQuotaEnabled!==next.localQuotaEnabled||bound.notifyQuotaRestored!==next.notifyQuotaRestored){alerts.clear();local.clear();if(bound.localQuotaEnabled!==next.localQuotaEnabled){lastCommitted=null;lastStatus='superseded'}}
   bound=next
  }
  return bound
 }
 function still(expected){const c=current();return !!c&&c.pipe===expected.pipe&&eq(c.scope,expected.scope)&&c.localQuotaEnabled===expected.localQuotaEnabled&&c.notifyQuotaRestored===expected.notifyQuotaRestored}
 function frame(b){
  const at=now(),confirmed_at=sec(at);if(confirmed_at===null)return null
  if(lastClock!==null&&at<lastClock){forget();lastClock=at;return null}
  lastClock=at
  const rows=[],mapping=[]
  let notifications=[],localState='unknown'
  if(b.localQuotaEnabled){
   let s
   try{s=sources(b.scope)}catch{}
   if(s?.profileId===b.scope.profileId&&typeof s.epoch==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(s.epoch)){
    const o=s.observation
    const l=local.publish([{profileId:s.profileId,epoch:s.epoch,authorized:true,shareQuota:true,notifyQuotaRestored:b.notifyQuotaRestored,online:true,observationState:s.observationState,observation:o}])
    if(l?.rows.length===1&&validRow(l.rows[0],confirmed_at)){
     rows.push({...l.rows[0],slot:0});mapping.push([s.profileId,'local',l.roster_revision]);notifications=l.notifications;localState=l.profiles[0]?.state||'unknown'
    }
    const peers=Array.isArray(s.peers)&&s.peers.length<=4?s.peers:[]
    const counts=new Map()
    for(const p of peers)if(profile(p?.profileId))counts.set(p.profileId,(counts.get(p.profileId)||0)+1)
    // Unique canonical peer order; P labels are local to the current mapping.
    for(const p of peers.filter(p=>profile(p?.profileId)&&p.profileId!==s.profileId&&counts.get(p.profileId)===1&&hex(p.scopeTag)&&validRow(p.row,confirmed_at)&&p.row.status!=='S').sort((a,b)=>a.profileId.localeCompare(b.profileId))){
     if(rows.length>=5)break
     rows.push({...p.row,slot:rows.length});mapping.push([p.profileId,'peer',p.scopeTag])
    }
   }else local.clear()
  }else local.clear()
  if(!still(b))return null
  const mapHash=hash(mapping)
  if(lastMapping!==mapHash){rosterRevision++;lastMapping=mapHash;alerts.clear()}
  for(const n of notifications)if(b.notifyQuotaRestored&&alerts.size<32&&!alerts.has(n.event_id)&&typeof n.event_id==='string'&&/^m5-quota:[a-f0-9]{64}$/.test(n.event_id)&&rows[0]?.status==='F'){
   alerts.set(n.event_id,{event_id:n.event_id,slot:0,at:n.at,roster_revision:rosterRevision,expires:at+ALERT_TTL,mapHash})
  }
  for(const [key,e] of alerts)if(e.expires<=at||e.mapHash!==mapHash||!b.notifyQuotaRestored||localState!=='available')alerts.delete(key)
  return {confirmed_at,rows,mapHash,rosterRevision,localState,fingerprint:hash([mapHash,rows,localState])}
 }
 function tick(){
  const b=current();if(!b)return false
  let snapshot
  try{snapshot=b.pipe.snapshot()}catch{return false}
  if(snapshot?.state!=='listening'||snapshot.control!==true){forget(false);return false}
  const at=now()
  if(pending){
   if(at-pending.sentAt>=ACK_TIMEOUT&&!pending.expired){pending.expired=true;lastStatus='unconfirmed';try{onStalled()}catch{}}
   return false // the existing pipe owns its outstanding transaction
  }
  if(snapshot.recording===true){lastStatus='deferred';return false}
  const f=frame(b);if(!f||!still(b))return false
  if(lastCommitted===f.fingerprint){lastStatus='committed';return false}
  if(seq>=Number.MAX_SAFE_INTEGER)return false
  const revision=++seq,record={kind:'quota',roster_revision:revision,confirmed_at:f.confirmed_at,rows:f.rows}
  const attempt={...f,revision,sentAt:at,scope:b.scope,pipe:b.pipe,expired:false}
  pending=attempt
  try{if(b.pipe.send(record)!==true){if(pending===attempt)pending=null;return false}}catch{if(pending===attempt)pending=null;return false}
  if(pending===attempt)lastStatus='awaiting-ack'
  return true
 }
 function handleStatus(event,scope){
  const b=current();if(!b||!eq(scope,b.scope)||!event)return false
  if(event.kind==='channel'&&event.role==='control'){
   if(event.state==='disconnected'){forget(false);return true}
   if(event.state==='connected'){lastCommitted=null;return true}
   return false
  }
  if(event.kind!=='quota-result'||!exact(event,['kind','roster_revision','result'])||!['committed','failed','unconfirmed'].includes(event.result)||!pending||event.roster_revision!==pending.revision||pending.pipe!==b.pipe||!eq(pending.scope,b.scope))return false
  const sent=pending;pending=null
  if(event.result!=='committed'||sent.expired||now()-sent.sentAt>=ACK_TIMEOUT){lastStatus='unconfirmed';lastCommitted=null;return true}
  // Receipt means CQCOMMIT physically acknowledged. Re-read all current
  // authorizations + data; a superseded mapping is not a current display.
  const f=frame(b)
  if(!f||!still(b)||f.fingerprint!==sent.fingerprint||f.rosterRevision!==sent.rosterRevision){lastStatus='superseded';lastCommitted=null;return true}
  lastCommitted=f.fingerprint;lastStatus='committed'
  try{onCommitted({transportRevision:sent.revision,rosterRevision:f.rosterRevision,count:f.rows.length,at:now()})}catch{}
  if(!still(b)||lastMapping!==f.mapHash||lastCommitted!==f.fingerprint){alerts.clear();return true}
  for(const [id,n] of alerts){
   if(n.mapHash!==f.mapHash||n.roster_revision!==f.rosterRevision||!b.notifyQuotaRestored||f.localState!=='available'||f.rows[n.slot]?.status!=='F')continue
   alerts.delete(id)
   // Candidate only; not a claim that the separate Inbox notification was
   // delivered. Existing protected journal/actual ACK must own that result.
   try{onRestoreCandidate({event_id:n.event_id,slot:n.slot,roster_revision:n.roster_revision,type:'quota-restored',at:n.at})}catch{}
  }
  return true
 }
 function status(){current();return Object.freeze({state:lastStatus,pending:!!pending,committed:lastStatus==='committed'})}
 function close(){closed=true;forget();bound=null}
 return Object.freeze({tick,handleStatus,status,close})
}
module.exports={createM5QuotaOutput29,ACK_TIMEOUT}
