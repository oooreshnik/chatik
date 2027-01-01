'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {normalizePlan,evaluatePlan}=require('../main/orchestrator-plan-29')
const now=1766200000000
const parent={id:'review',intent:'observe',profileId:'primary',projectId:'pr',chatId:null,task:{source:'workflow',sourceId:'w1'},dependsOn:[],completion:'receipt'}
const child={id:'run',intent:'planner-start',profileId:'peer',projectId:'pr2',chatId:'ch2',task:{source:'planner',sourceId:'p1'},dependsOn:['review'],completion:'receipt',access:'read',attemptId:'attempt-1'}
const graph={version:1,id:'plan',revision:7,ownerProfileId:'primary',steps:[child,parent]}
const receipt={source:'workflow',sourceId:'w1',profileId:'primary',projectId:'pr',chatId:null,status:'completed',recordedStatus:'completed',completionProof:'workflow-receipts',issues:[],updatedAt:now-5000}
const open={source:'planner',sourceId:'p1',profileId:'peer',projectId:'pr2',chatId:null,status:'open',recordedStatus:'open',attemptCount:0,completionProof:null,issues:[],updatedAt:now-1000}
function captured(profileId,row){
 return {profileId,ownerProfileId:'primary',readAuthorized:true,peerConsent:true,capturedAt:now-100,pool:{version:1,profileId,total:1,truncated:false,rows:[row],sources:{[row.source]:{state:'ok'}}}}
}
const grant={grantId:'g1',ownerProfileId:'primary',planId:'plan',revision:7,stepId:'run',attemptId:'attempt-1',profileId:'peer',projectId:'pr2',chatId:'ch2',access:'read',epoch:'epoch-1',authorized:true,canStart:true,chatAvailable:true,busy:false,peerConsent:true,checkedAt:now-100,expiresAt:now+60000}
const quota={profileId:'peer',epoch:'epoch-1',capturedAt:now-100,view:{version:1,profileId:'peer',state:'available',checkedAt:now-200,bucket:'codex',permission:true,windows:[{kind:'primary',remainingPercent:50,resetAt:now+90000,stale:false}]}}
const inputs={now,authorized:true,ownerProfileId:'primary',pools:[captured('primary',receipt),captured('peer',open)],grants:[grant],quotas:[quota]}
const args=(overrides={})=>({...structuredClone(inputs),...overrides})
const step=(x,id='run')=>x.steps.find(s=>s.stepId===id)
const reduce=(x={})=>evaluatePlan(graph,args(x))
function modifyRow(row){return [captured('primary',receipt),captured('peer',row)]}
test('graph validates and orders prerequisites even input order is reversed',()=>assert.deepEqual(normalizePlan(graph).order,['review','run']))
test('rejects cycle and self/unknown dependency',()=>{
 assert.throws(()=>normalizePlan({...graph,steps:[child,{...parent,dependsOn:['run']}]}),/cyclic-plan/)
 for(const deps of [['run'],['missing'],['review','review']])assert.throws(()=>normalizePlan({...graph,steps:[{...child,dependsOn:deps},parent]}))
})
test('rejects duplicate step, task, attempt or executable chat scope',()=>{
 const next={...child,id:'next',task:{source:'planner',sourceId:'p2'},attemptId:'attempt-2',chatId:'ch3'}
 for(const invalid of [{...next,id:'run'},{...next,task:child.task},{...next,attemptId:child.attemptId},{...next,chatId:child.chatId}])assert.throws(()=>normalizePlan({...graph,steps:[...graph.steps,invalid]}))
})
test('no arbitrary commands, paths, prompts or planner start for existing scheduler/workflow',()=>{
 for(const bad of [{...child,prompt:'inline'},{...child,projectId:'../tmp'},{...child,task:{source:'scheduled',sourceId:'s1'}},{...child,access:'admin'},{...child,intent:'observe'},{...child,completion:'human-confirmation'}])assert.throws(()=>normalizePlan({...graph,steps:[bad,parent]}))
})
test('owner denial produces no data or proposal',()=>{
 for(const no of [{authorized:false},{ownerProfileId:'stranger'}]){
  const v=reduce(no);assert.equal(v.available,false);assert.deepEqual(v.steps,[]);assert.deepEqual(v.proposals,[])
 }
})
test('precise fresh facts yield stable native confirmation proposal, no existing launch',()=>{
 const before=JSON.stringify(inputs),v=reduce(),p=v.proposals[0]
 assert.equal(step(v,'review').state,'completed');assert.equal(step(v).state,'proposal-ready')
 assert.equal(p.kind,'prepare-native-planner-start');assert.equal(p.requiresNativeConfirmation,true);assert.equal(p.expectsNoPlannerAttempts,true)
 assert.equal(p.expectedTaskUpdatedAt,open.updatedAt);assert.equal(p.attemptId,child.attemptId);assert.equal(p.revision,7);assert.equal(p.expiresAt,grant.expiresAt)
 assert.equal(reduce().proposals[0].correlationKey,p.correlationKey);assert.equal(JSON.stringify(inputs),before)
 assert(!JSON.stringify(p).includes('remainingPercent'));assert(!JSON.stringify(p).includes('epoch-1'))
})
test('dependency receipt is required; completion proof from another source cannot substitute',()=>{
 for(const row of [{...receipt,status:'active-unverified'},{...receipt,completionProof:'planner-receipt'},{...receipt,completionProof:'user-marked'},{...receipt,issues:['conflict']}]){
  const v=reduce({pools:[captured('primary',row),captured('peer',open)]})
  assert.equal(v.proposals.length,0);assert.equal(step(v).state,'waiting-dependency')
 }
})
test('human confirmation is explicit in observation policy, not implicit provider receipt',()=>{
 const s={...parent,completion:'human-confirmation',chatId:'ch1',task:{source:'goal',sourceId:'g'}}
 const row={...receipt,source:'goal',sourceId:'g',chatId:'ch1',completionProof:'user-confirmed-criteria'}
 const v=evaluatePlan({...graph,steps:[child,s]},args({pools:[captured('primary',row),captured('peer',open)]}))
 assert.equal(step(v,'review').state,'completed');assert.equal(v.proposals.length,1)
})
test('cannot propose from a previous attempt, pending/uncertain run, changed scope or old row',()=>{
 for(const row of [{...open,attemptCount:1,latestAttemptId:'old'},{...open,status:'active-unverified'},{...open,status:'uncertain'},{...open,projectId:'other'},{...open,chatId:'other'},{...open,updatedAt:now+10},{...open,issues:['latest-attempt-failed']}])assert.equal(reduce({pools:modifyRow(row)}).proposals.length,0)
})
test('pool captures must be explicitly permitted, fresh, complete, unambiguous',()=>{
 for(const p of [{...inputs.pools[1],readAuthorized:false},{...inputs.pools[1],peerConsent:false},{...inputs.pools[1],capturedAt:now-120001},{...inputs.pools[1],ownerProfileId:'other'},{...inputs.pools[1],pool:{...inputs.pools[1].pool,truncated:true}},{...inputs.pools[1],pool:{...inputs.pools[1].pool,sources:{planner:{state:'partial'}}}},{...inputs.pools[1],pool:{...inputs.pools[1].pool,total:2,rows:[open,open]}}])assert.equal(reduce({pools:[inputs.pools[0],p]}).proposals.length,0)
 assert.equal(reduce({pools:[...inputs.pools,inputs.pools[1]]}).proposals.length,0)
})
test('grant cannot substitute for authorization, peer consent, exact revision, profile, access, chat or busy state',()=>{
 for(const g of [{...grant,authorized:false},{...grant,peerConsent:false},{...grant,busy:true},{...grant,revision:6},{...grant,attemptId:'other'},{...grant,profileId:'other'},{...grant,access:'write'},{...grant,chatId:'other'},{...grant,projectId:'other'},{...grant,expiresAt:now},{...grant,checkedAt:now-120001}])assert.equal(reduce({grants:[g]}).proposals.length,0)
 assert.equal(reduce({grants:[grant,grant]}).proposals.length,0)
})
test('quota blocks or is unknown when exhausted, stale, unverified, wrong epoch/account scope or ambiguous',()=>{
 for(const q of [{...quota,epoch:'prior'},{...quota,capturedAt:now-120001},{...quota,view:{...quota.view,state:'unverified'}},{...quota,view:{...quota.view,state:'stale'}},{...quota,view:{...quota.view,permission:false}},{...quota,view:{...quota.view,profileId:'other'}},{...quota,view:{...quota.view,windows:[{...quota.view.windows[0],remainingPercent:0}]}},{...quota,view:{...quota.view,windows:[{...quota.view.windows[0],resetAt:now}]}},{...quota,view:{...quota.view,windows:[{...quota.view.windows[0],stale:true}]}}])assert.equal(reduce({quotas:[q]}).proposals.length,0)
 assert.equal(reduce({quotas:[quota,quota]}).proposals.length,0)
})
test('plan revisions produce different correlations; old grants cannot authorize a revised plan',()=>{
 const p={...graph,revision:8}
 assert.equal(evaluatePlan(p,args()).proposals.length,0)
 const v=evaluatePlan(p,args({grants:[{...grant,revision:8}]}))
 assert.equal(v.proposals.length,1);assert.notEqual(v.proposals[0].correlationKey,reduce().proposals[0].correlationKey)
})

