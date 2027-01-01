'use strict'
// Purpose-specific orchestration overview. Pure projection of main-process
// observations: never calls a provider, dispatches tasks, writes the journal,
// polls peers, reads files, or treats a persisted intent as running.
const {snapshotTaskPool}=require('./task-pool-view')
const ID=/^[A-Za-z0-9_-]{1,128}$/
const ACTIVE=new Set(['preparing','thinking','reading','editing','tool','approval','responding','checking','working'])
const PROVIDER=new Set(['codex','claude','light'])
const QUOTA_FRESH_MS=120000,PEER_FRESH_MS=90000
const ident=s=>typeof s==='string'&&ID.test(s)?s:null
const label=(v,fallback,max=120)=>typeof v==='string'&&v.trim()?v.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g,' ').slice(0,max).trim()||fallback:fallback
const timestamp=(v,now)=>Number.isSafeInteger(v)&&v>0&&v<=now?v:null
const count=v=>Number.isSafeInteger(v)&&v>=0?v:null
function unknownQuota(profileId){return {version:1,profileId,state:'unknown',checkedAt:null}}
// Legacy quota-refresh events have no proven provider account identity or
// permission, so their numbers must never enter a multi-profile projection.
// Only show that the local observation exists, or has become stale. The
// original local quota widget is independent and unchanged.
function legacyQuotaView(profileId,input,now=Date.now()){
 if(!ident(profileId)||!input||!['account-read','provider-event'].includes(input.source))return unknownQuota(profileId)
 const checkedAt=timestamp(input.checkedAt,now)
 if(!checkedAt||!Array.isArray(input.rows))return unknownQuota(profileId)
 let valid=false,fresh=false
 for(const r of input.rows.slice(0,4)){
  if(!['primary','secondary'].includes(r?.kind)||!Number.isFinite(r.percent)||r.percent<0||r.percent>100)continue
  valid=true
  const observedAt=timestamp(r.observedAt,now)
  const resetAt=Number.isSafeInteger(r.until)&&r.until>=946684800000&&r.until<4102444800000?r.until:null
  if(r.missing!==true&&observedAt&&now-observedAt<=QUOTA_FRESH_MS&&(resetAt===null||resetAt>now))fresh=true
 }
 return valid?{version:1,profileId,state:fresh?'unverified':'stale',checkedAt}:unknownQuota(profileId)
}
// Main-only verified projection from the existing owner read. Legacy events
// are never upgraded by matching labels or numeric rows. Only allowlisted
// fresh standard windows reach this overview; stale rows carry no numbers.
function verifiedQuotaView(profileId,input,now=Date.now()){
 if(!ident(profileId)||input?.version!==1||input.profileId!==profileId)return unknownQuota(profileId)
 const checkedAt=timestamp(input.checkedAt,now)
 if(!checkedAt)return unknownQuota(profileId)
 const state=(value)=>({version:1,profileId,state:value,checkedAt})
 if(input.state==='stale'||now-checkedAt>QUOTA_FRESH_MS)return state('stale')
 if(!['available','blocked'].includes(input.state)||!['codex','legacy'].includes(input.bucket)||!Array.isArray(input.windows)||input.windows.length>2||
    (input.state==='available'?input.permission!==true:![false,null].includes(input.permission)))return unknownQuota(profileId)
 if(input.windows.some(w=>w?.stale===true||Number.isSafeInteger(w?.resetAt)&&w.resetAt<=now))return state('stale')
 if(new Set(input.windows.map(w=>w?.kind)).size!==input.windows.length||input.windows.some(w=>!['primary','secondary'].includes(w?.kind)||w.stale!==false||
    !Number.isInteger(w.usedPercent)||w.usedPercent<0||w.usedPercent>100||w.remainingPercent!==100-w.usedPercent||
    w.durationMins!==null&&(!Number.isInteger(w.durationMins)||w.durationMins<1||w.durationMins>525600)||
    w.resetAt!==null&&(!Number.isSafeInteger(w.resetAt)||w.resetAt<=now||w.resetAt>=4102444800000)||
    input.state==='available'&&w.usedPercent===100))return unknownQuota(profileId)
 const windows=[]
 for(const durationMins of [300,10080]){
  const rows=input.windows.filter(w=>w?.durationMins===durationMins)
  if(rows.length!==1)continue
  const w=rows[0]
  if(!['primary','secondary'].includes(w.kind)||w.stale!==false||!Number.isInteger(w.usedPercent)||w.usedPercent<0||w.usedPercent>100||
     w.remainingPercent!==100-w.usedPercent||w.resetAt!==null&&(!Number.isSafeInteger(w.resetAt)||w.resetAt<=now||w.resetAt>=4102444800000))continue
  windows.push({kind:w.kind,durationMins,usedPercent:w.usedPercent,remainingPercent:w.remainingPercent,resetAt:w.resetAt,stale:false})
 }
 return windows.length?{...state(input.state),permission:input.permission,windows}:unknownQuota(profileId)
}
function activeView(input,now){
 if(input?.known!==true||!Array.isArray(input.rows))return {state:'unknown',count:null,rows:[]}
 const rows=[],seen=new Set();let partial=false
 for(const r of input.rows.slice(0,8)){
  const projectId=ident(r?.projectId),chatId=ident(r?.chatId),turnId=ident(r?.turnId)
  if(!projectId||!chatId||!turnId||!ACTIVE.has(r.status)||!PROVIDER.has(r.provider)){partial=true;continue}
  const key=projectId+':'+chatId+':'+turnId
  if(seen.has(key)){partial=true;continue};seen.add(key)
  rows.push({projectId,chatId,turnId,projectName:label(r.projectName,'Проект'),chatTitle:label(r.chatTitle,'Чат'),status:r.status,provider:r.provider,startedAt:timestamp(r.startedAt,now),updatedAt:timestamp(r.updatedAt,now),providerStarted:r.providerStarted===true})
 }
 return {state:partial||input.rows.length>8?'partial':'observed',count:partial||input.rows.length>8?null:rows.length,rows}
}
// Peer summaries come from existing Command Center purpose-specific opt-in
// aggregation; no titles, paths, prompts, peer IDs of tasks or account data.
// Independent main-owned signed quota receiver projection. Never read a
// quota from the activity summary, and never turn a remote percentage into
// a local account/dispatch permission.
function peerQuotaView(profileId,input,now){
 const checkedAt=timestamp(input?.checkedAt,now)
 if(input?.profileId!==profileId||input.state!=='observed'||!checkedAt||now-checkedAt>PEER_FRESH_MS||!Array.isArray(input.windows)||input.windows.length<1||input.windows.length>2)return unknownQuota(profileId)
 const windows=[]
 for(const w of input.windows){
  if(![300,10080].includes(w?.durationMins)||windows.some(x=>x.durationMins===w.durationMins)||!Number.isInteger(w.remainingPercent)||w.remainingPercent<0||w.remainingPercent>100||
     w.resetAt!==null&&(!Number.isSafeInteger(w.resetAt)||w.resetAt<=now||w.resetAt>=4102444800000))return unknownQuota(profileId)
  windows.push({durationMins:w.durationMins,remainingPercent:w.remainingPercent,resetAt:w.resetAt})
 }
 return {version:1,profileId,state:'observed',checkedAt,windows}
}
function peersView(local,records,quotaRows,now){
 if(!Array.isArray(records))return []
 const out=[],seen=new Set()
 for(const p of records.slice(0,5)){
  const id=ident(p?.id);if(!id||id===local||seen.has(id))continue;seen.add(id)
  const asOf=timestamp(p.asOf,now),fresh=asOf!==null&&now-asOf<=PEER_FRESH_MS,s=p.summary
  const usable=fresh&&s&&['observed','partial'].includes(s.coverage)
  out.push({profileId:id,name:label(p.name,'Профиль',60),state:usable?s.coverage:fresh||!asOf?'unknown':'stale',asOf,active:usable?count(s.active):null,unknownActive:usable?count(s.unknownActive):null,quota:peerQuotaView(id,Array.isArray(quotaRows)&&quotaRows.filter(q=>q?.profileId===id).length===1?quotaRows.find(q=>q.profileId===id):null,now)})
 }
 return out
}
function unavailableOverview(now=Date.now()){return {version:1,available:false,observedAt:now,profileId:null,local:null,peers:[]}}
function buildOrchestratorOverview({authorized=false,profileId,profileName,active,quota,verifiedQuota,peerSummaries,peerQuotas,poolSources,now=Date.now()}={}){
 if(authorized!==true||!ident(profileId)||!Number.isSafeInteger(now)||now<1)return unavailableOverview(now)
 let pool=null
 try{pool=snapshotTaskPool({profileId,planner:poolSources?.planner,scheduled:poolSources?.scheduled,recovery:poolSources?.recovery,goals:poolSources?.goals,workflows:poolSources?.workflows,limit:60})}catch{}
 return {version:1,available:true,observedAt:now,profileId,local:{name:label(profileName,'Текущий профиль',60),activity:activeView(active,now),quota:verifiedQuota?verifiedQuotaView(profileId,verifiedQuota,now):legacyQuotaView(profileId,quota,now),pool},peers:peersView(profileId,peerSummaries,peerQuotas,now)}
}
// Only typed facts from the current local control gate. No peer diagnostics
// are invented from the absence of an authorized descriptor.
function controlReadinessView({workspace=false,authorized=false,pro=false,local=false,light=false,room=false,config,proof,now=Date.now()}={}){
 let state='eligible'
 if(workspace!==true)state='workspace-not-ready'
 else if(authorized!==true)state='authorization-required'
 else if(light===true)state='lite-mode'
 else if(room===true)state='room-mode'
 else if(pro!==true)state='pro-required'
 else if(local!==true)state='connected-mode-required'
 else if(config&&config.configurable!==true)state='channel-storage-unavailable'
 else if(config&&config.enabled!==true)state='channel-disabled'
 else if(config?.available===true)state='local-channel-ready'
 else if(config?.enabled===true){
  const valid=new Set(['checking-cli','cli-not-found','codex-login-required','checking-route','route-unverified','checking-account','account-proof-unconfirmed','waiting-busy'])
  state=valid.has(proof?.state)&&timestamp(proof.observedAt,now)&&now-proof.observedAt<=QUOTA_FRESH_MS?proof.state:'account-proof-unconfirmed'
 }
 return {version:1,state,observedAt:now}
}
module.exports={buildOrchestratorOverview,unavailableOverview,legacyQuotaView,verifiedQuotaView,peerQuotaView,controlReadinessView,QUOTA_FRESH_MS,PEER_FRESH_MS}
