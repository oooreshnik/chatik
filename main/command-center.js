'use strict'
// Trusted main-only event journal; never ingest renderer-supplied events or raw provider text.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const ACTIVE=new Set(['thinking','reading','editing','checking','tool','approval','responding'])
const TERMINAL=new Set(['completed','cancelled','error'])
const PROVIDER=new Set(['codex','claude','light'])
const LIMIT=1200,MAX=1024*1024,FRESH=90000,WINDOWS=[3600000,86400000,604800000]
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v)
const validProfile=v=>v==='primary'||typeof v==='string'&&/^[a-f0-9-]{36}$/.test(v)&&id(v)
const t=v=>Number.isSafeInteger(v)&&v>=0
const eq=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b
const canonical=p=>fs.realpathSync.native(p)
const short=v=>typeof v==='string'?v.replace(/[\u0000-\u001f\u007f]/g,'').slice(0,100):''
const tokenSet=v=>v&&['input','output'].every(k=>Number.isSafeInteger(v[k])&&v[k]>=0)&&(!('cached' in v)||Number.isSafeInteger(v.cached)&&v.cached>=0)?{input:v.input,output:v.output,cached:Number.isSafeInteger(v.cached)?v.cached:null}:null
function dir(p,create=false){if(create)fs.mkdirSync(p,{recursive:true});const s=fs.lstatSync(p);if(!s.isDirectory()||s.isSymbolicLink()||!eq(canonical(p),path.resolve(p)))throw Error('Unsafe activity directory');return p}
function regular(f,max=MAX){const s=fs.lstatSync(f);if(!s.isFile()||s.isSymbolicLink()||s.nlink!==1||s.size>max||!eq(canonical(f),path.resolve(f)))throw Error('Unsafe activity file');return s}
function atomic(f,b){dir(path.dirname(f));if(fs.existsSync(f))regular(f);const tmp=f+'.'+crypto.randomUUID()+'.tmp';fs.writeFileSync(tmp,b,{flag:'wx',mode:0o600});try{fs.renameSync(tmp,f)}finally{fs.rmSync(tmp,{force:true})}}
function validRow(r){return !!r&&id(r.turnId)&&id(r.chatId)&&id(r.projectId)&&PROVIDER.has(r.provider)&&t(r.updatedAt)&&(r.startedAt===null||t(r.startedAt))&&(r.endedAt===null||t(r.endedAt))&&(ACTIVE.has(r.status)||TERMINAL.has(r.status))&&typeof r.epoch==='string'&&id(r.epoch)&&typeof r.label==='string'&&r.label.length<=100&&(r.tokens===null||!!tokenSet(r.tokens))&&(r.startedAt===null||r.startedAt<=r.updatedAt)&&(r.endedAt===null||r.endedAt===r.updatedAt)}
function openJournal({base,scope,profile,safe,now=Date.now,epoch=crypto.randomUUID()}){
 if(!validProfile(profile)||typeof scope!=='string')throw Error('Invalid profile scope')
 const file=path.join(dir(path.resolve(base)),'activity-'+crypto.createHash('sha256').update('chatik-activity-v1:'+scope).digest('hex')+'.bin')
 let data={version:1,profile,scopeHash:path.basename(file),since:now(),rows:[],sharing:false},healthy=true,connected=true
 try{
  regular(file);const saved=JSON.parse(safe.decryptString(fs.readFileSync(file)))
  if(saved?.version!==1||saved.profile!==profile||saved.scopeHash!==data.scopeHash||!Array.isArray(saved.rows)||saved.rows.length>LIMIT||saved.rows.some(r=>!validRow(r))||new Set(saved.rows.map(r=>r.turnId)).size!==saved.rows.length)throw Error('Invalid journal')
  data={...data,...saved,since:t(saved.since)?saved.since:null,sharing:saved.sharing===true}
  // A past unfinished row is not asserted active, interrupted, or cancelled without evidence.
  if(data.rows.some(r=>r.endedAt===null&&r.epoch!==epoch))data.since=now()
 }catch(e){if(e.code!=='ENOENT'){healthy=false;data.since=null}}
 function commit(){if(!healthy)return false;try{if(!safe.isEncryptionAvailable())throw Error('Encryption unavailable');const bytes=safe.encryptString(JSON.stringify(data));if(bytes.length>MAX)throw Error('Activity too large');atomic(file,bytes);return true}catch{healthy=false;data.since=null;return false}}
 function receive(e,context){
  if(e?.kind!=='agent-work'||!context||!id(context.chatId)||!id(context.projectId)||!id(e.turnId)||e.chatId!==context.chatId||!PROVIDER.has(e.provider)||!['start','status','end'].includes(e.phase))return false
  if(e.phase==='end'?!TERMINAL.has(e.status):!ACTIVE.has(e.status))return false
  const i=data.rows.findIndex(r=>r.turnId===e.turnId),old=data.rows[i],at=now()
  if(!t(at)||old&&(old.epoch!==epoch||old.chatId!==context.chatId||old.projectId!==context.projectId||old.provider!==e.provider||old.endedAt!==null||at<old.updatedAt)||e.phase==='status'&&!old||e.phase==='start'&&old)return false
  if(old&&e.phase==='status'&&old.status===e.status)return false
  const row={...(old||{turnId:e.turnId,chatId:context.chatId,projectId:context.projectId,provider:e.provider,label:short(e.label),epoch,startedAt:e.phase==='start'?at:null,endedAt:null,tokens:null}),status:e.status,updatedAt:at,endedAt:e.phase==='end'?at:null}
  const rows=data.rows.slice();if(i<0)rows.push(row);else rows[i]=row
  while(rows.length>LIMIT){const at=rows.findIndex(r=>r.endedAt!==null||r.epoch!==epoch);if(at<0){data.since=null;return false}rows.splice(at,1);data.since=now()}
  data.rows=rows;commit();return true
 }
 function finish(e){if(e?.kind!=='chat-turn-finished'||!id(e.turnId)||!id(e.chatId))return false
  const i=data.rows.findIndex(r=>r.turnId===e.turnId&&r.chatId===e.chatId&&r.epoch===epoch&&r.endedAt!==null)
  if(i<0)return false;const m=e.chat?.messages?.at(-1),row=data.rows[i],matches=m?.role==='assistant'&&m.provider===row.provider,tokens=matches?tokenSet(m.tokens):null
  const quotaStop=!!(matches&&m.error&&!m.cancelled&&require('./provider-quota').validMeta(m.limitStop)&&m.limitStop.provider===row.provider)
  if(!tokens&&!quotaStop)return false;data.rows[i]={...row,tokens:tokens||row.tokens,quotaStop};commit();return true
 }
 function rows(){return data.rows.map(r=>({turnId:r.turnId,chatId:r.chatId,projectId:r.projectId,provider:r.provider,label:r.label,status:r.endedAt===null&&(!connected||r.epoch!==epoch)?'unknown':r.status,startedAt:r.startedAt,updatedAt:r.updatedAt,endedAt:r.endedAt,tokens:r.tokens,quotaStop:r.quotaStop===true,active:r.endedAt!==null?false:connected&&r.epoch===epoch?true:null,durationMs:r.startedAt===null?null:r.endedAt!==null?Math.max(0,r.endedAt-r.startedAt):connected&&r.epoch===epoch?Math.max(0,now()-r.startedAt):null}))}
 function summary(from,to){
  const all=rows(),ends=all.filter(r=>r.endedAt!==null&&r.endedAt>=from&&r.endedAt<=to)
  const observed=Object.fromEntries([...TERMINAL].map(s=>[s,ends.filter(r=>r.status===s).length]))
  const measured=ends.filter(r=>r.durationMs!==null),reported=ends.filter(r=>r.tokens)
  return {from,to,coverage:healthy&&t(data.since)&&data.since<=from?'observed':'partial',active:connected?all.filter(r=>r.active===true).length:null,unknownActive:all.filter(r=>r.active===null).length,observed,durationMs:measured.length?measured.reduce((n,r)=>n+r.durationMs,0):null,durationSamples:measured.length,tokens:reported.length?{input:reported.reduce((n,r)=>n+r.tokens.input,0),output:reported.reduce((n,r)=>n+r.tokens.output,0),samples:reported.length}:null,cost:null}
 }
 function setSharing(v){if(typeof v!=='boolean'||!healthy)throw Error('Activity storage unavailable');const old=data.sharing;data.sharing=v;if(!commit()){data.sharing=old;throw Error('Activity storage unavailable')}}
 return {receive,finish,rows,summary,sharing:()=>healthy&&data.sharing,setSharing,healthy:()=>healthy,disconnect(){connected=false},file}
}
// Purpose-specific cross-profile sidecar: numeric summaries only, explicit profile-by-profile opt-in.
// Same Windows user is not an OS security boundary; no raw journal, tokens, titles, IDs or paths here.
function createShare({base,profile,profiles,authorized,now=Date.now}){
 if(!validProfile(profile))throw Error('Invalid profile')
 const shared=path.join(path.resolve(base),'activity-aggregate-v1')
 const filename=p=>{if(!validProfile(p))throw Error('Invalid profile');return path.join(shared,p+'.json')}
 const aligned=()=>Math.floor(now()/300000)*300000
 function optOut(){try{dir(shared);const f=filename(profile);regular(f);fs.unlinkSync(f)}catch{}}
 function publish(journal){if(!authorized()||!journal?.sharing())return
  try{dir(shared,true);const to=aligned(),value={version:1,profile,updatedAt:now(),windows:WINDOWS.map(ms=>{const s=journal.summary(to-ms,to);return {from:s.from,to:s.to,coverage:s.coverage,active:s.active,unknownActive:s.unknownActive,observed:s.observed,durationMs:s.durationMs,durationSamples:s.durationSamples}})};atomic(filename(profile),Buffer.from(JSON.stringify(value)))}catch{}
 }
 function read(ms){if(!authorized()||!WINDOWS.includes(ms))return []
  const to=aligned(),at=now(),out=[]
  for(const p of profiles()||[]){if(!validProfile(p.id)||p.status!=='active'||p.id===profile)continue
   let summary=null,asOf=null
   try{dir(shared);const f=filename(p.id);regular(f,16384);const x=JSON.parse(fs.readFileSync(f,'utf8'));const w=x.windows?.find(y=>y.from===to-ms&&y.to===to)
    if(x.version===1&&x.profile===p.id&&t(x.updatedAt)&&x.updatedAt<=at&&at-x.updatedAt<=FRESH&&w&&['partial','observed'].includes(w.coverage)&&[...TERMINAL].every(k=>t(w.observed?.[k]))&&t(w.unknownActive)&&t(w.durationSamples)&&(w.durationMs===null||t(w.durationMs))&&(w.active===null||t(w.active))){
     summary={from:w.from,to:w.to,coverage:w.coverage,active:p.running===true?w.active:null,unknownActive:w.unknownActive,observed:Object.fromEntries([...TERMINAL].map(k=>[k,w.observed[k]])),durationMs:w.durationMs,durationSamples:w.durationSamples};asOf=x.updatedAt
    }
   }catch{}
   out.push({id:p.id,name:short(p.name),summary,asOf})
  }
  return out
 }
 return {publish,read,optOut,aligned}
}
module.exports={openJournal,createShare,WINDOWS,tokenSet}
