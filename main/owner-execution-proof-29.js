'use strict'
// Main-only first-party execution proof and single-use actual-turn pipe gate.
// A successful read is NOT user consent, an entitlement override, a grant,
// a scheduler, or a start. Only an already native-confirmed and durably
// journaled planner attempt can receive the second-stage gate.
const {createHash}=require('node:crypto'),path=require('node:path')
const {firstPartyConfig,firstPartyProvider}=require('./owner-quota-idle-29')
const {normalizeCodexQuotaRead,quotaObservationView}=require('./provider-quota')
const {snapshotOf}=require('./scheduled')
const actualProofs=new WeakSet(),gates=new WeakMap(),issuedAttempts=new Set(),issuedTurns=new Set()
const PROFILE=/^(?:primary|[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/
const ID=/^[A-Za-z0-9_-]{1,128}$/,HASH=/^[a-f0-9]{64}$/i,THREAD=/^[A-Za-z0-9._:-]{1,128}$/
const FRESH=120000,MAX_TIMEOUT=15000,MAX_ISSUED=4096
const str=(v,re)=>typeof v==='string'&&re.test(v)
const integer=v=>Number.isSafeInteger(v)&&v>0
const fresh=(v,now)=>integer(v)&&v<=now&&now-v<FRESH
const obj=v=>!!v&&typeof v==='object'&&!Array.isArray(v)
const fail=()=>Error('Codex owner execution proof unavailable; no prompt sent')
function coreScope(s,t,session){
 if(!obj(s)||!str(s.profileId,PROFILE)||!str(s.epoch,ID)||!str(s.routeStamp,HASH)||!str(s.contextStamp,HASH)||
    s.session!==session||s.authorized!==true||s.online!==true||s.routeVerified!==true||s.ownerSelected!==true||!fresh(s.routeCheckedAt,t))return null
 return {profileId:s.profileId,epoch:s.epoch,routeStamp:s.routeStamp,contextStamp:s.contextStamp}
}
const sameScope=(a,b)=>!!a&&!!b&&a.profileId===b.profileId&&a.epoch===b.epoch&&a.routeStamp===b.routeStamp&&a.contextStamp===b.contextStamp
function safeAvailable(v,t){
 return v?.version===1&&v.state==='available'&&v.permission===true&&fresh(v.checkedAt,t)&&['codex','legacy'].includes(v.bucket)&&
  Array.isArray(v.windows)&&v.windows.length>=1&&v.windows.length<=2&&new Set(v.windows.map(w=>w?.kind)).size===v.windows.length&&
  v.windows.every(w=>['primary','secondary'].includes(w?.kind)&&w.stale===false&&integer(w.durationMins)&&Number.isInteger(w.remainingPercent)&&w.remainingPercent>0&&w.remainingPercent<=100&&integer(w.resetAt)&&w.resetAt>t)
}
const frozenView=v=>Object.freeze({...v,windows:Object.freeze(v.windows.map(w=>Object.freeze({...w})))})
// This operation uses ONLY an already established session supplied by the
// trusted main owner. No alternate provider, account, endpoint, process,
// login, refresh token, model request, thread creation, or retry.
async function readExecutionProof29({scope,session,request,now=Date.now,timeoutMs=8000,threadId=null,signal}={}){
 if(typeof scope!=='function'||typeof request!=='function'||typeof now!=='function'||!obj(session)||!Number.isInteger(timeoutMs)||timeoutMs<1||timeoutMs>MAX_TIMEOUT||threadId!==null&&!str(threadId,THREAD))throw fail()
 let initial
 try{initial=coreScope(scope(),now(),session)}catch{throw fail()}
 if(!initial||signal?.aborted)throw fail()
 const controller=new AbortController(),abort=()=>controller.abort(),timer=setTimeout(abort,timeoutMs)
 signal?.addEventListener('abort',abort,{once:true})
 const current=()=>{try{return !controller.signal.aborted&&sameScope(initial,coreScope(scope(),now(),session))}catch{return false}}
 async function read(method,params){
  if(!current())throw fail()
  let onAbort
  const cancelled=new Promise((_,reject)=>{onAbort=()=>reject(fail());if(controller.signal.aborted)onAbort();else controller.signal.addEventListener('abort',onAbort,{once:true})})
  try{
   const value=await Promise.race([Promise.resolve().then(()=>{if(!current())throw fail();return request(session,method,params,controller.signal)}),cancelled])
   if(!current())throw fail()
   return value
  }finally{controller.signal.removeEventListener('abort',onAbort)}
 }
 try{
  if(!firstPartyConfig(await read('config/read',{includeLayers:false,excludeOrigins:true})))throw fail()
  if(!firstPartyProvider(await read('modelProvider/list',{})))throw fail()
  const before=await read('account/read',{refreshToken:false})
  if(before?.account?.type!=='chatgpt'||typeof before.userId!=='string'||!before.userId||!snapshotOf(before.account,[],now(),false))throw fail()
  const raw=await read('account/rateLimits/read',{excludeResetCreditDetails:true,...(threadId?{threadId}:{})})
  const after=await read('account/read',{refreshToken:false})
  const checkedAt=now(),s=scope()
  if(!current()||!sameScope(initial,coreScope(s,checkedAt,session)))throw fail()
  const observation=normalizeCodexQuotaRead(raw,{profileId:initial.profileId,epoch:initial.epoch,scopeConfirmed:true,before,after,checkedAt})
  if(!observation?.identity)throw fail()
  const firstLegacy=snapshotOf(before?.account,[],checkedAt,false),lastLegacy=snapshotOf(after?.account,[],checkedAt,false)
  if(!str(firstLegacy?.identity,HASH)||lastLegacy?.identity!==firstLegacy.identity)throw fail()
  const view=quotaObservationView(observation,checkedAt)
  if(!safeAvailable(view,checkedAt))throw fail()
  const expiresAt=Math.min(checkedAt+FRESH,s.routeCheckedAt+FRESH,...view.windows.map(w=>w.resetAt))
  if(expiresAt<=checkedAt)throw fail()
  // Private to main. Do not serialize this full proof to UI, peers, logs or
  // a durable store; the existing public quota projection is separate.
  const proof=Object.freeze({version:1,...initial,strictIdentity:observation.identity,legacyIdentity:firstLegacy.identity,checkedAt,expiresAt,quota:frozenView(view)})
  actualProofs.add(proof);return proof
 }catch{throw fail()}
 finally{clearTimeout(timer);signal?.removeEventListener('abort',abort)}
}
const proofCurrent=(p,t)=>actualProofs.has(p)&&fresh(p.checkedAt,t)&&integer(p.expiresAt)&&t<p.expiresAt&&safeAvailable(p.quota,t)&&p.quota.windows.every(w=>w.resetAt>t)
const sameProof=(a,b,t)=>proofCurrent(a,t)&&proofCurrent(b,t)&&sameScope(a,b)&&a.strictIdentity===b.strictIdentity&&a.legacyIdentity===b.legacyIdentity
// Bind the exact actual app-server launch arguments, including prompt and
// optional MCP configuration, to the native-approved attempt. This slice
// accepts only no-attachment, non-ephemeral native Planner turns. The owner
// must compare the reviewed prompt/context before computing this digest.
function executionTurnBinding29({cwd,env,bin,prompt,session,writable=false,images=[],effort,codexModel,githubMcp,subagentMcp,ephemeral=false}={}){
 if(typeof cwd!=='string'||cwd.length>4096||cwd.includes('\0')||!path.isAbsolute(cwd)||typeof bin!=='string'||bin.length>4096||bin.includes('\0')||!path.isAbsolute(bin)||!obj(env)||typeof prompt!=='string'||!prompt||prompt.length>1000000||prompt.includes('\0')||
    session!=null&&!str(session,THREAD)||typeof writable!=='boolean'||!Array.isArray(images)||images.length!==0||ephemeral!==false||
    !str(codexModel,/^[A-Za-z0-9._-]{1,120}$/)||!['none','minimal','low','medium','high','xhigh','max','ultra'].includes(effort)||
    githubMcp!=null&&!obj(githubMcp)||subagentMcp!=null&&!obj(subagentMcp))throw fail()
 const keys=Object.keys(env).sort()
 if(keys.length>2048||keys.some(k=>env[k]!==undefined&&typeof env[k]!=='string'))throw fail()
 // The actual child environment is already present in main; hash its exact
 // contents instead of exposing credentials or trusting a different proxy.
 const environment=JSON.stringify(keys.map(k=>[k,env[k]??null]))
 const mcp=JSON.stringify([githubMcp??null,subagentMcp??null])
 if(environment.length>1000000||mcp.length>100000)throw fail()
 return createHash('sha256').update('chatik-owner-turn-29\0'+JSON.stringify([cwd,bin,environment,prompt,session??null,writable,effort,codexModel,mcp])).digest('hex')
}
function localGateScope(s,p,attemptId,turnId,turnBinding,t){
 if(!s||s.confirmed!==true||s.journaled!==true||s.nativeAttemptId!==attemptId||s.nativeTurnId!==turnId||s.turnBinding!==turnBinding)return false
 // Actual child session is assigned by claim, not by an untrusted caller.
 return sameScope(p,coreScope({...s,session:null},t,null))
}
// expectedProof must come from an actual same-pipe preflight. It proves quota
// availability, not authority to execute. The scope callback must additionally
// prove native user confirmation and the exact durable starting attempt,
// and revalidate the captured DB/root/chat/model/access/route/epoch on every
// call. This gate intentionally has no serializable authority.
function createExecutionGate29({expectedProof,scope,nativeAttemptId,nativeTurnId,expectedTurnBinding,now=Date.now,timeoutMs=8000}={}){
 if(typeof scope!=='function'||typeof now!=='function'||!str(nativeAttemptId,ID)||!str(nativeTurnId,ID)||!str(expectedTurnBinding,HASH)||!Number.isInteger(timeoutMs)||timeoutMs<1||timeoutMs>MAX_TIMEOUT||!proofCurrent(expectedProof,now())||!localGateScope(scope(),expectedProof,nativeAttemptId,nativeTurnId,expectedTurnBinding,now()))throw fail()
 const a=JSON.stringify([expectedProof.profileId,nativeAttemptId]),t=JSON.stringify([expectedProof.profileId,nativeTurnId])
 if(issuedAttempts.has(a)||issuedTurns.has(t)||issuedAttempts.size>=MAX_ISSUED)throw fail()
 issuedAttempts.add(a);issuedTurns.add(t)
 const token=Object.freeze(Object.create(null))
 gates.set(token,{expectedProof,scope,nativeAttemptId,nativeTurnId,expectedTurnBinding,now,timeoutMs,claimed:false});return token
}
function claimExecutionGate29(token,{session,request,turnBinding}={}){
 const x=gates.get(token)
 if(!x||x.claimed||!obj(session)||typeof request!=='function')throw fail()
 const {expectedProof,scope,nativeAttemptId,nativeTurnId,expectedTurnBinding,now,timeoutMs}=x
 const check=()=>{try{return localGateScope(scope(),expectedProof,nativeAttemptId,nativeTurnId,expectedTurnBinding,now())&&proofCurrent(expectedProof,now())}catch{return false}}
 x.claimed=true
 if(turnBinding!==expectedTurnBinding||!check())throw fail()
 let phase='bound',lastProof=null,thread=null
 const ctrl=new AbortController()
 const invalidate=()=>{if(phase==='consumed'||phase==='invalid')return false;phase='invalid';lastProof=null;ctrl.abort();return true}
 const live=()=>phase!=='invalid'&&phase!=='consumed'&&!ctrl.signal.aborted&&check()
 async function reprove(wanted,next,tid){
  if(!live()||phase!==wanted){invalidate();throw fail()}
  phase='checking'
  try{
   const p=await readExecutionProof29({session,scope:()=>{const s=scope();return live()&&localGateScope(s,expectedProof,nativeAttemptId,nativeTurnId,expectedTurnBinding,now())?{...s,session}:null},request,now,timeoutMs,threadId:tid,signal:ctrl.signal})
   if(!live()||phase!=='checking'||!sameProof(expectedProof,p,now()))throw fail()
   lastProof=p;phase=next
  }catch{invalidate();throw fail()}
 }
 function advance(wanted,next){
  if(!live()||phase!==wanted||!sameProof(expectedProof,lastProof,now())){invalidate();throw fail()}
  phase=next
 }
 return Object.freeze({
  beforeThread:()=>reprove('bound','thread-ready',null),
  allowThread:()=>advance('thread-ready','thread-starting'),
  async beforeTurn(tid){if(!str(tid,THREAD)||thread!==null){invalidate();throw fail()}thread=tid;await reprove('thread-starting','turn-ready',tid)},
  allowTurn(tid){if(tid!==thread){invalidate();throw fail()}advance('turn-ready','consumed');lastProof=null},
  invalidate
 })
}
// The owner controller uses the same private brand on every preflight;
 // a public DTO, old cache or serialized identity cannot be promoted.
function executionProofMatches29(proof,scope,now,previous=null){
 return proofCurrent(proof,now)&&sameScope(proof,scope)&&(!previous||sameProof(previous,proof,now))
}
module.exports={readExecutionProof29,createExecutionGate29,claimExecutionGate29,executionTurnBinding29,executionProofMatches29}
