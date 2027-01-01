'use strict'
// Optional quota observation on the exact already-initialized owner pipe.
// Legacy query continues with its existing single rate-limit response; no
// new process, login, model request, scheduling or renderer-initiated probe.
const {createQuotaObserver29}=require('./quota-observer-29')
const PROOF_TIMEOUT_MS=600
const object=v=>!!v&&typeof v==='object'&&!Array.isArray(v)
function firstPartyConfig(result){
 const c=result?.config
 if(!object(c)||!Object.hasOwn(c,'model_provider')||![null,'openai'].includes(c.model_provider))return false
 // Config.ts in pinned 0.180.0 has model_provider and a flattened extension
 // object. Refuse configured gateway overrides, including the built-in
 // provider ID with a non-default URL. Do not copy config to the caller.
 if(c.chatgpt_base_url!=null&&!['https://chatgpt.com/backend-api','https://chatgpt.com/backend-api/'].includes(c.chatgpt_base_url))return false
 if(c.openai_base_url!=null&&!['https://api.openai.com/v1','https://api.openai.com/v1/'].includes(c.openai_base_url))return false
 if(c.model_providers!=null&&(!object(c.model_providers)||Object.hasOwn(c.model_providers,'openai')))return false
 // Managed/gateway routing may override the local default, so fail closed
 // instead of treating a local provider label as evidence of its endpoint.
 if(c.gateway!=null||c.config_server!=null)return false
 return true
}
function firstPartyProvider(result){
 if(result?.defaultProviderId!=='openai'||!Array.isArray(result.data))return false
 const selected=result.data.filter(r=>r?.id==='openai')
 if(selected.length!==1||selected[0].settings?.type!=='openai')return false
 const url=selected[0].baseUrl
 return url===null||['https://api.openai.com/v1','https://api.openai.com/v1/'].includes(url)
}
async function readIdleQuota29({scope,session,request,legacyRead,onLegacyRaw=()=>{},now=Date.now,proofTimeoutMs=PROOF_TIMEOUT_MS}={}){
 // Scope is a main-only trusted capability. The existing query owns its child
 // lifetime and deadline. Optional local account/config reads have short
 // separate bounds; only the one existing rate limit read uses that deadline.
 if(typeof scope!=='function'||typeof request!=='function'||typeof legacyRead!=='function'||!session||!Number.isInteger(proofTimeoutMs)||proofTimeoutMs<1||proofTimeoutMs>1000)throw Error('Invalid idle quota observer')
 const initial=scope()
 const valid=()=>{try{const s=scope();return !!s&&s.authorized===true&&s.online===true&&s.routeVerified===true&&s.profileId===initial?.profileId&&s.epoch===initial?.epoch&&s.session===session}catch{return false}}
 let raw,rateAttempted=false,rateResolved=false,rateError=null,configConfirmed=false
 const bounded=async(method,params,signal)=>{
  const ctrl=new AbortController(),abort=()=>ctrl.abort()
  if(signal?.aborted)ctrl.abort();else signal?.addEventListener('abort',abort,{once:true})
  const timer=setTimeout(abort,proofTimeoutMs)
  let listener
  const cancelled=new Promise((_,reject)=>{listener=()=>reject(Error('Optional quota proof unavailable'));if(ctrl.signal.aborted)listener();else ctrl.signal.addEventListener('abort',listener,{once:true})})
  try{return await Promise.race([Promise.resolve().then(()=>{if(ctrl.signal.aborted||!valid())throw Error('Quota scope changed');return request(session,method,params,ctrl.signal)}),cancelled])}
  finally{clearTimeout(timer);ctrl.signal.removeEventListener('abort',listener);signal?.removeEventListener('abort',abort)}
 }
 // No fallback across providers/accounts. The only fallback below is the
 // original unverified legacy read on this exact same initialized child, and
 // only if the optional observer has not yet sent its rate-limit RPC.
 if(valid())try{
  const [config,providers]=await Promise.allSettled([
   bounded('config/read',{includeLayers:false,excludeOrigins:true}),
   bounded('modelProvider/list',{})
  ])
  configConfirmed=config.status==='fulfilled'&&providers.status==='fulfilled'&&firstPartyConfig(config.value)&&firstPartyProvider(providers.value)&&valid()
 }catch{}
 let view=null,ownerProof=null
 if(configConfirmed){
  const observer=createQuotaObserver29({now,timeoutMs:15000,
   scope:()=>valid()?{...scope(),firstParty:true}:null,
   request:async(pipe,method,params,signal)=>{
    if(pipe!==session||!valid()||signal.aborted)throw Error('Quota scope changed')
    if(method==='account/read')return bounded(method,params,signal)
    if(method!=='account/rateLimits/read'||rateAttempted)throw Error('Invalid quota method')
    rateAttempted=true
    try{raw=await request(session,method,params,signal);rateResolved=true;onLegacyRaw(raw);return raw}catch(error){rateError=error;throw error}
   }})
  try{const observation=await observer.refresh();if(valid()&&['available','blocked'].includes(observation.state)){view=observation;ownerProof=observer.ownerProof()}}
  finally{observer.invalidate()}
 }
 if(rateAttempted){
  if(rateError||!rateResolved)throw rateError||Error('Quota read unavailable')
  return {raw,view,ownerProof}
 }
 if(!valid())throw Error('Quota scope changed')
 const fallback=await legacyRead()
 return {raw:fallback,view:null,ownerProof:null}
}
module.exports={readIdleQuota29,firstPartyConfig,firstPartyProvider,PROOF_TIMEOUT_MS}
