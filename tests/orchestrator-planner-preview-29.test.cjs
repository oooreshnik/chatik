'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm')
const {createRequire}=require('node:module')
const {previewLocalPlanner,quotaState}=require('../main/orchestrator-planner-preview-29')
const {snapshotTaskPool}=require('../main/task-pool-view')
const now=1766200000000
const profile='primary',projectId='project',chatId='chat',root='C:/synthetic/root'
const entry={id:'task',kind:'task',status:'open',projectId,title:'Private title',body:'Private prompt',revision:1,createdAt:now-2000,updatedAt:now-1000,attempts:[]}
const request={id:'task',revision:1,profile,projectId,chatId,agent:'codex',model:'synthetic-model',effort:'high',access:'read'}
const ready={profileId:profile,projectId,chatId,projectActive:true,projectSelected:true,chatAvailable:true,actualAccess:'read',nativeCodex:true,modelKnown:true,busy:false}
const q={version:1,profileId:profile,state:'available',checkedAt:now-1000,permission:true,bucket:'codex',windows:[{kind:'primary',remainingPercent:50,resetAt:now+60000,stale:false}]}
const pool=e=>snapshotTaskPool({profileId:profile,planner:{version:1,profile,entries:[e]}})
const callbacks=(extra={})=>({authorized:()=>true,profileId:()=>profile,readEntry:()=>entry,readScope:()=>ready,readPool:()=>pool(entry),readQuota:()=>q,now:()=>now,...extra})
const run=(extra={},a=request)=>previewLocalPlanner(a,callbacks(extra))
test('read-only graph preview uses real task pool, never grants or creates approval reference',()=>{
 const v=run()
 assert.equal(v.state,'preview-only');assert.equal(v.graph.reason,'owner-grant-unavailable');assert.equal(v.proposalCount,0);assert.equal(v.quota.state,'available-display-only')
 assert.deepEqual(v.launch,{available:false,reason:'owner-account-route-grant-not-bound'})
 const s=JSON.stringify(v);assert(!s.includes('Private title'));assert(!s.includes('Private prompt'));assert(!s.includes('approvalRef'));assert(!s.includes('remainingPercent'))
})
test('malformed or unauthorized references never read entries, scope, quota or pool',()=>{
 const forbidden=()=>{throw Error('unexpected read')}
 const base={readEntry:forbidden,readScope:forbidden,readPool:forbidden,readQuota:forbidden}
 assert.equal(run({...base,authorized:()=>false}).reason,'owner-scope-unavailable')
 assert.equal(run({...base,profileId:()=> 'other'}).reason,'owner-profile-mismatch')
 for(const extra of [{prompt:'injected'},{consent:true},{attemptId:'injected'},{path:'C:/private'},{agent:''}])assert.equal(run(base,{...request,...extra}).reason,'invalid-request')
})
test('task revision, unbound project, other project and previous attempts block graph',()=>{
 for(const [e,expected] of [[{...entry,revision:2},'task-changed'],[{...entry,projectId:null},'task-project-unbound'],[{...entry,projectId:'other'},'task-project-mismatch']])assert.equal(run({readEntry:()=>e}).reason,expected)
 const e={...entry,attempts:[{id:'a',profile,projectId,chatId,root,turnId:'t',status:'uncertain'}]}
 const v=run({readEntry:()=>e,readPool:()=>pool(e)});assert.equal(v.state,'blocked');assert.equal(v.reason,'graph-not-eligible')
})
test('selected scope, chat, access, Codex model, and owner idle are explicit checks',()=>{
 for(const [state,reason] of [[{projectSelected:false},'project-not-selected'],[{chatAvailable:false},'chat-unavailable'],[{actualAccess:'write'},'access-mismatch'],[{nativeCodex:false},'agent-not-supported'],[{modelKnown:false},'model-unverified'],[{busy:true},'owner-busy'],[{profileId:'peer'},'scope-unavailable']])assert.equal(run({readScope:()=>({...ready,...state})}).reason,reason)
})
test('stale, unavailable, unknown or depleted quota cannot make preview readiness',()=>{
 for(const state of [null,{...q,state:'unverified'},{...q,permission:false},{...q,checkedAt:now-120001},{...q,windows:[{...q.windows[0],resetAt:now}]},{...q,windows:[{...q.windows[0],remainingPercent:0}]},{...q,profileId:'peer'}]){
  const v=run({readQuota:()=>state});assert.equal(v.reason,'quota-not-current');assert.equal(v.proposalCount,0);assert.equal(v.launch.available,false)
 }
 assert.equal(quotaState({...q,windows:[{...q.windows[0],resetAt:now-1}]},profile,now).state,'stale')
 assert.equal(quotaState({...q,state:'blocked',permission:false,windows:[{...q.windows[0],resetAt:now-1}]},profile,now).state,'stale')
})
test('incomplete or inconsistent journal never substitutes permission',()=>{
 const incomplete={...pool(entry),truncated:true}
 assert.equal(run({readPool:()=>incomplete}).reason,'graph-not-eligible')
 const v=run({readPool:()=>({...pool(entry),rows:[{...pool(entry).rows[0],projectId:'other'}]})});assert.equal(v.reason,'graph-not-eligible')
})
test('actual workspace preview entry point on synthetic DB only reads existing facts, does not migrate or call provider',()=>{
 const filename=path.join(__dirname,'..','main','workspace.js'),source=fs.readFileSync(filename,'utf8')
 const start=source.indexOf(' function orchestratorPlannerPreview(a){'),end=source.indexOf(' const codexHandle=',start)
 assert(start>=0&&end>start)
 const body=source.slice(start,end)
 const dispatch=source.slice(source.indexOf(' const dispatch=async'),source.indexOf('  init()\n  if(typeof op',source.indexOf(' const dispatch=async')))
 assert.match(dispatch,/orchestrator:planner-preview/);assert.match(dispatch,/return orchestratorPlannerPreview\(a\)/)
 const code=body.replace(/^\s*\/\/.*$/gm,'')
 assert.doesNotMatch(code,/planner\.handle|verifyRoute\(|codexCtl\.handle|dispatch\(|pm\.view\(/g)
 const db={root,projects:[root],projectRegistry:[{id:projectId,status:'active',root}],chats:[{id:chatId,projectId,root,codexAccess:'read'}],planner:{version:1,profile,entries:[structuredClone(entry)]}}
 const original=JSON.stringify(db),stamp='a'.repeat(64)
 const context={require:createRequire(filename),db,controlAvailable:()=>true,workProfile:{id:profile},codexCtl:{selection:(model,effort)=>({model,effort})},scheduleBusy:()=>false,chatWork:{count:()=>0},subagentHarness:{count:()=>0,pending:()=>false},workflow:{active:()=>false},worktrees:{isPending:()=>false},quotaScope:()=>({db}),ownerQuotaStamp:()=>stamp,verifiedOverviewQuotaCache:{stamp,view:{...q,checkedAt:Date.now()-1000,windows:[{...q.windows[0],resetAt:Date.now()+60000}]}}}
 const fn=vm.runInNewContext('('+body.trim()+')',context)
 const v=fn(request);assert.equal(v.state,'preview-only');assert.equal(v.launch.available,false);assert.equal(JSON.stringify(db),original)
 context.verifiedOverviewQuotaCache.stamp='b'.repeat(64);assert.equal(fn(request).reason,'quota-not-current')
 context.controlAvailable=()=>false;assert.equal(fn(request).reason,'owner-scope-unavailable')
})
test('renderer text never advertises an executable plan and existing native delegation is preserved',async()=>{
 const {plannerPreviewText}=await import('../renderer/planner-preview-29.mjs')
 const text=plannerPreviewText(run())
 assert(text.includes('Предпросмотр'));assert(text.includes('разрешение'))
 assert(plannerPreviewText({version:1,state:'preview-only',launch:{available:true}}).includes('недоступен'))
 const ui=fs.readFileSync(path.join(__dirname,'..','renderer','planner-ui.mjs'),'utf8')
 assert(ui.includes("call('orchestrator:planner-preview',snapshot)"))
 assert(ui.includes("call('planner:prepare'")&&ui.includes("call('planner:start',{proposalId:p.id,consent:true})"))
 assert(!ui.includes("call('orchestrator:planner-start'"))
})
