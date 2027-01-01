'use strict'
// 2.9 read-only acquisition boundary. The owner injects a verified local
// app-server pipe and scope. No spawn, network URL, login, reset redemption,
// profile switch, model request, notification, scheduling, or fallback.
const {normalizeCodexQuotaRead,quotaObservationView}=require('./provider-quota')
const MIN_REFRESH=60000,MIN_FAILURE=15000
const profileOK=v=>v==='primary'||typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v)
const tagOK=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v)
const threadOK=v=>typeof v==='string'&&/^[A-Za-z0-9._:-]{1,128}$/.test(v)
const opaque=v=>typeof v==='string'&&v.length>0&&v.length<=256&&!/[\x00-\x20\x7f]/.test(v)
const sessionOK=v=>!!v&&typeof v==='object'||typeof v==='symbol'||tagOK(v)
const unknown=profileId=>({version:1,...(profileOK(profileId)?{profileId}:{}),state:'unknown',checkedAt:null,permission:null,bucket:null,windows:[]})
const equal=(a,b)=>a===null&&b===null||!!a&&!!b&&a.profileId===b.profileId&&a.epoch===b.epoch&&a.session===b.session&&a.threadId===b.threadId
const IDENTITY_CHANGED=Symbol('identity-changed'),INVALID_SCOPE=Symbol('invalid-scope')
function ownerAccount(response){
 const a=response?.account
 if(a?.type!=='chatgpt'||!opaque(response.userId))return null
 const workspace=a.workspaceName??null,email=a.email??null
 if(workspace!==null&&(typeof workspace!=='string'||workspace.length>500)||email!==null&&(typeof email!=='string'||email.length>500))return null
 return {userId:response.userId,workspace,email}
}
const sameAccount=(a,b)=>!!a&&!!b&&a.userId===b.userId&&a.workspace===b.workspace&&a.email===b.email
function createQuotaObserver29({scope,request,now=Date.now,timeoutMs=15000}={}){
 if(typeof scope!=='function'||typeof request!=='function'||typeof now!=='function'||!Number.isInteger(timeoutMs)||timeoutMs<1||timeoutMs>30000)throw Error('Invalid quota observer')
 let binding=null,generation=0,flight=null,observation=null,account=null,lastFinished=null,lastOutcome=null
 function clear(){
  generation++;binding=null;observation=null;account=null;lastFinished=null;lastOutcome=null
  const old=flight;flight=null;old?.abort.abort()
 }
 function current(){
  let source
  try{source=scope()}catch{}
  // This is a main-only authority callback. Never source these booleans or
  // session handles from renderer input or provider text.
  if(!source||source.authorized!==true||source.online!==true||source.routeVerified!==true||source.firstParty!==true||!profileOK(source.profileId)||!tagOK(source.epoch)||!sessionOK(source.session)||(source.threadId!=null&&!threadOK(source.threadId)))source=null
  const next=source?{profileId:source.profileId,epoch:source.epoch,session:source.session,threadId:source.threadId??null}:null
  if(!equal(binding,next)){clear();binding=next}
  return binding
 }
 const stillBound=(expected,revision)=>equal(current(),expected)&&generation===revision
 function project(s){
  if(!s||!observation)return unknown(s?.profileId)
  const value=quotaObservationView(observation,now())
  if(lastOutcome==='failure'){
   // An error is not a new account observation. Keep historical verified
   // values explicitly stale; never repeat previous permission as current.
   if(!value.windows.length)return unknown(s.profileId)
   return {...value,state:'stale',permission:null,windows:value.windows.map(w=>({...w,stale:true}))}
  }
  return value
 }
 function view(){return project(current())}
 // Main-only opaque digest for binding consent to the same provider account.
 // Never put this in the public view or renderer/device payload.
 function ownerProof(){
  const s=current(),v=project(s)
  return s&&lastOutcome==='success'&&observation?.identity&&['available','blocked'].includes(v.state)
   ?{profileId:s.profileId,identity:observation.identity,checkedAt:observation.checkedAt,observation:structuredClone(observation)}:null
 }
 async function rpc(expected,revision,abort,method,params){
  if(abort.signal.aborted||!stillBound(expected,revision))throw INVALID_SCOPE
  let listener
  const cancelled=new Promise((_,reject)=>{
   listener=()=>reject(INVALID_SCOPE)
   if(abort.signal.aborted)listener();else abort.signal.addEventListener('abort',listener,{once:true})
  })
  // The actual request adapter must address this exact established session.
  // Never look up a fallback account/thread or try alternative routes.
  const call=Promise.resolve().then(()=>{
   if(abort.signal.aborted||!stillBound(expected,revision))throw INVALID_SCOPE
   return request(expected.session,method,params,abort.signal)
  })
  try{
   const result=await Promise.race([call,cancelled])
   if(abort.signal.aborted||!stillBound(expected,revision))throw INVALID_SCOPE
   return result
  }finally{abort.signal.removeEventListener('abort',listener)}
 }
 function refresh(){
  const expected=current()
  if(!expected)return Promise.resolve(unknown())
  if(flight)return flight.promise
  const t=now(),delay=lastOutcome==='failure'?MIN_FAILURE:MIN_REFRESH
  if(lastFinished!==null&&t-lastFinished<delay)return Promise.resolve(project(expected))
  const revision=generation,abort=new AbortController(),own={abort,promise:null}
  const timer=setTimeout(()=>abort.abort(),timeoutMs)
  own.promise=(async()=>{
   try{
    const before=await rpc(expected,revision,abort,'account/read',{refreshToken:false})
    const start=ownerAccount(before)
    if(!start)throw IDENTITY_CHANGED
    // A login/workspace change observed without an epoch bump is still an
    // invalidation of the old account projection, including on later errors.
    if(account&&!sameAccount(account,start)){observation=null;account=null}
    const data=await rpc(expected,revision,abort,'account/rateLimits/read',{
     excludeResetCreditDetails:true,...(expected.threadId?{threadId:expected.threadId}:{})
    })
    const after=await rpc(expected,revision,abort,'account/read',{refreshToken:false})
    const end=ownerAccount(after)
    if(!sameAccount(start,end))throw IDENTITY_CHANGED
    if(!stillBound(expected,revision)||abort.signal.aborted)throw INVALID_SCOPE
    const checkedAt=now(),reading=normalizeCodexQuotaRead(data,{profileId:expected.profileId,epoch:expected.epoch,scopeConfirmed:true,before,after,checkedAt})
    if(!reading)throw IDENTITY_CHANGED
    observation=reading;account=end;lastFinished=checkedAt;lastOutcome='success'
    return project(expected)
   }catch(error){
    if(!stillBound(expected,revision))return unknown()
    if(error===IDENTITY_CHANGED){observation=null;account=null}
    lastFinished=now();lastOutcome='failure';return project(expected)
   }finally{
    clearTimeout(timer)
    if(flight===own)flight=null
   }
  })()
  flight=own
  return own.promise
 }
 // Owner calls invalidate before dropping/transferring its session/authority.
 // A late promise completion cannot revive the old observation.
 return {view,refresh,ownerProof,invalidate:clear}
}
module.exports={createQuotaObserver29,MIN_REFRESH,MIN_FAILURE}
