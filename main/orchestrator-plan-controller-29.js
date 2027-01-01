'use strict'
// Main-only, injected proposal controller. Existing planner remains the sole
// execution journal. No IPC, scheduler, provider, broker or profile switch.
// Observe supplies trusted owner facts, not renderer/LLM assertions.
// startIfCurrent MUST re-check the provided binding after its last async route
// proof and call owner planner:start synchronously up to its durable starting
// record. It MUST NOT translate to a generic send/command-center start.
// Only the owner's already selected project/chat is supported in this slice.
const {randomUUID,createHash}=require('node:crypto')
const {normalizePlan,evaluatePlan}=require('./orchestrator-plan-29')
const ID=/^[A-Za-z0-9_-]{1,128}$/,GRAPH_ID=/^[A-Za-z0-9._:-]{1,128}$/,HASH=/^[a-f0-9]{64}$/i
const TTL=120000,MAX_PENDING=12,MAX_SPENT=256
const obj=x=>!!x&&typeof x==='object'&&!Array.isArray(x)
const id=x=>typeof x==='string'&&ID.test(x)
const graphId=x=>typeof x==='string'&&GRAPH_ID.test(x)
const hash=x=>typeof x==='string'&&HASH.test(x)
const time=x=>Number.isSafeInteger(x)&&x>0
const fresh=(x,now)=>time(x)&&x<=now&&now-x<TTL
const text=(x,max)=>typeof x==='string'&&x.trim()===x&&x.length>0&&x.length<=max&&!x.includes('\0')
const exact=(x,allowed)=>obj(x)&&Object.keys(x).every(k=>allowed.includes(k))
const sameScope=(a,b)=>a.profileId===b.profileId&&a.projectId===b.projectId&&a.chatId===b.chatId
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex')
const taskKey=p=>JSON.stringify([p.profileId,p.sourceId])
const result=(state,reason,extra={})=>({version:1,state,reason,...extra})
const unmet=()=>result('unavailable','proposal-not-current')
function inspectObservation(observation,ownerProfileId,planId,stepId,now){
 if(!obj(observation)||!time(now))return null
 const {plan:raw,facts,owner,entry,draft,dependencyBindings}=observation
 let plan,decision
 try{
  plan=normalizePlan(raw)
  if(plan.ownerProfileId!==ownerProfileId||plan.id!==planId)return null
  decision=evaluatePlan(raw,{...facts,now})
 }catch{return null}
 const p=decision.proposals.find(x=>x.stepId===stepId)
 if(!p||p.profileId!==ownerProfileId||!id(p.sourceId)||!id(p.projectId)||!id(p.chatId))return null
 if(!obj(owner)||!sameScope(p,owner)||owner.authorized!==true||owner.selected!==true||owner.idle!==true||owner.routeVerified!==true||owner.accountVerified!==true||!id(owner.epoch)||!hash(owner.routeStamp)||!hash(owner.accountStamp)||!hash(owner.contextStamp)||!fresh(owner.checkedAt,now)||!time(owner.expiresAt)||owner.expiresAt<=now||owner.expiresAt>owner.checkedAt+TTL)return null
 const grant=facts.grants?.find(g=>g.stepId===stepId&&g.grantId===p.grantId)
 if(!grant||grant.epoch!==owner.epoch)return null
 if(!obj(entry)||entry.id!==p.sourceId||entry.kind!=='task'||entry.status!=='open'||entry.projectId!==p.projectId||!Number.isSafeInteger(entry.revision)||entry.revision<1||entry.updatedAt!==p.expectedTaskUpdatedAt||!Array.isArray(entry.attempts)||entry.attempts.length!==0)return null
 if(!exact(draft,['profile','projectId','chatId','agent','model','effort','access','prompt','autoClose'])||draft.profile!==p.profileId||draft.projectId!==p.projectId||draft.chatId!==p.chatId||draft.agent!=='codex'||!text(draft.model,128)||!text(draft.effort,64)||draft.access!==p.access||!text(draft.prompt,100000)||typeof draft.autoClose!=='boolean')return null
 // Every transitive completed dependency must have an exact journal-bound
 // receipt descriptor from the trusted owner. A pool status is not a new
 // receipt, and a different receipt at the same task ID invalidates approval.
 const byId=new Map(plan.steps.map(s=>[s.id,s])),deps=new Set()
 function walk(id){for(const dep of byId.get(id).dependsOn){if(!deps.has(dep)){deps.add(dep);walk(dep)}}}
 walk(stepId)
 if(!Array.isArray(dependencyBindings)||dependencyBindings.length!==deps.size)return null
 const bound=new Map()
 for(const b of dependencyBindings){
  const s=byId.get(b?.stepId),v=decision.steps.find(x=>x.stepId===b?.stepId)
  if(!s||!deps.has(s.id)||bound.has(s.id)||!sameScope(s,b)||b.source!==s.task.source||b.sourceId!==s.task.sourceId||v?.state!=='completed'||b.proof!==v.proof||b.verified!==true||!hash(b.receiptStamp)||!fresh(b.checkedAt,now))return null
  bound.set(s.id,[s.id,s.profileId,s.projectId,s.chatId,s.task.source,s.task.sourceId,b.proof,b.receiptStamp])
 }
 const dependencies=[...bound.values()].sort((a,b)=>a[0].localeCompare(b[0],'en'))
 const nativeInput={id:entry.id,revision:entry.revision,profile:draft.profile,projectId:draft.projectId,chatId:draft.chatId,agent:draft.agent,model:draft.model,effort:draft.effort,access:draft.access,prompt:draft.prompt,autoClose:draft.autoClose}
 const binding=digest([plan,p.correlationKey,p.grantId,entry.revision,entry.updatedAt,owner.epoch,owner.routeStamp,owner.accountStamp,owner.contextStamp,dependencies,nativeInput])
 const expiresAt=Math.min(p.expiresAt,owner.expiresAt,...dependencyBindings.map(b=>b.checkedAt+TTL))
 if(expiresAt<=now)return null
 return {p,binding,expiresAt,nativeInput}
}
function validPrepared(native,expected,now){
 if(!obj(native)||!id(native.id)||native.entryId!==expected.id||native.revision!==expected.revision||!time(native.expiresAt)||native.expiresAt<=now)return false
 for(const k of ['profile','projectId','chatId','agent','model','effort','access','prompt','autoClose'])if(native[k]!==expected[k])return false
 return true
}
function recorded(value,p,draft){
 if(!obj(value)||value.id!==p.sourceId||!Array.isArray(value.attempts)||value.attempts.length!==1)return result('review-required','native-attempt-unconfirmed')
 const a=value.attempts[0]
 if(!id(a?.id)||!id(a.turnId)||a.profile!==p.profileId||a.projectId!==p.projectId||a.chatId!==p.chatId||a.agent!==draft.agent||a.model!==draft.model||a.effort!==draft.effort||a.access!==p.access||a.prompt!==draft.prompt||a.autoClose!==draft.autoClose||!['starting','running','result','failed','cancelled','waiting-quota','uncertain'].includes(a.status))return result('review-required','native-attempt-unconfirmed')
 return result(a.status==='uncertain'||a.status==='starting'||a.status==='running'||a.status==='result'&&a.verified!==true?'review-required':'recorded','native-attempt-journal',{attemptId:a.id,attemptStatus:a.status})
}
function createPlanController29({ownerProfileId,observe,confirmNative,prepareNative,startIfCurrent,discardNative,now=Date.now,idFactory=randomUUID}={}){
 if(!id(ownerProfileId)||![observe,confirmNative,prepareNative,startIfCurrent,discardNative,now,idFactory].every(x=>typeof x==='function'))throw Error('Invalid plan controller adapter')
 const pending=new Map(),claimed=new Set(),spent=new Set(),issued=new Set()
 let generation=0
 function prune(t){for(const [k,v] of pending)if(v.expiresAt<=t){pending.delete(k);claimed.delete(v.taskKey)}}
 const scope=(planId,stepId)=>({ownerProfileId,planId,stepId})
 async function read(planId,stepId,g){
  let raw
  try{raw=await observe(scope(planId,stepId))}catch{return null}
  return g===generation?inspectObservation(raw,ownerProfileId,planId,stepId,now()):null
 }
 async function prepare(v){
  if(!exact(v,['planId','stepId'])||!graphId(v.planId)||!graphId(v.stepId))return result('unavailable','invalid-reference')
  const g=generation,x=await read(v.planId,v.stepId,g),t=now()
  prune(t)
  if(!x||g!==generation)return unmet()
  const k=taskKey(x.p)
  if(claimed.has(k)||spent.has(k)||pending.size>=MAX_PENDING||spent.size>=MAX_SPENT||issued.size>=MAX_SPENT*2)return result('unavailable','reference-already-pending-or-used')
  const ref=idFactory()
  if(!id(ref)||issued.has(ref))return result('unavailable','invalid-approval-reference')
  issued.add(ref)
  const expiresAt=Math.min(x.expiresAt,t+TTL)
  pending.set(ref,{planId:v.planId,stepId:v.stepId,taskKey:k,binding:x.binding,expiresAt,g})
  claimed.add(k)
  // No prompt, path, account/route stamp, dependency receipt or grant token.
  return result('approval-required','native-confirmation-required',{approvalRef:ref,planId:x.p.planId,revision:x.p.revision,stepId:x.p.stepId,profileId:x.p.profileId,projectId:x.p.projectId,chatId:x.p.chatId,sourceId:x.p.sourceId,access:x.p.access,expiresAt})
 }
 function cancel(ref){
  if(!id(ref))return false
  const p=pending.get(ref);if(!p)return false
  pending.delete(ref);claimed.delete(p.taskKey);return true
 }
 async function approve(v){
  if(!exact(v,['approvalRef'])||!id(v.approvalRef))return result('unavailable','invalid-reference')
  prune(now())
  const p=pending.get(v.approvalRef)
  if(!p)return result('unavailable','reference-not-pending')
  // Claim once BEFORE any await. The caller cannot inject consent or draft.
  pending.delete(v.approvalRef)
  let nativeId=null,starting=false
  const recheck=async()=>{
   if(p.g!==generation||now()>=p.expiresAt)return null
   const x=await read(p.planId,p.stepId,p.g)
   return x&&x.binding===p.binding&&now()<p.expiresAt?x:null
  }
  try{
   let x=await recheck()
   if(!x)return unmet()
   const confirmed=await confirmNative(Object.freeze({planId:x.p.planId,revision:x.p.revision,stepId:x.p.stepId,profileId:x.p.profileId,projectId:x.p.projectId,chatId:x.p.chatId,sourceId:x.p.sourceId,access:x.p.access,agent:x.nativeInput.agent,model:x.nativeInput.model,effort:x.nativeInput.effort,prompt:x.nativeInput.prompt,autoClose:x.nativeInput.autoClose}))
   if(confirmed!==true)return result('cancelled','native-confirmation-declined')
   x=await recheck();if(!x)return unmet()
   const prepared=await prepareNative({...x.nativeInput})
   if(id(prepared?.id))nativeId=prepared.id
   if(!validPrepared(prepared,x.nativeInput,now()))return result('unavailable','native-prepare-unconfirmed')
   x=await recheck();if(!x||now()>=prepared.expiresAt)return unmet()
   if(spent.has(p.taskKey)||spent.size>=MAX_SPENT)return result('unavailable','previous-attempt-must-be-reviewed')
   // Any exception after crossing this boundary may be after transmission.
   // The existing planner will have written its own starting record first.
   // No retries, even if adapter reports an exception or an incomplete reply.
   spent.add(p.taskKey);starting=true
   const value=await startIfCurrent({proposalId:nativeId,consent:true,binding:p.binding,ownerProfileId,planId:p.planId,stepId:p.stepId,expiresAt:Math.min(p.expiresAt,x.expiresAt,prepared.expiresAt)})
   return recorded(value,x.p,x.nativeInput)
  }catch{return starting?result('review-required','native-start-outcome-uncertain'):result('unavailable','native-preflight-failed')}
  finally{
   if(nativeId&&!starting){try{await discardNative({proposalId:nativeId})}catch{}}
   claimed.delete(p.taskKey)
  }
 }
 function clear(){generation++;for(const p of pending.values())claimed.delete(p.taskKey);pending.clear()}
 return {prepare,approve,cancel,clear}
}
module.exports={createPlanController29,inspectObservation}
