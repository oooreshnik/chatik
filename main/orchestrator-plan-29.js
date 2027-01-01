'use strict'
// A pure, main-owned decision graph over existing task-pool projections.
// No new journal, scheduler, lease, provider calls, dispatch, or IPC.
// The attempt ID below is a proposed attempt correlation ID, not a planner
// execution receipt. A native confirmed start must allocate its own real ID.
const ID=/^[A-Za-z0-9._:-]{1,128}$/
const SOURCE_ID=/^[A-Za-z0-9._:-]{1,256}$/
const SOURCES=new Set(['planner','scheduled','recovery','goal','workflow'])
const PROOFS={planner:'planner-receipt',recovery:'recovery-ledger',scheduled:'recovery-ledger',workflow:'workflow-receipts'}
const HUMAN={planner:'user-marked',goal:'user-confirmed-criteria'}
const FRESH=120000
const valid=v=>typeof v==='string'&&ID.test(v)
const integer=v=>Number.isSafeInteger(v)&&v>=0
const time=v=>integer(v)&&v>0
const object=v=>!!v&&typeof v==='object'&&!Array.isArray(v)
const exact=(x,fields)=>object(x)&&Object.keys(x).every(k=>fields.includes(k))
const same=(a,b)=>a.profileId===b.profileId&&a.projectId===b.projectId&&a.chatId===b.chatId
const key=(...v)=>JSON.stringify(v)
const fresh=(v,now)=>time(v)&&v<=now&&now-v<FRESH
const need=(ok,code)=>{if(!ok)throw Error(code)}
function normalizePlan(raw){
 need(exact(raw,['version','id','revision','ownerProfileId','steps'])&&raw.version===1&&valid(raw.id)&&integer(raw.revision)&&raw.revision>0&&valid(raw.ownerProfileId),'invalid-plan')
 need(Array.isArray(raw.steps)&&raw.steps.length>0&&raw.steps.length<=24,'invalid-steps')
 const ids=new Map(),refs=new Set(),attempts=new Set(),chats=new Set(),steps=[]
 for(const x of raw.steps){
  need(exact(x,['id','intent','profileId','projectId','chatId','task','dependsOn','completion','access','attemptId']),'invalid-step')
  need(valid(x.id)&&!ids.has(x.id)&&valid(x.profileId)&&valid(x.projectId),'invalid-step-scope')
  need(exact(x.task,['source','sourceId'])&&SOURCES.has(x.task.source)&&typeof x.task.sourceId==='string'&&SOURCE_ID.test(x.task.sourceId),'invalid-task-reference')
  need(!refs.has(key(x.profileId,x.task.source,x.task.sourceId)),'duplicate-task')
  refs.add(key(x.profileId,x.task.source,x.task.sourceId))
  need(['observe','planner-start'].includes(x.intent),'invalid-intent')
  need(valid(x.chatId)||x.intent==='observe'&&x.task.source==='workflow'&&x.chatId===null,'invalid-chat-scope')
  need(Array.isArray(x.dependsOn)&&x.dependsOn.length<=12&&x.dependsOn.every(valid)&&new Set(x.dependsOn).size===x.dependsOn.length,'invalid-dependencies')
  need(['receipt','human-confirmation'].includes(x.completion),'invalid-completion-policy')
  if(x.intent==='planner-start'){
   need(x.task.source==='planner'&&x.completion==='receipt'&&['read','write'].includes(x.access)&&valid(x.attemptId)&&!attempts.has(x.attemptId),'invalid-executable-step')
   const chat=key(x.profileId,x.projectId,x.chatId)
   need(!chats.has(chat),'duplicate-executable-chat')
   attempts.add(x.attemptId);chats.add(chat)
  }else need(x.access===undefined&&x.attemptId===undefined,'observe-is-not-executable')
  const s={id:x.id,intent:x.intent,profileId:x.profileId,projectId:x.projectId,chatId:x.chatId,task:{source:x.task.source,sourceId:x.task.sourceId},dependsOn:[...x.dependsOn],completion:x.completion,...(x.intent==='planner-start'?{access:x.access,attemptId:x.attemptId}:{})}
  ids.set(s.id,s);steps.push(s)
 }
 for(const s of steps)need(s.dependsOn.every(id=>id!==s.id&&ids.has(id)),'unknown-or-self-dependency')
 const seen=new Set(),active=new Set(),order=[]
 function visit(s){
  if(seen.has(s.id))return
  need(!active.has(s.id),'cyclic-plan')
  active.add(s.id);for(const d of s.dependsOn)visit(ids.get(d));active.delete(s.id);seen.add(s.id);order.push(s.id)
 }
 for(const s of steps)visit(s)
 return {version:1,id:raw.id,revision:raw.revision,ownerProfileId:raw.ownerProfileId,steps,order}
}
function indexUnique(items,id,max){
 if(!Array.isArray(items)||items.length>max)return new Map()
 const out=new Map(),duplicates=new Set()
 for(const x of items){const k=id(x);if(k===null)continue;if(out.has(k)){duplicates.add(k);continue}out.set(k,x)}
 for(const k of duplicates)out.delete(k)
 return out
}
function rowFor(s,plan,capture,now){
 if(!capture||capture.ownerProfileId!==plan.ownerProfileId||capture.readAuthorized!==true||s.profileId!==plan.ownerProfileId&&capture.peerConsent!==true||!fresh(capture.capturedAt,now))return {problem:'pool-unavailable'}
 const p=capture.pool
 if(!object(p)||p.version!==1||p.profileId!==s.profileId||p.truncated!==false||!Array.isArray(p.rows)||p.rows.length>100||p.total!==p.rows.length)return {problem:'pool-incomplete'}
 if(p.sources?.[s.task.source]?.state!=='ok')return {problem:'source-unavailable'}
 const matches=p.rows.filter(r=>r?.source===s.task.source&&r.sourceId===s.task.sourceId)
 if(matches.length!==1)return {problem:matches.length?'ambiguous-task':'task-unavailable'}
 const r=matches[0]
 if(r.profileId!==s.profileId||r.projectId!==s.projectId)return {problem:'task-scope-changed'}
 // A new local planner entry can have no chat until the first execution.
 // Its explicit target must still be bound by the exact owner grant below.
 const unbound=s.intent==='planner-start'&&r.source==='planner'&&r.status==='open'&&r.chatId===null&&r.attemptCount===0&&r.latestAttemptId===undefined
 if(!unbound&&r.chatId!==s.chatId)return {problem:'task-scope-changed'}
 if(!Array.isArray(r.issues)||r.issues.length)return {problem:'task-needs-review'}
 return {row:r,unbound}
}
function grantFor(s,plan,g,now){
 if(!g||g.ownerProfileId!==plan.ownerProfileId||g.planId!==plan.id||g.revision!==plan.revision||g.stepId!==s.id||g.attemptId!==s.attemptId||!same(s,g)||g.access!==s.access||!valid(g.grantId)||!valid(g.epoch))return null
 if(g.authorized!==true||g.canStart!==true||g.chatAvailable!==true||g.busy!==false||!fresh(g.checkedAt,now)||!time(g.expiresAt)||g.expiresAt<=now||g.expiresAt>g.checkedAt+FRESH)return null
 // A peer grant is permission to prepare a proposal only. The native
 // receiver consent is rechecked later; no remote profile is switched.
 if(s.profileId!==plan.ownerProfileId&&g.peerConsent!==true)return null
 return g
}
function quotaFor(s,g,q,now){
 if(!q||q.profileId!==s.profileId||q.epoch!==g.epoch||!fresh(q.capturedAt,now))return {reason:'quota-unknown'}
 const v=q.view
 if(!object(v)||v.version!==1||v.profileId!==s.profileId||!fresh(v.checkedAt,now)||v.checkedAt>q.capturedAt||!['codex','legacy'].includes(v.bucket))return {reason:'quota-unknown'}
 if(v.state==='blocked'||v.permission===false)return {reason:'quota-blocked'}
 if(v.state!=='available'||v.permission!==true||!Array.isArray(v.windows)||v.windows.length<1||v.windows.length>4)return {reason:'quota-unknown'}
 const kinds=new Set()
 for(const w of v.windows){
  if(!['primary','secondary'].includes(w?.kind)||kinds.has(w.kind)||w.stale!==false||!Number.isFinite(w.remainingPercent)||w.remainingPercent<0||w.remainingPercent>100||!time(w.resetAt)||w.resetAt<=now)return {reason:'quota-unknown'}
  if(w.remainingPercent===0)return {reason:'quota-blocked'}
  kinds.add(w.kind)
 }
 return {expiresAt:Math.min(v.checkedAt+FRESH,q.capturedAt+FRESH,...v.windows.map(w=>w.resetAt))}
}
// Inputs are main-process observations. Never supply raw renderer/agent
// messages as owner grants. Every dispatch must re-resolve all scope/receipt
// facts and run existing native confirmation/admission, not trust this DTO.
function evaluatePlan(raw,{now,authorized=false,ownerProfileId,pools,grants,quotas}={}){
 const plan=normalizePlan(raw)
 need(time(now),'invalid-observation-time')
 if(authorized!==true||ownerProfileId!==plan.ownerProfileId)return {version:1,available:false,steps:[],proposals:[]}
 const ps=indexUnique(pools,p=>valid(p?.profileId)?p.profileId:null,6)
 const gs=indexUnique(grants,g=>valid(g?.stepId)?g.stepId:null,24)
 const grantIds=indexUnique(grants,g=>valid(g?.grantId)?g.grantId:null,24)
 for(const [step,g] of gs)if(grantIds.get(g.grantId)!==g)gs.delete(step)
 const qs=indexUnique(quotas,q=>valid(q?.profileId)?q.profileId:null,6)
 const byId=new Map(plan.steps.map(s=>[s.id,s])),result=new Map(),proposals=[]
 for(const id of plan.order){
  const s=byId.get(id)
  const base={stepId:s.id,profileId:s.profileId,projectId:s.projectId,chatId:s.chatId,source:s.task.source,sourceId:s.task.sourceId}
  const out=(state,reason,extra={})=>result.set(id,{...base,state,reason,...extra})
  const observed=rowFor(s,plan,ps.get(s.profileId),now)
  if(observed.problem){out('blocked',observed.problem);continue}
  const r=observed.row
  const unmet=s.dependsOn.filter(d=>result.get(d)?.state!=='completed')
  if(unmet.length){out('waiting-dependency',r.status==='completed'?'record-complete-prerequisites-unconfirmed':'prerequisites-incomplete',{unmet});continue}
  if(r.status==='completed'){
   const allowed=(s.completion==='receipt'?PROOFS:HUMAN)[r.source]
   if(allowed&&allowed===r.completionProof){out('completed','recorded-completion',{proof:r.completionProof});continue}
   out('blocked','completion-proof-insufficient');continue
  }
  if(s.intent==='observe'){out('observing','existing-owner-not-complete');continue}
  if(r.status!=='open'||r.recordedStatus!=='open'||r.attemptCount!==0||r.latestAttemptId!==undefined||!time(r.updatedAt)||r.updatedAt>ps.get(s.profileId).capturedAt){out('blocked','existing-attempt-or-state');continue}
  const g=grantFor(s,plan,gs.get(s.id),now)
  if(!g){out('blocked','owner-grant-unavailable');continue}
  const q=quotaFor(s,g,qs.get(s.profileId),now)
  if(q.reason){out('blocked',q.reason);continue}
  const cap=ps.get(s.profileId)
  const expiresAt=Math.min(g.expiresAt,g.checkedAt+FRESH,q.expiresAt,cap.capturedAt+FRESH)
  if(expiresAt<=now){out('blocked','proposal-expired');continue}
  // Stable correlation key across equal plan revisions and observations.
  // Never claim idempotency of provider effects or call this a start receipt.
  const proposal={kind:'prepare-native-planner-start',planId:plan.id,revision:plan.revision,stepId:s.id,attemptId:s.attemptId,profileId:s.profileId,projectId:s.projectId,chatId:s.chatId,sourceId:s.task.sourceId,access:s.access,grantId:g.grantId,correlationKey:key(plan.ownerProfileId,plan.id,plan.revision,s.id,s.attemptId,s.profileId,s.projectId,s.chatId,s.task.sourceId,s.access),expectsNoPlannerAttempts:true,expectedTaskUpdatedAt:r.updatedAt,dependsOn:[...s.dependsOn],requiresNativeConfirmation:true,expiresAt}
  proposals.push(proposal);out('proposal-ready','native-confirmation-required')
 }
 return {version:1,available:true,planId:plan.id,revision:plan.revision,observedAt:now,steps:plan.steps.map(s=>result.get(s.id)),proposals}
}
module.exports={normalizePlan,evaluatePlan}
