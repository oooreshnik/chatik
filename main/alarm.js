'use strict'
// A local one-shot wall-clock alarm. No network, agent or OS scheduling.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const MAX_LATE=60000,MAX_AHEAD=366*86400000
const idle=()=>({status:'idle',dueAt:null,localDateTime:null,firedAt:null})
const statuses=new Set(['idle','armed','ringing','missed','dismissed','cancelled'])
const datePattern=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/
const fail=()=>{throw Error('Alarm data unavailable')}
function localTime(v,now=Date.now()){
 if(typeof v!=='string'||!datePattern.test(v))throw Error('Select local date and time')
 const [y,m,d,h,mi]=v.match(/\d+/g).map(Number),dt=new Date(y,m-1,d,h,mi,0,0),t=dt.getTime()
 const matches=x=>x.getFullYear()===y&&x.getMonth()+1===m&&x.getDate()===d&&x.getHours()===h&&x.getMinutes()===mi
 if(!matches(dt))throw Error('Local time does not exist')
 for(let i=-180;i<=180;i++)if(i&&matches(new Date(t+i*60000)))throw Error('Ambiguous local time; choose a different time')
 if(t<=now||t>now+MAX_AHEAD)throw Error('Choose a future time within one year')
 return t
}
function valid(v){
 if(!v||typeof v!=='object'||!statuses.has(v.status))return false
 if(v.status==='idle')return v.dueAt===null&&v.localDateTime===null&&v.firedAt===null
 return Number.isSafeInteger(v.dueAt)&&v.dueAt>0&&typeof v.localDateTime==='string'&&datePattern.test(v.localDateTime)&&(v.firedAt===null||Number.isSafeInteger(v.firedAt)&&v.firedAt>=v.dueAt)
}
function createAlarm({read,write,emit=()=>{},notify=()=>{},now=Date.now}){
 let value,started=false
 function commit(next,alert=false){
  if(!valid(next))fail()
  write(next);value={...next}
  try{emit({kind:'alarm:change',alarm:{...value}})}catch{}
  if(alert)try{notify({...value})}catch{}
  return {...value}
 }
 function start(){
  if(!started){const saved=read();if(saved!==null&&!valid(saved))fail();value=saved||idle()
   if(value.status==='ringing'||value.status==='armed'&&now()>=value.dueAt)commit({...value,status:'missed'},true)
   started=true
  }
  return {...value}
 }
 function tick(){
  const s=start(),t=now()
  if(s.status==='armed'&&t>=s.dueAt){const missed=t-s.dueAt>MAX_LATE;return commit({...s,status:missed?'missed':'ringing',firedAt:missed?null:t},true)}
  return s
 }
 function handle(op,a={}){
  if(!a||typeof a!=='object'||Array.isArray(a))throw Error('Invalid alarm parameters')
  const s=start(),k=Object.keys(a)
  if(op==='alarm:set'){
   if(k.length!==1||k[0]!=='localDateTime')throw Error('Invalid alarm parameters')
   return commit({status:'armed',dueAt:localTime(a.localDateTime,now()),localDateTime:a.localDateTime,firedAt:null})
  }
  if(k.length)throw Error('Invalid alarm parameters')
  if(op==='alarm:state')return tick()
  if(op==='alarm:cancel')return s.status==='armed'?commit({...s,status:'cancelled'}):s.status==='ringing'||s.status==='missed'?commit({...s,status:'dismissed'}):s
  if(op==='alarm:dismiss')return s.status==='ringing'||s.status==='missed'?commit({...s,status:'dismissed'}):s
  throw Error('Unknown alarm operation')
 }
 return {handle,tick,start}
}
function encryptedStorage(file,safe){
 return {
  read(){if(!fs.existsSync(file))return null;if(!safe.isEncryptionAvailable())fail();const stat=fs.lstatSync(file);if(!stat.isFile()||stat.isSymbolicLink()||stat.nlink!==1||stat.size>4096)fail();return JSON.parse(safe.decryptString(fs.readFileSync(file)))},
  write(value){if(!safe.isEncryptionAvailable())fail();const tmp=file+'.'+crypto.randomUUID()+'.tmp';fs.mkdirSync(path.dirname(file),{recursive:true});try{fs.writeFileSync(tmp,safe.encryptString(JSON.stringify(value)),{flag:'wx',mode:0o600});fs.renameSync(tmp,file)}finally{fs.rmSync(tmp,{force:true})}}
 }
}
// Account-scoped alarm files. A legacy unbound alarm-v1.bin cannot prove an owner;
// retain it untouched, never read/migrate it implicitly into an authenticated account.
function createScopedAlarm({base,safe,scope,emit=()=>{},notify=()=>{},now=Date.now}){
 if(typeof base!=='string'||!base||typeof scope!=='function')fail()
 let active=null
 const key=()=>{
  const v=scope()
  if(!v||typeof v.profile!=='string'||!v.profile||typeof v.account!=='string'||!v.account||!['light','pro'].includes(v.kind))return null
  return crypto.createHash('sha256').update('chatik-alarm-v2\\0'+JSON.stringify([v.profile,v.kind,v.account])).digest('hex')
 }
 function controller(){
  const tag=key()
  if(tag===null){active=null;return null}
  if(active?.tag===tag)return active
  const allowed=()=>key()===tag
  const wrap=value=>({...value,scopeTag:tag})
  const ctl=createAlarm({...encryptedStorage(path.join(base,'alarm-v2-'+tag+'.bin'),safe),now,
    emit:event=>{if(allowed())emit({...event,alarm:wrap(event.alarm)})},
    notify:value=>{if(allowed())notify(wrap(value))}})
  active={tag,ctl,wrap};return active
 }
 function run(op,args){
  const c=controller();if(!c)throw Error('Alarm unavailable')
  const value=c.ctl.handle(op,args)
  if(key()!==c.tag)throw Error('Alarm unavailable')
  return c.wrap(value)
 }
 return {handle:run,start(){return run('alarm:state',{})},tick(){const c=controller();if(!c)return null;return run('alarm:state',{})},clear(){active=null}}
}
module.exports={createAlarm,createScopedAlarm,encryptedStorage,localTime,MAX_LATE}
