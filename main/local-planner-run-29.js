'use strict'
// Explicit, local one-task runtime adapter for the existing native Planner.
// The owning main supplies immutable scope and actual strict proof callbacks.
// The controller and Planner remain sole authorities for confirmation and
// durable attempt; this builds no scheduler or persistent plan.
const {randomUUID}=require('node:crypto')
const {createPlanController29,inspectObservation}=require('./orchestrator-plan-controller-29')
const {executionProofMatches29}=require('./owner-execution-proof-29')
const ID=/^[A-Za-z0-9_-]{1,128}$/
const HASH=/^[a-f0-9]{64}$/i
const valid=(v,re=ID)=>typeof v==='string'&&re.test(v)
const integer=v=>Number.isSafeInteger(v)&&v>0
const exact=(x,fields)=>!!x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===fields.length&&Object.keys(x).every(k=>fields.includes(k))
const text=(v,max)=>typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=max&&!v.includes('\0')
const fields=['id','revision','profile','projectId','chatId','agent','model','effort','access','prompt','autoClose']
function validLocalRun29(a){
 return exact(a,fields)&&valid(a.id)&&integer(a.revision)&&valid(a.profile)&&valid(a.projectId)&&valid(a.chatId)&&a.agent==='codex'&&text(a.model,128)&&text(a.effort,64)&&['read','write'].includes(a.access)&&text(a.prompt,20000)&&typeof a.autoClose==='boolean'
}
const result=(state,reason)=>({version:1,state,reason})
const sameScope=(a,b)=>a&&b&&a.profileId===b.profileId&&a.epoch===b.epoch&&a.routeStamp===b.routeStamp&&a.contextStamp===b.contextStamp
async function runLocalPlanner29(request,{ownerProfileId,pinnedScope,readFacts,readStrictProof,confirmNative,prepareNative,startNative,discardNative,now=Date.now,id=randomUUID}={}){
 if(!validLocalRun29(request)||request.profile!==ownerProfileId||!pinnedScope||pinnedScope.profileId!==ownerProfileId||!valid(pinnedScope.epoch)||!valid(pinnedScope.routeStamp,HASH)||!valid(pinnedScope.contextStamp,HASH)||
    ![readFacts,readStrictProof,confirmNative,prepareNative,startNative,discardNative,now,id].every(x=>typeof x==='function'))return result('unavailable','invalid-owner-request')
 const a=Object.freeze({...request}),scope=Object.freeze({...pinnedScope}),planId=id(),attemptId=id(),grantId=id(),stepId='selected-task'
 if(![planId,attemptId,grantId].every(v=>valid(v))||new Set([planId,attemptId,grantId]).size!==3)return result('unavailable','invalid-owner-request')
 const plan={version:1,id:planId,revision:a.revision,ownerProfileId,steps:[{id:stepId,intent:'planner-start',profileId:ownerProfileId,projectId:a.projectId,chatId:a.chatId,task:{source:'planner',sourceId:a.id},dependsOn:[],completion:'receipt',access:a.access,attemptId}]}
 let proof=null
 function facts(){
  try{
   const f=readFacts(a)
   if(!f||!sameScope(f.scope,scope)||f.scope.authorized!==true||f.scope.selected!==true||f.scope.idle!==true||f.entry?.id!==a.id||f.entry.revision!==a.revision||f.entry.status!=='open'||f.entry.projectId!==a.projectId||!Array.isArray(f.entry.attempts)||f.entry.attempts.length||f.entry.kind!=='task')return null
   return f
  }catch{return null}
 }
 async function refresh(){
  if(!facts())return false
  let next
  try{next=await readStrictProof(scope)}catch{return false}
  if(!facts()||!executionProofMatches29(next,scope,now(),proof))return false
  proof=next;return true
 }
 function observation(){
  const f=facts(),t=now()
  if(!f||!proof||!executionProofMatches29(proof,scope,t))return null
  return {plan,facts:{authorized:true,ownerProfileId,pools:[{profileId:ownerProfileId,ownerProfileId,readAuthorized:true,capturedAt:t,pool:f.pool}],grants:[{grantId,ownerProfileId,planId,revision:a.revision,stepId,attemptId,profileId:ownerProfileId,projectId:a.projectId,chatId:a.chatId,access:a.access,epoch:scope.epoch,authorized:true,canStart:true,chatAvailable:true,busy:false,checkedAt:proof.checkedAt,expiresAt:proof.expiresAt}],quotas:[{profileId:ownerProfileId,epoch:scope.epoch,capturedAt:t,view:proof.quota}]},
   owner:{...scope,projectId:a.projectId,chatId:a.chatId,authorized:true,selected:true,idle:true,routeVerified:true,accountVerified:true,accountStamp:proof.strictIdentity,checkedAt:proof.checkedAt,expiresAt:proof.expiresAt},entry:f.entry,draft:{profile:a.profile,projectId:a.projectId,chatId:a.chatId,agent:a.agent,model:a.model,effort:a.effort,access:a.access,prompt:a.prompt,autoClose:a.autoClose},dependencyBindings:[]}
 }
 if(!await refresh())return result('unavailable','owner-proof-unavailable')
 const controller=createPlanController29({ownerProfileId,now,observe:async()=>observation(),confirmNative:async v=>{
  if(await confirmNative(v)!==true)return false
  if(!await refresh())throw Error('Owner proof changed after approval')
  return true
 },prepareNative:v=>prepareNative(v,proof,scope),discardNative,
 startIfCurrent:async v=>{
  if(!await refresh())throw Error('Owner proof changed before native start')
  const x=inspectObservation(observation(),ownerProfileId,planId,stepId,now())
  if(!x||x.binding!==v.binding||now()>=v.expiresAt)throw Error('Native start scope changed')
  // No await between the final synchronous read/binding check and owner
  // start adapter. Existing planner:start must journal starting synchronously
  // before the provider, and propagate the branded proof to the actual child.
  return startNative(v,{request:a,proof,scope})
 }})
 try{
  const p=await controller.prepare({planId,stepId})
  if(p.state!=='approval-required')return p
  return await controller.approve({approvalRef:p.approvalRef})
 }finally{controller.clear()}
}
module.exports={runLocalPlanner29,validLocalRun29}
