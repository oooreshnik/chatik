'use strict'
// One encrypted owner journal. Explicitly shared projection has only opaque IDs,
// fixed typed metadata and timestamps. Shared read markers are idempotent.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const LIMIT=600,MAX=1024*1024,FRESH=90000,MAX_GAP=6*60000,DAY=86400000
const TYPES={'task-completed':'info','task-error':'high','task-cancelled':'info','task-unknown':'warning','quota-reached':'warning','quota-restored':'info','alarm-ringing':'high','alarm-missed':'warning','proxy-outage':'high','proxy-restored':'info','proxy-expired':'high','proxy-replaced':'info'}
const SOURCE={task:'agent',quota:'provider',alarm:'alarm',proxy:'proxy'}
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v)
const hex=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v)
const profileOK=v=>v==='primary'||typeof v==='string'&&/^[a-f0-9-]{36}$/.test(v)
const timestamp=v=>Number.isSafeInteger(v)&&v>=0
const sha=v=>crypto.createHash('sha256').update(v).digest('hex')
const eq=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b
const region=v=>typeof v==='string'&&/^[A-Z]{2}$/.test(v)?v:null
const provider=v=>['codex','claude','light','gemini'].includes(v)?v:null
function dir(p,create=false){if(create)fs.mkdirSync(p,{recursive:true});const s=fs.lstatSync(p);if(!s.isDirectory()||s.isSymbolicLink()||!eq(fs.realpathSync.native(p),path.resolve(p)))throw Error('Unsafe notification directory');return p}
function regular(f,max=MAX){const s=fs.lstatSync(f);if(!s.isFile()||s.isSymbolicLink()||s.nlink!==1||s.size>max||!eq(fs.realpathSync.native(f),path.resolve(f)))throw Error('Unsafe notification file');return s}
function atomic(file,bytes){dir(path.dirname(file));if(fs.existsSync(file))regular(file);const tmp=file+'.'+crypto.randomUUID()+'.tmp';fs.writeFileSync(tmp,bytes,{flag:'wx',mode:0o600});try{fs.renameSync(tmp,file)}finally{fs.rmSync(tmp,{force:true})}}
function minimal(row){return {eventId:row.eventId,type:row.type,at:row.at,severity:TYPES[row.type],source:SOURCE[row.type.split('-')[0]],...(row.provider?{provider:row.provider}:{}),...(row.region?{region:row.region}:{})}}
function validatePublic(r){return !!r&&hex(r.eventId)&&Object.hasOwn(TYPES,r.type)&&timestamp(r.at)&&r.severity===TYPES[r.type]&&r.source===SOURCE[r.type.split('-')[0]]&&(!r.provider||provider(r.provider))&&(!r.region||region(r.region))&&Object.keys(r).every(k=>['eventId','type','at','severity','source','provider','region'].includes(k))}
function validLocal(r){return validatePublic(minimal(r))&&(!r.projectId||id(r.projectId))&&(!r.chatId||id(r.chatId))&&(!r.taskId||id(r.taskId))&&Object.keys(r).every(k=>['eventId','type','at','severity','source','provider','region','projectId','chatId','taskId'].includes(k))}
const freshProxy=()=>({route:null,lastAt:null,since:null,outageId:null})
function validProxy(p){return !!p&&(p.route===null||hex(p.route))&&(p.lastAt===null||timestamp(p.lastAt))&&(p.since===null||timestamp(p.since))&&(p.outageId===null||hex(p.outageId))}
function openNotifications({home,base,profile,scope,safe,authorized,mayShare,profiles=()=>[],emit=()=>{},now=Date.now}){
 if(!profileOK(profile)||typeof scope!=='string'||scope.length>512)throw Error('Invalid notification scope')
 const scopeTag=sha('chatik-notification-v1:'+profile+':'+scope),file=path.join(dir(path.resolve(home)),'notifications-'+scopeTag+'.bin')
 const basePath=dir(path.resolve(base),true),shared=path.join(basePath,'notifications-aggregate-v1'),readRoot=path.join(basePath,'notifications-read-v1')
 let state={version:1,profile,scopeTag,events:[],sharing:false,proxyMinutes:20,proxy:freshProxy(),quotas:{}},healthy=true,connected=true
 try{regular(file);const raw=JSON.parse(safe.decryptString(fs.readFileSync(file)));if(raw?.version!==1||raw.profile!==profile||raw.scopeTag!==scopeTag||!Array.isArray(raw.events)||raw.events.length>LIMIT||raw.events.some(x=>!validLocal(x))||new Set(raw.events.map(x=>x.eventId)).size!==raw.events.length||![10,20,30].includes(raw.proxyMinutes)||!validProxy(raw.proxy)||!raw.quotas||typeof raw.quotas!=='object'||Array.isArray(raw.quotas))throw Error('Invalid notification journal');state={...state,...raw,sharing:raw.sharing===true}}catch(err){if(err.code!=='ENOENT')healthy=false}
 const usable=()=>connected&&healthy&&authorized()
 const shareOK=()=>usable()&&mayShare()
 const marker=(p,tag,event,create=false)=>{if(!profileOK(p)||!hex(tag)||!hex(event))throw Error('Invalid marker');dir(readRoot,create);const owner=dir(path.join(readRoot,p),create),scoped=dir(path.join(owner,tag),create);return path.join(scoped,event+'.read')}
 function isRead(p,tag,event){try{const f=marker(p,tag,event);regular(f,4);return fs.readFileSync(f,'utf8')==='1'}catch{return false}}
 function mark(p,tag,event){const f=marker(p,tag,event,true);try{fs.writeFileSync(f,'1',{flag:'wx',mode:0o600})}catch(err){if(err.code!=='EEXIST')throw err;regular(f,4);if(fs.readFileSync(f,'utf8')!=='1')throw Error('Invalid marker')}return true}
 const shareFile=p=>{if(!profileOK(p))throw Error('Invalid profile');return path.join(shared,p+'.json')}
 function optOut(){try{dir(shared);const f=shareFile(profile);regular(f);fs.unlinkSync(f)}catch{}}
 function commit(next){if(!usable())throw Error('Notification storage unavailable');if(!safe.isEncryptionAvailable())throw Error('Encryption unavailable');const bytes=safe.encryptString(JSON.stringify(next));if(bytes.length>MAX)throw Error('Notification journal too large');atomic(file,bytes);state=next}
 function publish(){if(!shareOK()||!state.sharing){optOut();return}try{dir(shared,true);atomic(shareFile(profile),Buffer.from(JSON.stringify({version:1,profile,scopeTag,updatedAt:now(),events:state.events.map(minimal)})))}catch{optOut()}}
 function changed(){publish();try{emit({kind:'notifications:changed'})}catch{}}
 function append(type,key,at=now(),meta={},nextState=state){
  if(!usable()||!Object.hasOwn(TYPES,type)||typeof key!=='string'||!key||key.length>512||!timestamp(at)||at>now()+5000)return false
  const eventId=sha(scopeTag+':'+key)
  if(state.events.some(x=>x.eventId===eventId)){if(nextState!==state)commit(nextState);return false}
  const row={...minimal({eventId,type,at,provider:provider(meta.provider),region:region(meta.region)}),...(id(meta.projectId)?{projectId:meta.projectId}:{}),...(id(meta.chatId)?{chatId:meta.chatId}:{}),...(id(meta.taskId)?{taskId:meta.taskId}:{})}
  const events=[...state.events,row].sort((a,b)=>a.at-b.at).slice(-LIMIT);commit({...nextState,events});changed();return eventId
 }
 function task({turnId,chatId,projectId,provider:src,status,confirmed,at=now()}={}){
  if(!id(turnId)||!id(chatId)||!id(projectId)||!provider(src)||!['completed','error','cancelled','unknown'].includes(status))return false
  const type=status==='completed'&&confirmed!==true?'task-unknown':'task-'+status
  return append(type,'task:'+turnId,at,{provider:src,taskId:turnId,chatId,projectId})
 }
 function alarm(a){if(!a||!['ringing','missed'].includes(a.status)||!timestamp(a.dueAt)||a.status==='ringing'&&!timestamp(a.firedAt))return false;return append('alarm-'+a.status,'alarm:'+a.dueAt,a.status==='ringing'?a.firedAt:now())}
 function quota({provider:src,key,blocked,at=now()}={}){
  if(!usable()||!provider(src)||!id(key)||typeof blocked!=='boolean'||!timestamp(at)||at>now()+5000)return false
  const qkey=src+':'+key,old=state.quotas[qkey];if(old&&(!timestamp(old.at)||at<=old.at))return false
  // Only an observed blocked state may generate a subsequent restored event.
  if(old?.blocked===blocked)return false
  const next={...state.quotas,[qkey]:{blocked,at,episode:blocked?at:old?.episode??at}}
  if(Object.keys(next).length>32)delete next[Object.keys(next)[0]]
  const nextState={...state,quotas:next}
  if(blocked)return append('quota-reached','quota:'+qkey+':'+at,at,{provider:src},nextState)
  if(old?.blocked===true)return append('quota-restored','quota-restored:'+qkey+':'+old.episode,at,{provider:src},nextState)
  commit(nextState);return false
 }
 function quotaFailure(meta,scope={}){if(!meta||!require('./provider-quota').validMeta(meta)||meta.terminal!==true||!provider(meta.provider))return false;return append('quota-reached','quota-terminal:'+meta.id,meta.observedAt,{provider:meta.provider,...scope})}
 function proxyObservation({routeId,state:observed,observedAt=now()}={}){
  if(!usable()||!id(routeId)||!['available','unavailable','unknown'].includes(observed)||!timestamp(observedAt)||observedAt>now()+5000||now()-observedAt>MAX_GAP)return false
  const route=sha('route:'+routeId),old=state.proxy
  if(old.route===route&&old.lastAt!==null&&observedAt<=old.lastAt)return false
  const same=old.route===route,p=same?{...old,lastAt:observedAt}:{route,lastAt:observedAt,since:null,outageId:null},gap=same&&old.lastAt!==null&&observedAt-old.lastAt>MAX_GAP
  if(observed==='unknown')p.since=null
  if(observed==='available'){p.since=null;p.outageId=null}
  if(observed==='unavailable'&&(p.since===null||gap))p.since=observedAt
  const outage=observed==='unavailable'&&!p.outageId&&observedAt-p.since>=state.proxyMinutes*60000
  if(outage)p.outageId=sha(route+':'+p.since)
  const nextState={...state,proxy:p}
  if(outage)return append('proxy-outage','proxy-outage:'+p.outageId,observedAt,{},nextState)
  if(observed==='available'&&same&&old.outageId)return append('proxy-restored','proxy-restored:'+old.outageId,observedAt,{},nextState)
  commit(nextState);return false
 }
 function proxyEvent(e){if(!e||!id(e.eventId)||!timestamp(e.at)||e.profileId!==profile||!region(e.region))return false
  if(e.kind==='proxy:replacement'&&e.verified===true&&e.installed===true)return append('proxy-replaced','proxy-replacement:'+e.eventId,e.at,{region:e.region})
  if(e.kind==='proxy:expiry'&&e.confirmed===true)return append('proxy-expired','proxy-expiry:'+e.eventId,e.at,{region:e.region})
  return false}
 function readShared(p){
  if(!shareOK()||p.id===profile||p.status!=='active'||!profileOK(p.id))return null
  try{dir(shared);const f=shareFile(p.id);regular(f);const x=JSON.parse(fs.readFileSync(f,'utf8'))
   if(x.version!==1||x.profile!==p.id||!hex(x.scopeTag)||!timestamp(x.updatedAt)||x.updatedAt>now()||now()-x.updatedAt>FRESH||!Array.isArray(x.events)||x.events.length>LIMIT||x.events.some(e=>!validatePublic(e)))return null
   return x
  }catch{return null}
 }
 const roster=()=>{const r=profiles();return Array.isArray(r)?r:[]}
 function list(scopeName='local'){
  if(!usable()||!['local','all'].includes(scopeName))return {healthy:false,sharing:false,sharingAvailable:false,proxyMinutes:state.proxyMinutes,localUnread:0,allUnread:0,events:[]}
  const own=state.events.map(e=>({...e,profileId:profile,read:isRead(profile,scopeTag,e.eventId),local:true})),foreign=[]
  if(shareOK())for(const p of roster()){const x=readShared(p);if(!x)continue;const rows=x.events.map(e=>({...e,profileId:p.id,read:isRead(p.id,x.scopeTag,e.eventId),local:false}));const again=readShared(p);if(again?.scopeTag===x.scopeTag&&again.updatedAt===x.updatedAt)foreign.push(...rows)}
  const all=[...own,...foreign].sort((a,b)=>b.at-a.at||a.eventId.localeCompare(b.eventId))
  return {healthy:true,sharing:state.sharing,sharingAvailable:shareOK(),proxyMinutes:state.proxyMinutes,localUnread:own.filter(e=>!e.read).length,allUnread:all.filter(e=>!e.read).length,events:(scopeName==='all'?all:own.sort((a,b)=>b.at-a.at))}
 }
 function read({scope:scopeName='local',eventId,all=false}={}){
  if(!usable()||!['local','all'].includes(scopeName)||typeof all!=='boolean'||(!all&&!hex(eventId))||(all&&eventId!==undefined))throw Error('Invalid notification selection')
  const rows=list(scopeName).events.filter(x=>all||x.eventId===eventId);let marked=0
  for(const x of rows){if(x.read)continue;if(x.local){if(state.events.some(e=>e.eventId===x.eventId)&&mark(profile,scopeTag,x.eventId))marked++}
   else if(shareOK()){const p=roster().find(p=>p.id===x.profileId),src=p&&readShared(p);if(src?.events.some(e=>e.eventId===x.eventId)&&mark(p.id,src.scopeTag,x.eventId))marked++}}
  if(marked)try{emit({kind:'notifications:changed'})}catch{}return {...list(scopeName),marked}
 }
 function setSharing(enabled){if(typeof enabled!=='boolean'||!shareOK())throw Error('Sharing unavailable');commit({...state,sharing:enabled});changed();return list('all')}
 function settings(proxyMinutes){if(![10,20,30].includes(proxyMinutes))throw Error('Invalid proxy alert threshold');commit({...state,proxyMinutes});changed();return list('local')}
 function handle(op,a={}){if(!a||typeof a!=='object'||Array.isArray(a))throw Error('Invalid notification request');const keys=Object.keys(a)
  if(op==='notifications:list'&&keys.every(k=>k==='scope')&&['local','all'].includes(a.scope))return list(a.scope)
  if(op==='notifications:read'&&keys.every(k=>['scope','eventId','all'].includes(k)))return read(a)
  if(op==='notifications:sharing'&&keys.length===1&&keys[0]==='enabled')return setSharing(a.enabled)
  if(op==='notifications:settings'&&keys.length===1&&keys[0]==='proxyMinutes')return settings(a.proxyMinutes)
  throw Error('Invalid notification request')
 }
 return {handle,task,alarm,quota,quotaFailure,proxyObservation,proxyEvent,publish,disconnect(){connected=false;optOut()},healthy:()=>healthy,file}
}
module.exports={openNotifications,TYPES}
