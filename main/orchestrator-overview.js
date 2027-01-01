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
function peersView(local,records,now){
 if(!Array.isArray(records))return []
 const out=[],seen=new Set()
 for(const p of records.slice(0,5)){
  const id=ident(p?.id);if(!id||id===local||seen.has(id))continue;seen.add(id)
  const asOf=timestamp(p.asOf,now),fresh=asOf!==null&&now-asOf<=PEER_FRESH_MS,s=p.summary
  const usable=fresh&&s&&['observed','partial'].includes(s.coverage)
  out.push({profileId:id,name:label(p.name,'Профиль',60),state:usable?s.coverage:fresh||!asOf?'unknown':'stale',asOf,active:usable?count(s.active):null,unknownActive:usable?count(s.unknownActive):null,quota:unknownQuota(id)})
 }
 return out
}
function unavailableOverview(now=Date.now()){return {version:1,available:false,observedAt:now,profileId:null,local:null,peers:[]}}
function buildOrchestratorOverview({authorized=false,profileId,profileName,active,quota,peerSummaries,poolSources,now=Date.now()}={}){
 if(authorized!==true||!ident(profileId)||!Number.isSafeInteger(now)||now<1)return unavailableOverview(now)
 let pool=null
 try{pool=snapshotTaskPool({profileId,planner:poolSources?.planner,scheduled:poolSources?.scheduled,recovery:poolSources?.recovery,goals:poolSources?.goals,workflows:poolSources?.workflows,limit:60})}catch{}
 return {version:1,available:true,observedAt:now,profileId,local:{name:label(profileName,'Текущий профиль',60),activity:activeView(active,now),quota:legacyQuotaView(profileId,quota,now),pool},peers:peersView(profileId,peerSummaries,now)}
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
module.exports={buildOrchestratorOverview,unavailableOverview,legacyQuotaView,controlReadinessView,QUOTA_FRESH_MS,PEER_FRESH_MS}
