'use strict'
// Provider quota evidence only. No raw broad /limit|429/ matching, no retries,
// no provider calls, no account credentials in the renderer.
const crypto=require('node:crypto')
const VERSION=1
const kinds={
 usageLimitExceeded:'usage',rateLimitExceeded:'rate',
 apiKeySpendLimitExceeded:'spend',projectSpendLimitExceeded:'spend',
 organizationSpendLimitExceeded:'spend',gatewaySpendLimitExceeded:'spend'
}
const codexReached=new Set(['rate_limit_reached','workspace_owner_credits_depleted','workspace_member_credits_depleted','workspace_owner_usage_limit_reached','workspace_member_usage_limit_reached'])
const limitNames={five_hour:'5 часов',seven_day:'7 дней',seven_day_opus:'7 дней · Opus',seven_day_sonnet:'7 дней · Sonnet',overage:'Дополнительный лимит'}
const MAX_DETAIL=900
function clean(value,max=MAX_DETAIL){
 // Previous versions exposed arbitrary provider text verbatim. Keep only a
 // bounded local diagnostic and mask common credential/URL representations.
 return String(value??'').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g,'').replace(/https?:\/\/[^\s/@:]+(?::[^\s/@]*)?@/gi,'https://***@')
  .replace(/\bBearer\s+[^\s,;]+/gi,'Bearer ***')
  .replace(/\b(?:sk-[A-Za-z0-9_-]{12,}|AIza[A-Za-z0-9_-]{16,}|AQ\.[A-Za-z0-9._~-]{12,})\b/g,'***')
  .replace(/((?:api[_ -]?key|token|password|authorization|access[_ -]?token)\s*[:=]\s*)["']?[^\s,"';]+/gi,'$1***')
  .replace(/([?&](?:key|token|access_token|api_key)=)[^\s&#]+/gi,'$1***')
  .slice(0,max)
}
function resetTimestamp(value){
 if(typeof value==='string'){
  if(/^\d{10}(?:\d{3})?$/.test(value))value=Number(value)
  else if(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/i.test(value))value=Date.parse(value)
  else return null
 }
 if(!Number.isFinite(value)||value<=0)return null
 const ms=value<1e12?value*1000:value
 // Accept explicit epoch seconds or milliseconds; never parse "try at 8 PM"
 // (no time zone/date) or a naked duration, nor guess renewal from a metric.
 return Number.isSafeInteger(ms)&&ms>=946684800000&&ms<4102444800000?ms:null
}
function durationLabel(mins,kind=''){
 if(mins===300)return '5 часов'
 if(mins===10080)return '7 дней'
 return Number.isInteger(mins)&&mins>0?mins+' мин':kind==='primary'?'Основной':kind==='secondary'?'Дополнительный':'Квота'
}
function rateRows(snapshot){
 const arr=Array.isArray(snapshot)?snapshot:['primary','secondary'].flatMap(kind=>snapshot?.[kind]?[{kind,...snapshot[kind]}]:[])
 return arr.flatMap(w=>{
  const percent=w?.usedPercent??w?.percent,mins=w?.windowDurationMins??w?.durationMins
  if(!Number.isFinite(percent)||percent<0||percent>100)return []
  const kind=['primary','secondary'].includes(w.kind)?w.kind:''
  return [{kind,period:durationLabel(mins,kind),percent,resetAt:resetTimestamp(w.resetsAt??w.until),durationMins:Number.isInteger(mins)&&mins>0?mins:null}]
 })
}
function codexSnapshot(params){
 const s=params?.rateLimits??params
 if(!s||typeof s!=='object')return null
 const rows=rateRows(s)
 const blocked=s.ordinaryUsageAllowed===false||codexReached.has(s.rateLimitReachedType)||rows.some(w=>w.percent>=100)
 if(!rows.length&&!blocked)return null
 return {rows,blocked,reason:codexReached.has(s.rateLimitReachedType)?s.rateLimitReachedType:null}
}
function selectReset(rows,windowMins){
 const exhausted=rows.filter(w=>w.percent>=100)
 // If the server explicitly identified a window, do not infer a different
 // one. Multiple exhausted windows require the last confirmed reset, but if
 // any reset is missing the complete availability time remains unknown.
 const selected=Number.isInteger(windowMins)&&windowMins>0
   ?rows.filter(w=>w.durationMins===windowMins)
   :exhausted
 if(!selected.length)return {resetAt:null,period:null,windows:[]}
 const known=selected.every(w=>w.resetAt!==null)
 return {resetAt:known?Math.max(...selected.map(w=>w.resetAt)):null,period:selected.map(w=>w.period).join(' · '),windows:selected}
}
function meta({provider,kind,code,resetAt=null,period=null,windows=[],source,details,observedAt=Date.now(),id=crypto.randomUUID()}){
 return {version:VERSION,id,provider,kind,code,source,terminal:true,verified:false,windowMins:null,resetAt:resetTimestamp(resetAt),period:period?clean(period,90):null,windows:windows.slice(0,4),observedAt,details:clean(details)}
}
function classifyCodexFailure(error,{snapshot=null,observedAt=Date.now()}={}){
 if(!error||typeof error!=='object')return null
 const d=error.data&&typeof error.data==='object'?error.data:error
 const info=error.codexErrorInfo??d.codexErrorInfo
 const code=typeof info==='string'?info:''
 let kind=Object.hasOwn(kinds,code)?kinds[code]:null,evidence='structured-error'
 const message=typeof error.message==='string'?error.message:''
 // Older official app-server versions may omit codexErrorInfo while emitting
 // the documented terminal UsageLimitReachedError message. Match only its
 // exact leading phrase, never ordinary assistant content or tool stderr.
 if(!kind&&!info&&/^You(?:'ve| have) hit your usage limit(?:[.!,:\s]|$)/i.test(message)){
  kind='usage';evidence='terminal-quota-message'
 }
 if(!kind)return null
 const explicit=resetTimestamp(d.resetsAt??d.resets_at??error.resetsAt??error.resets_at)
 const related=snapshot||codexSnapshot(d.rateLimits??error.rateLimits)
 const selected=kind==='usage'&&related?.rows?selectReset(related.rows,d.limitWindowMinutes??d.limit_window_minutes):{resetAt:null,period:null,windows:[]}
 return meta({provider:'codex',kind,code:code||'usageLimitExceeded',resetAt:explicit??selected.resetAt,
  period:selected.period,windows:selected.windows,source:'codex:'+evidence,details:message,observedAt})
}
function claudeRate(info){
 if(!info||!['allowed','allowed_warning','rejected'].includes(info.status))return null
 return {status:info.status,resetAt:resetTimestamp(info.resetsAt??info.resets_at),
  period:Object.hasOwn(limitNames,info.rateLimitType??info.rate_limit_type)?limitNames[info.rateLimitType??info.rate_limit_type]:null,
  type:clean(info.rateLimitType??info.rate_limit_type,50)}
}
function classifyClaudeFailure(result,{rate=null,assistantError=null,observedAt=Date.now()}={}){
 if(!result||typeof result!=='object')return null
 if(result.is_error!==true&&result.subtype==='success')return null
 const err=typeof result.result==='string'?result.result:Array.isArray(result.errors)?result.errors.join('\n'):''
 const type=result.error?.type??result.error_type
 const apiStatus=result.api_error_status??result.apiErrorStatus
 const embedded=claudeRate(result.api_error_params?.rate_limit_info??assistantError?.api_error_params?.rate_limit_info)
 const recent=embedded||rate
 // A rejected rate_limit_event plus a confirmed provider terminal 429/error
 // supports quota exhaustion. Allowed warnings are never an error.
 const typed=type==='rate_limit_error'||assistantError?.error==='rate_limit'
 const canonical=/^(?:API Error:\s*Rate limit reached|You(?:'ve| have) hit your limit)(?:[.!,:\s]|$)/i.test(err)
 const rejected=recent?.status==='rejected'
 if(!typed&&!(rejected&&(apiStatus===429||canonical)))return null
 if(Number.isFinite(apiStatus)&&apiStatus!==429)return null
 const kind=rejected?'usage':'rate'
 return meta({provider:'claude',kind,code:typed?'rate_limit':'rate_limit_event',resetAt:rejected?recent.resetAt:resetTimestamp(result.resetsAt??result.resets_at),
  period:rejected?recent.period:null,source:rejected?'claude:rejected-rate-event':'claude:structured-rate-error',details:err,observedAt})
}
function classifyLightFailure(answer,status,observedAt=Date.now()){
 if(!answer||![429,402].includes(status))return null
 const e=answer.error&&typeof answer.error==='object'?answer.error:answer.detail&&typeof answer.detail==='object'?answer.detail:answer
 const code=e.code??e.type
 const known={usage_limit_reached:'usage',quota_exceeded:'usage',daily_limit_exceeded:'usage',monthly_limit_exceeded:'usage',rate_limit_exceeded:'rate',insufficient_credits:'spend',spend_limit_reached:'spend'}
 const kind=Object.hasOwn(known,code)?known[code]:null
 if(!kind)return null
 return meta({provider:'light',kind,code,resetAt:resetTimestamp(e.resets_at??e.resetsAt??e.reset_at),period:code==='daily_limit_exceeded'?'Дневной':code==='monthly_limit_exceeded'?'Месячный':null,source:'light:structured-error',details:e.message??(typeof answer.detail==='string'?answer.detail:''),observedAt})
}
function enrichFromVerified(m,verified){
 if(m?.provider!=='codex'||m.kind!=='usage'||!verified||!Array.isArray(verified.rows))return m
 const selected=selectReset(rateRows(verified.rows))
 if(!selected.windows.length)return m
 // Never overwrite an explicit provider reset with an inferred one. If the
 // failed turn omitted a reset, use only a newly verified exhausted window.
 const allRows=rateRows(verified.rows),single=selected.windows.length===1?selected.windows[0]:null
 // Only this narrow proof allows recovery to link a 5h scheduler condition:
 // structured terminal failure + fresh account snapshot + exactly one
 // exhausted 5h window with matching reset. Historical text is not enough.
 const proof=!!(m.source==='codex:structured-error'&&m.code==='usageLimitExceeded'&&m.terminal===true&&
  /^[a-f0-9]{64}$/.test(verified.identity||'')&&Number.isFinite(verified.checkedAt)&&
  verified.checkedAt>=m.observedAt-1000&&verified.checkedAt-m.observedAt<=120000&&
  allRows.length>=2&&single?.durationMins===300&&single.resetAt!==null&&
  (m.resetAt===null||m.resetAt===single.resetAt))
 return {...m,resetAt:m.resetAt??selected.resetAt,period:m.period??selected.period,windows:m.windows.length?m.windows:selected.windows,
  verified:proof,windowMins:proof?300:null}
}
function validMeta(m){
 return !!m&&m.version===VERSION&&typeof m.id==='string'&&/^[a-f0-9-]{36}$/i.test(m.id)&&['codex','claude','light'].includes(m.provider)&&['usage','rate','spend'].includes(m.kind)&&Number.isFinite(m.observedAt)
}
function rememberProof(db,m,verified){
 if(!validMeta(m)||m.provider!=='codex'||!/^[a-f0-9]{64}$/.test(verified?.identity||''))return
 const store=db.quotaProofs??={}
 store[m.id]={identity:verified.identity,observedAt:m.observedAt}
 const ids=Object.keys(store).sort((a,b)=>(store[b].observedAt||0)-(store[a].observedAt||0))
 for(const id of ids.slice(200))delete store[id]
}
function recoveryEvidence(db,m){
 const proof=db?.quotaProofs?.[m?.id]
 if(!validMeta(m)||m.provider!=='codex'||m.kind!=='usage'||!m.terminal||!m.verified||m.windowMins!==300||
  !m.resetAt||!proof||!/^[a-f0-9]{64}$/.test(proof.identity||''))return null
 return {provider:'codex',identity:proof.identity,windowMins:300,resetAt:m.resetAt,terminal:true,verified:true}
}
function recheckCodex(m,verified,proof,now=Date.now()){
 if(!validMeta(m)||m.provider!=='codex'||!verified||!Array.isArray(verified.rows)||
  !Number.isFinite(verified.checkedAt)||Math.abs(now-verified.checkedAt)>120000||!/^[a-f0-9]{64}$/.test(verified.identity||''))return {status:'unknown',checkedAt:now,resetAt:null,sameAccount:null}
 const sameAccount=proof?.identity?proof.identity===verified.identity:null
 if(sameAccount===false)return {status:'account-changed',checkedAt:verified.checkedAt,resetAt:null,sameAccount:false}
 const rows=rateRows(verified.rows),selected=selectReset(rows)
 const blocked=verified.blocked===true||rows.some(w=>w.percent>=100)
 // Ordinary account usage can be confirmed only with actual rows and a
 // positive permission (blocked:false). Spend/short-rate errors aren't
 // disproved by a rolling subscription snapshot.
 let status=blocked?'blocked':rows.length&&verified.blocked===false&&m.kind==='usage'?'available':'unknown'
 if(sameAccount===null&&status==='available')status='current-account-available'
 return {status,sameAccount,checkedAt:verified.checkedAt,resetAt:blocked?selected.resetAt:null,period:blocked?selected.period:null}
}
function recheckLight(m,usage,now=Date.now()){
 if(!validMeta(m)||m.provider!=='light'||!usage||typeof usage!=='object')return {status:'unknown',checkedAt:now,resetAt:null}
 const finite=x=>Number.isFinite(x)&&x>=0
 const daily=finite(usage.daily)&&usage.daily>0&&finite(usage.today),monthly=finite(usage.monthly)&&usage.monthly>0&&finite(usage.period)
 if(!daily&&!monthly)return {status:'unknown',checkedAt:now,resetAt:null}
 const blocked=(daily&&usage.today>=usage.daily)||(monthly&&usage.period>=usage.monthly)
 const resetAt=blocked?resetTimestamp(usage.resets_at??usage.resetAt):null
 return {status:blocked?'blocked':usage.enabled===true&&daily&&monthly&&m.kind==='usage'?'available':'unknown',checkedAt:now,resetAt,sameAccount:true}
}

// 2.9 read-only account observation. Deliberately separate from the legacy
// scheduler/recovery contracts above. The owner must use a confirmed same
// profile/route/session pipe: account/read -> account/rateLimits/read ->
// account/read, then recheck its local scope. No model request or login here.
const OBSERVATION_VERSION=1,OBSERVATION_FRESH_MS=120000,OBSERVATION_CLOCK_SKEW_MS=5000
const observationProfile=v=>v==='primary'||typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v)
const observationEpoch=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v)
const providerId=v=>typeof v==='string'&&v.length>0&&v.length<=256&&!/[\x00-\x20\x7f]/.test(v)
const observationTime=v=>Number.isSafeInteger(v)&&v>=946684800000&&v<4102444800000
const object=v=>!!v&&typeof v==='object'&&!Array.isArray(v)
function observedAccount(read){
 if(!object(read)||read.account?.type!=='chatgpt'||!providerId(read.userId))return null
 const a=read.account
 // The stable user ID is required for confirmation. A display-name or email
 // alone cannot establish that two observations belong to the same account.
 const workspace=a.workspaceName??null,email=a.email??null
 if(workspace!==null&&(typeof workspace!=='string'||workspace.length>500)||email!==null&&(typeof email!=='string'||email.length>500))return null
 return {userId:read.userId,workspace,email}
}
function observationWindow(w,kind){
 if(!object(w)||!Number.isInteger(w.usedPercent)||w.usedPercent<0||w.usedPercent>100)return null
 const durationMins=Number.isInteger(w.windowDurationMins)&&w.windowDurationMins>0&&w.windowDurationMins<=525600?w.windowDurationMins:null
 // Pinned app-server returns epoch seconds, not a local clock or duration.
 const resetAt=Number.isSafeInteger(w.resetsAt)&&w.resetsAt<1e12?resetTimestamp(w.resetsAt):null
 return {kind,durationMins,usedPercent:w.usedPercent,resetAt}
}
function normalizeCodexQuotaRead(response,{profileId,epoch,scopeConfirmed=false,before,after,checkedAt=Date.now()}={}){
 if(!object(response)||!object(response.rateLimits)||!observationProfile(profileId)||!observationEpoch(epoch)||!observationTime(checkedAt))return null
 // Prefer the named, ordinary Codex bucket. Other metered buckets are not
 // interchangeable and may reflect different models or providers. Never
 // silently fall back to the default bucket when a real map omits Codex.
 let bucket=null,bucketId=null
 if(response.rateLimitsByLimitId!==undefined&&response.rateLimitsByLimitId!==null){
  const map=response.rateLimitsByLimitId
  if(object(map)&&Object.hasOwn(map,'codex')&&object(map.codex)&&(map.codex.limitId==null||map.codex.limitId==='codex')){bucket=map.codex;bucketId='codex'}
 }else if(response.rateLimits.limitId==null||response.rateLimits.limitId==='codex'){
  bucket=response.rateLimits;bucketId=bucket.limitId==='codex'?'codex':'legacy'
 }
 const rows=bucket?['primary','secondary'].map(kind=>observationWindow(bucket[kind],kind)).filter(Boolean):[]
 const windowsValid=!!bucket&&['primary','secondary'].every(kind=>bucket[kind]==null||!!observationWindow(bucket[kind],kind))
 const permission=typeof response.ordinaryUsageAllowed==='boolean'?response.ordinaryUsageAllowed:null
 const a=observedAccount(before),b=observedAccount(after)
 const identity=scopeConfirmed===true&&a&&b&&a.userId===b.userId&&a.workspace===b.workspace&&a.email===b.email&&providerId(response.accountId)
  ?crypto.createHash('sha256').update('chatik-codex-observation-v1\0'+JSON.stringify([profileId,a.userId,response.accountId,a.workspace,a.email])).digest('hex'):null
 const blockedEvidence=codexReached.has(bucket?.rateLimitReachedType)||bucket?.spendControlReached===true||rows.some(w=>w.usedPercent===100)
 return {version:OBSERVATION_VERSION,source:'account-read',profileId,epoch,identity,checkedAt,permission,bucketId,rows,windowsValid,blockedEvidence}
}
function validObservation(o){
 return object(o)&&o.version===OBSERVATION_VERSION&&o.source==='account-read'&&observationProfile(o.profileId)&&observationEpoch(o.epoch)&&
  (o.identity===null||typeof o.identity==='string'&&/^[a-f0-9]{64}$/.test(o.identity))&&observationTime(o.checkedAt)&&[true,false,null].includes(o.permission)&&[null,'codex','legacy'].includes(o.bucketId)&&typeof o.blockedEvidence==='boolean'&&typeof o.windowsValid==='boolean'&&
  Array.isArray(o.rows)&&o.rows.length<=2&&new Set(o.rows.map(r=>r?.kind)).size===o.rows.length&&o.rows.every(r=>object(r)&&['primary','secondary'].includes(r.kind)&&
   (r.durationMins===null||Number.isInteger(r.durationMins)&&r.durationMins>0&&r.durationMins<=525600)&&Number.isInteger(r.usedPercent)&&r.usedPercent>=0&&r.usedPercent<=100&&
   (r.resetAt===null||observationTime(r.resetAt)))&&(o.bucketId!==null||o.rows.length===0)
}
function quotaObservationView(o,now=Date.now()){
 if(!validObservation(o)||!observationTime(now))return {version:OBSERVATION_VERSION,state:'unknown',checkedAt:null,permission:null,windows:[]}
 if(!o.identity)return {version:OBSERVATION_VERSION,profileId:o.profileId,state:'unverified',checkedAt:o.checkedAt,permission:null,bucket:null,windows:[]}
 const stale=now-o.checkedAt>OBSERVATION_FRESH_MS||o.checkedAt-now>OBSERVATION_CLOCK_SKEW_MS
 const windows=o.rows.map(r=>({kind:r.kind,durationMins:r.durationMins,usedPercent:r.usedPercent,remainingPercent:100-r.usedPercent,resetAt:r.resetAt,
  stale:stale||r.resetAt!==null&&r.resetAt<=now}))
 // A past reset never changes the reported percentage. Only a fresh read
 // does. No account IDs, identity digest, route, epoch or credentials leave
 // the owner process in this projection.
 const expired=windows.some(r=>r.stale)
 let state='unknown'
 if(stale||expired)state='stale'
 else if(o.permission===false)state='blocked'
 else if(o.permission===true&&(!o.windowsValid||o.blockedEvidence))state='unknown'
 else if(o.permission===true&&windows.length)state='available'
 else if(o.permission===null&&o.blockedEvidence)state='blocked'
 return {version:OBSERVATION_VERSION,profileId:o.profileId,state,checkedAt:o.checkedAt,permission:state==='stale'?null:o.permission,bucket:o.bucketId,windows}
}
function verifiedQuotaRestoration(previous,current,now=Date.now()){
 if(!validObservation(previous)||!validObservation(current)||!previous.identity||previous.identity!==current.identity||
  previous.profileId!==current.profileId||previous.epoch!==current.epoch||previous.bucketId===null||previous.bucketId!==current.bucketId||
  !previous.windowsValid||previous.permission!==false||current.permission!==true||current.checkedAt<=previous.checkedAt||quotaObservationView(current,now).state!=='available')return null
 const same=(a,b)=>a.kind===b.kind&&a.durationMins!==null&&a.durationMins===b.durationMins
 const exhausted=previous.rows.filter(r=>r.usedPercent===100)
 // Missing/renamed/unknown windows or a credit/spend stop are not proof of
 // a rolling-window reset. Require the previous full set and each exhausted
 // window's later boundary, not just lower usage or passage of local time.
 if(!exhausted.length||previous.rows.some(old=>!current.rows.some(r=>same(old,r))))return null
 if(exhausted.some(old=>old.resetAt===null||old.resetAt<=previous.checkedAt||old.resetAt>current.checkedAt||
  !current.rows.some(r=>same(old,r)&&r.usedPercent<100&&r.resetAt!==null&&r.resetAt>old.resetAt&&r.resetAt>now)))return null
 const signature=exhausted.map(r=>[r.kind,r.durationMins,r.resetAt]).sort((a,b)=>a[0].localeCompare(b[0]))
 // Stable candidate for the existing persistent owner-side notification
 // journal/outbox. Retried reads of the same exhausted cycle deduplicate.
 // This helper has no side effects and never authorizes or schedules work.
 const eventId=crypto.createHash('sha256').update('chatik-codex-restored-v1\0'+JSON.stringify([current.profileId,current.identity,current.bucketId,signature])).digest('hex')
 return {eventId,profileId:current.profileId,type:'quota-restored',at:current.checkedAt}
}

module.exports={resetTimestamp,rateRows,codexSnapshot,selectReset,classifyCodexFailure,claudeRate,classifyClaudeFailure,classifyLightFailure,enrichFromVerified,validMeta,rememberProof,recoveryEvidence,recheckCodex,recheckLight,clean,normalizeCodexQuotaRead,quotaObservationView,verifiedQuotaRestoration}