test('actual task-pool projection integrates without another journal',()=>{
 const {snapshotTaskPool}=require('../main/task-pool-view')
 const stage=(i)=>({id:'s'+i,chatId:'wc'+i,status:'completed',verified:true,turnId:'t'+i,outputs:[],artifacts:[],summary:'Verified stage'})
 const wf={id:'w1',profile:'primary',projectId:'pr',root:'C:/synthetic/one',title:'Fixture',status:'completed',createdAt:now-6000,updatedAt:now-5000,steps:[stage(1),stage(2)]}
 const t={id:'p1',kind:'task',projectId:'pr2',title:'Fixture task',status:'open',attempts:[],createdAt:now-2000,updatedAt:now-1000}
 const p1={...captured('primary',receipt),pool:snapshotTaskPool({profileId:'primary',workflows:{version:1,profile:'primary',runs:[wf]}})}
 const p2={...captured('peer',open),pool:snapshotTaskPool({profileId:'peer',planner:{version:1,profile:'peer',entries:[t]}})}
 const v=reduce({pools:[p1,p2]})
 assert.equal(v.proposals.length,1);assert.equal(step(v,'review').proof,'workflow-receipts')
 assert(!JSON.stringify(v).includes('C:/synthetic'));assert(!JSON.stringify(v).includes('Fixture task'))
})
test('duplicate owner grant ID across distinct executable steps cannot authorize either',()=>{
 const x={...child,id:'run2',chatId:'ch3',attemptId:'attempt-2',task:{source:'planner',sourceId:'p2'}}
 const g={...grant,stepId:'run2',chatId:'ch3',attemptId:'attempt-2'}
 const rows=[open,{...open,sourceId:'p2'}],p={...captured('peer',open),pool:{...captured('peer',open).pool,total:2,rows}}
 const v=evaluatePlan({...graph,steps:[...graph.steps,x]},args({pools:[inputs.pools[0],p],grants:[grant,g]}))
 assert.equal(v.proposals.length,0);assert.equal(step(v).reason,'owner-grant-unavailable');assert.equal(step(v,'run2').reason,'owner-grant-unavailable')
})
