'use strict'
// Local Planner preview: explicitly not an owner execution grant or a start
// path. Existing native Planner controls remain independent and unchanged.
const {evaluatePlan}=require('./orchestrator-plan-29')
const ID=/^[A-Za-z0-9_-]{1,128}$/
const FRESH=120000
const valid=v=>typeof v==='string'&&ID.test(v)
const integer=v=>Number.isSafeInteger(v)&&v>0
const text=(v,max)=>typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=max&&!/[\x00-\x1f\x7f]/.test(v)
const object=v=>!!v&&typeof v==='object'&&!Array.isArray(v)
const fresh=(v,now)=>integer(v)&&v<=now&&now-v<FRESH
const fields=['id','revision','profile','projectId','chatId','agent','model','effort','access']
function validRequest(a){
 return object(a)&&Object.keys(a).length===fields.length&&Object.keys(a).every(k=>fields.includes(k))&&valid(a.id)&&integer(a.revision)&&valid(a.profile)&&valid(a.projectId)&&valid(a.chatId)&&valid(a.agent)&&text(a.model,128)&&text(a.effort,64)&&['read','write'].includes(a.access)
}
const launch=()=>({available:false,reason:'owner-account-route-grant-not-bound'})
function result(state,reason,extras={}){return {version:1,state,reason,launch:launch(),...extras}}
function quotaState(q,profileId,now){
 if(!object(q)||q.version!==1||q.profileId!==profileId||!integer(q.checkedAt))return {state:'unknown',checkedAt:null}
 if(q.checkedAt>now)return {state:'unknown',checkedAt:null}
 const checkedAt=q.checkedAt
 if(!fresh(checkedAt,now)||q.state==='stale')return {state:'stale',checkedAt}
 if(q.state==='unverified')return {state:'unverified',checkedAt}
 if(Array.isArray(q.windows)&&q.windows.some(w=>w?.stale===true||integer(w?.resetAt)&&w.resetAt<=now))return {state:'stale',checkedAt}
 if(q.state==='blocked'||q.permission===false)return {state:'blocked',checkedAt}
 if(q.state!=='available'||q.permission!==true||!Array.isArray(q.windows)||q.windows.length<1||q.windows.length>2)return {state:'unknown',checkedAt}
 if(q.windows.some(w=>!['primary','secondary'].includes(w?.kind)||w.stale!==false||!Number.isInteger(w.remainingPercent)||w.remainingPercent<0||w.remainingPercent>100||!integer(w.resetAt)))return {state:'unknown',checkedAt}
 if(new Set(q.windows.map(w=>w.kind)).size!==q.windows.length)return {state:'unknown',checkedAt}
 if(q.windows.some(w=>w.remainingPercent===0))return {state:'blocked',checkedAt}
 return {state:'available-display-only',checkedAt}
}
// The adapter exposes synchronous reads of already existing observations only.
// No init, migration, route verification, RPC, grant issuance, prompt, or
// native planner lifecycle call is performed when preview is opened.
function previewLocalPlanner(request,{authorized,profileId,readEntry,readScope,readPool,readQuota,now=Date.now}={}){
 if(!validRequest(request))return result('unavailable','invalid-request')
 if(typeof authorized!=='function'||typeof profileId!=='function'||![readEntry,readScope,readPool,readQuota,now].every(v=>typeof v==='function'))return result('unavailable','preview-adapter-unavailable')
 try{
  if(authorized()!==true)return result('unavailable','owner-scope-unavailable')
  const profile=profileId()
  if(profile!==request.profile||!valid(profile))return result('unavailable','owner-profile-mismatch')
  const at=now()
  if(!integer(at))return result('unavailable','preview-adapter-unavailable')
  const e=readEntry(request.id)
  if(!e||e.id!==request.id||e.revision!==request.revision||e.kind!=='task'||e.status!=='open'||!integer(e.updatedAt)||e.updatedAt>at||!integer(e.revision))return result('blocked','task-changed')
  if(e.projectId===null)return result('blocked','task-project-unbound')
  if(e.projectId!==request.projectId)return result('blocked','task-project-mismatch')
  const base={taskId:e.id,revision:e.revision,profileId:profile,projectId:request.projectId,chatId:request.chatId,observedAt:at}
  const scope=readScope(request)
  if(!scope||scope.profileId!==profile||scope.projectId!==request.projectId||scope.chatId!==request.chatId)return result('blocked','scope-unavailable',base)
  if(scope.projectActive!==true||scope.projectSelected!==true)return result('blocked','project-not-selected',base)
  if(scope.chatAvailable!==true)return result('blocked','chat-unavailable',base)
  if(scope.actualAccess!==request.access)return result('blocked','access-mismatch',base)
  if(request.agent!=='codex'||scope.nativeCodex!==true)return result('blocked','agent-not-supported',base)
  if(scope.modelKnown!==true)return result('blocked','model-unverified',base)
  if(scope.busy!==false)return result('blocked','owner-busy',base)
  let q
  try{q=quotaState(readQuota(),profile,at)}catch{q={state:'unknown',checkedAt:null}}
  const pool=readPool()
  const plan={version:1,id:'local-preview',revision:e.revision,ownerProfileId:profile,steps:[{id:'selected-task',intent:'planner-start',profileId:profile,projectId:request.projectId,chatId:request.chatId,task:{source:'planner',sourceId:e.id},dependsOn:[],completion:'receipt',access:request.access,attemptId:'unissued-preview'}]}
  const decision=evaluatePlan(plan,{now:at,authorized:true,ownerProfileId:profile,pools:[{profileId:profile,ownerProfileId:profile,readAuthorized:true,capturedAt:at,pool}],grants:[],quotas:[]})
  const step=decision.steps[0]
  // Empty grants are intentional. Display quota cannot authorize a draft,
  // and a one-step preview does not create/persist a graph or token.
  if(decision.proposals.length||!step)return result('unavailable','preview-adapter-unavailable')
  const extras={...base,quota:q,graph:{state:step.state,reason:step.reason},proposalCount:0}
  if(step.reason!=='owner-grant-unavailable')return result('blocked','graph-not-eligible',extras)
  if(q.state!=='available-display-only')return result('blocked','quota-not-current',extras)
  return result('preview-only','preview-observations-ready',extras)
 }catch{return result('unavailable','preview-adapter-unavailable')}
}
module.exports={previewLocalPlanner,quotaState,validRequest}
