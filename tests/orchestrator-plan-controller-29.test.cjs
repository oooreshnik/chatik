'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {createPlanController29,inspectObservation}=require('../main/orchestrator-plan-controller-29')
const {createPlanner}=require('../main/planner')
const {snapshotTaskPool}=require('../main/task-pool-view')
function fixture(){
 let time=1766200000000,nativeId=0,refId=0
 const h=c=>c.repeat(64),profile='primary',root='C:/synthetic/root',projectId='project',chatId='chat'
 const calls=[],hooks={},model='synthetic-model',effort='high',prompt='Synthetic reviewed instruction'
 let store={version:1,profile,entries:[{id:'task',kind:'task',title:'Synthetic task',body:'Body',projectId,status:'open',revision:1,createdAt:time-2000,updatedAt:time-1000,attempts:[],completion:null}],events:[]}
 const stage=i=>({id:'s'+i,chatId:'other-'+i,status:'completed',verified:true,turnId:'t'+i,outputs:[],artifacts:[],summary:'Verified stage'})
 const wf={id:'workflow',profile,projectId,root,status:'completed',createdAt:time-6000,updatedAt:time-5000,steps:[stage(1),stage(2)]}
 const plan={version:1,id:'plan',revision:1,ownerProfileId:profile,steps:[
  {id:'dependency',intent:'observe',profileId:profile,projectId,chatId:null,task:{source:'workflow',sourceId:'workflow'},dependsOn:[],completion:'receipt'},
  {id:'run',intent:'planner-start',profileId:profile,projectId,chatId,task:{source:'planner',sourceId:'task'},dependsOn:['dependency'],completion:'receipt',access:'read',attemptId:'planned-attempt'}]}
 const owner={profileId:profile,projectId,chatId,authorized:true,selected:true,idle:true,routeVerified:true,accountVerified:true,epoch:'epoch-1',routeStamp:h('a'),accountStamp:h('b'),contextStamp:h('c')}
 const draft={profile,projectId,chatId,agent:'codex',model,effort,access:'read',prompt,autoClose:false}
 const dependency={stepId:'dependency',profileId:profile,projectId,chatId:null,source:'workflow',sourceId:'workflow',proof:'workflow-receipts',verified:true,receiptStamp:h('d')}
 const grant={grantId:'grant',ownerProfileId:profile,planId:'plan',revision:1,stepId:'run',attemptId:'planned-attempt',profileId:profile,projectId,chatId,access:'read',epoch:'epoch-1',authorized:true,canStart:true,chatAvailable:true,busy:false}
 const q={version:1,profileId:profile,bucket:'codex',permission:true,state:'available',windows:[{kind:'primary',remainingPercent:15,stale:false}]}
 const now=()=>time
 const observation=()=>{
  const pool=snapshotTaskPool({profileId:profile,planner:store,workflows:{version:1,profile,runs:[wf]}})
  return structuredClone({plan,facts:{authorized:true,ownerProfileId:profile,pools:[{profileId:profile,ownerProfileId:profile,readAuthorized:true,capturedAt:time,pool}],grants:[{...grant,checkedAt:time,expiresAt:time+60000}],quotas:[{profileId:profile,epoch:owner.epoch,capturedAt:time,view:{...q,checkedAt:time,windows:q.windows.map(w=>({...w,resetAt:time+90000}))}}]},owner:{...owner,checkedAt:time,expiresAt:time+60000},entry:store.entries[0],draft,dependencyBindings:[{...dependency,checkedAt:time}]})
 }
 const planner=createPlanner({profile,read:()=>store,write:s=>{store=s},scope:ref=>({profile,projectId:ref.projectId,projectActive:true,projectSelected:owner.selected,chatId:ref.chatId,chatAvailable:true,agent:ref.agent,model:ref.model,effort:ref.effort,access:ref.access,root,stamp:owner.contextStamp,authorized:owner.authorized,busy:!owner.idle}),now,id:()=> 'native-'+(++nativeId),dispatch:async ref=>{
  calls.push('provider')
  assert.equal(store.entries[0].attempts[0].status,'starting')
  ref.onStarted()
  if(hooks.provider)await hooks.provider()
  return {turnId:ref.turnId,chatId,projectId,profile,verified:true,status:'completed',summary:'Synthetic result'}
 }})
 const make=(overrides={})=>createPlanController29({ownerProfileId:profile,now,idFactory:()=> 'ref-'+(++refId),
  observe:async v=>{calls.push('observe');return hooks.observe?hooks.observe(v):observation()},
  confirmNative:async v=>{calls.push('confirm');assert.equal(v.prompt,draft.prompt);return hooks.confirm?hooks.confirm(v):true},
  prepareNative:async v=>{calls.push('native-prepare');const p=await planner.handle('planner:prepare',v);return hooks.prepare?hooks.prepare(p):p},
  discardNative:async v=>{calls.push('native-discard');return planner.handle('planner:discard-proposal',v)},
  startIfCurrent:async v=>{calls.push('native-start');if(hooks.beforeStart)await hooks.beforeStart(v);const x=inspectObservation(observation(),profile,v.planId,v.stepId,now());if(!x||x.binding!==v.binding||now()>=v.expiresAt)throw Error('atomic binding rejected');const out=await planner.handle('planner:start',{proposalId:v.proposalId,consent:v.consent});if(hooks.afterStart)await hooks.afterStart(out);return out},
  ...overrides})
 return {make,plan,owner,draft,dependency,wf,grant,q,calls,hooks,observation,now,advance:ms=>{time+=ms},entry:()=>store.entries[0]}
}
const create=c=>c.prepare({planId:'plan',stepId:'run'})
const approve=(c,p)=>c.approve({approvalRef:p.approvalRef})
const effects=f=>f.calls.filter(x=>['native-prepare','native-start','provider','native-discard'].includes(x))
test('prepare only creates a safe approval reference; no native proposal, prompt or route exposed',async()=>{
 const f=fixture(),c=f.make(),p=await create(c)
 assert.equal(p.state,'approval-required');assert.equal(p.profileId,'primary');assert.deepEqual(effects(f),[])
 const s=JSON.stringify(p);for(const privateValue of [f.draft.prompt,f.owner.routeStamp,f.owner.accountStamp,f.dependency.receiptStamp,'C:/synthetic/root','grant'])assert(!s.includes(privateValue))
})
test('actual native planner lifecycle commits starting before dispatch and returns real attempt, not plan correlation',async()=>{
 const f=fixture(),c=f.make(),p=await create(c),r=await approve(c,p)
 assert.equal(r.state,'recorded');assert.equal(r.attemptStatus,'result');assert.equal(f.entry().attempts.length,1);assert.equal(r.attemptId,f.entry().attempts[0].id);assert.notEqual(r.attemptId,'planned-attempt')
 assert.deepEqual(effects(f),['native-prepare','native-start','provider']);assert.equal(f.entry().status,'open')
 assert(!JSON.stringify(r).includes(f.draft.prompt))
})
test('explicit decline prevents native prepare or start',async()=>{
 const f=fixture(),c=f.make();f.hooks.confirm=()=>false
 assert.equal((await approve(c,await create(c))).state,'cancelled');assert.deepEqual(effects(f),[]);assert.equal(f.entry().attempts.length,0)
})
test('changes to route, account, grant, prompt, planner revision or dependency receipt during dialog invalidate approval',async()=>{
 const changes=[f=>f.owner.routeStamp='e'.repeat(64),f=>f.owner.accountStamp='e'.repeat(64),f=>f.owner.contextStamp='e'.repeat(64),f=>f.draft.prompt='Different prompt',f=>f.entry().revision++,f=>f.dependency.receiptStamp='e'.repeat(64),f=>f.grant.canStart=false,f=>f.q.permission=false,f=>f.plan.revision++]
 for(const change of changes){
  const f=fixture(),c=f.make();f.hooks.confirm=()=>{change(f);return true}
  assert.equal((await approve(c,await create(c))).state,'unavailable');assert.deepEqual(effects(f),[])
 }
})
test('missing or wrong dependency receipt and unverified owner scope fail closed',async()=>{
 const cases=[o=>o.dependencyBindings=[],o=>o.dependencyBindings[0].verified=false,o=>o.dependencyBindings[0].proof='planner-receipt',o=>o.owner.accountVerified=false,o=>o.owner.routeVerified=false,o=>o.owner.selected=false,o=>o.owner.epoch='different',o=>o.entry.updatedAt++]
 for(const alter of cases){const f=fixture(),c=f.make();f.hooks.observe=()=>{const o=f.observation();alter(o);return o};assert.equal((await create(c)).state,'unavailable');assert.deepEqual(effects(f),[])}
})
test('wrong native prepare response or changed account after prepare is discarded, never started',async()=>{
 for(const bad of [f=>p=>({...p,prompt:'wrong'}),f=>p=>{f.owner.accountStamp='e'.repeat(64);return p}]){
  const f=fixture(),c=f.make();f.hooks.prepare=bad(f)
  assert.equal((await approve(c,await create(c))).state,'unavailable');assert.deepEqual(effects(f),['native-prepare','native-discard']);assert.equal(f.entry().attempts.length,0)
 }
})
test('parallel approvals and repeated prepare cannot duplicate native start',async()=>{
 const f=fixture(),c=f.make(),refs=await Promise.all([create(c),create(c)]);assert.equal(refs.filter(p=>p.state==='approval-required').length,1)
 const p=refs.find(p=>p.approvalRef),r=await Promise.all([approve(c,p),approve(c,p)])
 assert.equal(r.filter(x=>x.state==='recorded').length,1);assert.equal(effects(f).filter(x=>x==='provider').length,1);assert.equal((await create(c)).state,'unavailable')
})
test('adapter final atomic guard prevents late scope change; outcome conservative, no automatic retry',async()=>{
 const f=fixture(),c=f.make();f.hooks.beforeStart=()=>{f.owner.routeStamp='e'.repeat(64)}
 const r=await approve(c,await create(c))
 assert.equal(r.state,'review-required');assert.equal(effects(f).filter(x=>x==='provider').length,0);assert.equal((await create(c)).state,'unavailable')
})
test('native planner throw after transmission leaves uncertain durable attempt, blocks even new controller',async()=>{
 const f=fixture(),c=f.make();f.hooks.provider=()=>{throw Error('transmission unknown')}
 const r=await approve(c,await create(c))
 assert.equal(r.state,'review-required');assert.equal(f.entry().attempts[0].status,'uncertain');assert.equal((await create(f.make())).state,'unavailable');assert.equal(effects(f).filter(x=>x==='provider').length,1)
})
test('lost reply after durable result never triggers another provider call',async()=>{
 const f=fixture(),c=f.make();f.hooks.afterStart=()=>{throw Error('lost reply')}
 const r=await approve(c,await create(c))
 assert.equal(r.state,'review-required');assert.equal(f.entry().attempts[0].status,'result');assert.equal((await create(f.make())).state,'unavailable');assert.equal(effects(f).filter(x=>x==='provider').length,1)
})
test('cancel, expiry and clear during confirmation invalidate reference',async()=>{
 const f=fixture(),c=f.make(),p=await create(c);assert(c.cancel(p.approvalRef));assert.equal((await approve(c,p)).state,'unavailable')
 const q=await create(c);f.advance(60001);assert.equal((await approve(c,q)).state,'unavailable')
 const r=await create(c);f.hooks.confirm=()=>{c.clear();return true};assert.equal((await approve(c,r)).state,'unavailable');assert.deepEqual(effects(f),[])
})
test('renderer-style caller cannot inject consent, prompt, project, native proposal ID or reuse old token',async()=>{
 const f=fixture(),c=f.make({idFactory:()=> 'same-ref'}),p=await create(c)
 for(const extra of [{consent:true},{prompt:'injected'},{projectId:'other'},{proposalId:'native-other'}])assert.equal((await c.approve({approvalRef:p.approvalRef,...extra})).state,'unavailable')
 assert(c.cancel(p.approvalRef));assert.equal((await create(c)).state,'unavailable');assert.equal((await approve(c,p)).state,'unavailable');assert.deepEqual(effects(f),[])
})
test('peer candidates are not executed through this local owner controller',async()=>{
 const f=fixture(),c=f.make();f.hooks.observe=()=>{const o=f.observation();o.plan.steps[1].profileId='peer';o.facts.grants[0].profileId='peer';o.facts.grants[0].peerConsent=true;o.facts.pools.push({...o.facts.pools[0],profileId:'peer',peerConsent:true,pool:{...o.facts.pools[0].pool,profileId:'peer',rows:o.facts.pools[0].pool.rows.map(r=>({...r,profileId:'peer'}))}});o.facts.quotas=[{...o.facts.quotas[0],profileId:'peer',view:{...o.facts.quotas[0].view,profileId:'peer'}}];return o}
 assert.equal((await create(c)).state,'unavailable');assert.deepEqual(effects(f),[])
})
test('expired or invalid action reference is harmless after a controller restart',async()=>{
 const f=fixture(),p=await create(f.make());assert.equal((await approve(f.make(),p)).state,'unavailable');assert.deepEqual(effects(f),[])
})
