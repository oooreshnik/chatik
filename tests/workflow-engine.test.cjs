'use strict'
const {test}=require('node:test'),assert=require('node:assert/strict')
const {createWorkflow,relative}=require('../main/workflow-engine')
const hash=c=>c.repeat(64),root='C:/fixture/project',profile='p1'
const spec=()=>({profile,projectId:'prj',title:'Scenario to edit',steps:[
 {id:'one',chatId:'chat-one',agent:'codex',model:'test',effort:'low',access:'write',prompt:'Write scenario',outputs:['draft.txt']},
 {id:'two',chatId:'chat-two',agent:'codex',model:'test',effort:'low',access:'read',prompt:'Review scenario',inputs:[{from:'one',path:'draft.txt'}]}
]})
function fixture(opts={}){
 const ctx={store:null,identity:hash('a'),scope:new Map(),calls:[],files:new Map(),allowed:true,failWrite:false}
 const adapters={profile,read:()=>ctx.store,write:s=>{if(ctx.failWrite)throw Error('disk');ctx.store=structuredClone(s)},authorized:()=>ctx.allowed,
 snapshot:async()=>({root,identity:ctx.identity,checkedAt:1,blocked:false}),now:()=>1,
 scope:r=>({...r,root,projectActive:true,projectSelected:true,chatAvailable:true,authorized:true,busy:false,stamp:ctx.scope.get(r.chatId)??hash('b')}),
 verifyArtifact:(r,p)=>{assert.equal(r,root);return ctx.files.get(p)},
 dispatch:async r=>{
  ctx.calls.push(r);assert.equal(ctx.store.runs[0].steps.find(a=>a.turnId===r.turnId).status,'starting')
  r.onStarted()
  if(opts.dispatch)return opts.dispatch(r,ctx)
  if(r.chatId==='chat-one')ctx.files.set('draft.txt',{path:'draft.txt',sha256:hash('c'),bytes:2})
  return {profile,projectId:'prj',chatId:r.chatId,turnId:r.turnId,status:'completed',verified:true,summary:'done',artifacts:r.chatId==='chat-one'?['draft.txt']:[]}
 }}
 const e=createWorkflow(adapters)
 const create=async(v=spec())=>e.handle('workflow:create',v)
 const start=async(v)=>e.handle('workflow:start',{id:v.id,revision:v.revision,consent:true})
 const list=async()=> (await e.handle('workflow:list')).runs[0]
 return {...ctx,ctx,e,adapters,create,start,list}
}
test('serial genuine results, durable claims, exact artifact and no raw model prose forwarded',async()=>{
 const f=fixture(),r=await f.create()
 assert.equal(f.ctx.calls.length,0);assert.equal(r.identity,undefined);assert.equal(r.steps[0].stamp,undefined)
 await assert.rejects(f.e.handle('workflow:start',{id:r.id,revision:r.revision}),/consent/)
 const done=await f.start(r);assert.equal(done.status,'completed')
 assert.equal(f.ctx.calls.length,2);assert.match(f.ctx.calls[1].prompt,/draft\.txt/);assert.ok(f.ctx.calls[1].prompt.includes(hash('c')));assert.equal(f.ctx.calls[1].prompt.includes('done'),false)
 assert.ok(done.steps.every(a=>a.verified));assert.equal(done.steps[0].artifacts[0].sha256,hash('c'))
 await assert.rejects(f.start(done),/No replay/)
})
test('unverified or foreign provider result cannot advance',async()=>{
 for(const bad of [{verified:false},{profile:'other'},{chatId:'other'},{turnId:'other'}]){
  const f=fixture({dispatch:async r=>({profile,projectId:'prj',chatId:r.chatId,turnId:r.turnId,status:'completed',verified:true,summary:'done',artifacts:['draft.txt'],...bad})})
  const out=await f.start(await f.create());assert.equal(out.status,'uncertain');assert.equal(f.ctx.calls.length,1);await assert.rejects(f.start(out),/No replay/)
 }
})
test('missing declared output blocks stage rather than fake completion',async()=>{
 const f=fixture({dispatch:async r=>({profile,projectId:'prj',chatId:r.chatId,turnId:r.turnId,status:'completed',verified:true,summary:'done',artifacts:['draft.txt']})})
 const out=await f.start(await f.create());assert.equal(out.status,'blocked');assert.equal(f.ctx.calls.length,1)
})
test('changed previous artifact stops before dispatch',async()=>{
 const f=fixture({dispatch:async(r,c)=>{c.files.set('draft.txt',{path:'draft.txt',sha256:hash('c'),bytes:2});return {profile,projectId:'prj',chatId:r.chatId,turnId:r.turnId,status:'completed',verified:true,summary:'done',artifacts:['draft.txt']}}})
 const old=f.adapters.snapshot;let count=0;f.adapters.snapshot=async()=>{if(++count===3)f.ctx.files.set('draft.txt',{path:'draft.txt',sha256:hash('d'),bytes:2});return old()}
 // adapter is captured at creation; re-create engine with updated snapshot.
 const e=createWorkflow(f.adapters),r=await e.handle('workflow:create',spec())
 const out=await e.handle('workflow:start',{id:r.id,revision:r.revision,consent:true})
 assert.equal(out.status,'paused');assert.equal(f.ctx.calls.length,1)
})
test('fresh account/scope checked, no replay while paused',async()=>{
 const f=fixture(),r=await f.create();f.ctx.identity=hash('d')
 assert.equal((await f.start(r)).status,'paused');assert.equal(f.ctx.calls.length,0)
 const r2=await f.list();f.ctx.identity=hash('a');f.ctx.scope.set('chat-one',hash('e'))
 assert.equal((await f.start(r2)).status,'paused');assert.equal(f.ctx.calls.length,0)
})
test('approval barrier must be confirmed for exact next stage',async()=>{
 const f=fixture(),v=spec();v.steps[1].requiresApproval=true
 const paused=await f.start(await f.create(v));assert.equal(paused.status,'paused');assert.equal(f.ctx.calls.length,1)
 await assert.rejects(f.start(paused),/approval/)
 const done=await f.e.handle('workflow:start',{id:paused.id,revision:paused.revision,consent:true,approvalStepId:'two'})
 assert.equal(done.status,'completed');assert.equal(f.ctx.calls.length,2)
})
test('pause and cancel during active stage preserve actual result and stop downstream',async()=>{
 for(const op of ['pause','cancel']){
  let settle
  const f=fixture({dispatch:(r,c)=>new Promise(resolve=>{settle=()=>{c.files.set('draft.txt',{path:'draft.txt',sha256:hash('c'),bytes:2});resolve({profile,projectId:'prj',chatId:r.chatId,turnId:r.turnId,status:'completed',verified:true,summary:'done',artifacts:['draft.txt']})}})})
  const p=f.start(await f.create())
  while(!settle)await new Promise(r=>setImmediate(r))
  const running=await f.list();assert.equal(running.steps[0].status,'running')
  await f.e.handle('workflow:'+op,{id:running.id,revision:running.revision});settle()
  const done=await p;assert.equal(done.status,op==='pause'?'paused':'cancelled');assert.equal(done.steps[0].status,'completed');assert.equal(done.steps[1].status,'pending');assert.equal(f.ctx.calls.length,1)
 }
})
test('dispatch throw and provider approval/quota result halt without retry',async()=>{
 for(const status of ['throw','waiting-quota','approval-required','failed','cancelled']){
  const f=fixture({dispatch:async r=>{if(status==='throw')throw Error('transmission?');return {profile,projectId:'prj',chatId:r.chatId,turnId:r.turnId,status}}})
  const done=await f.start(await f.create());assert.equal(done.status,status==='throw'?'uncertain':status);assert.equal(f.ctx.calls.length,1);await assert.rejects(f.start(done),/No replay/)
 }
})
test('recovery of claimed stage is uncertain and cannot replay',async()=>{
 const f=fixture(),v=await f.create(),stored=f.ctx.store.runs[0]
 stored.status='running';stored.steps[0].status='starting';stored.steps[0].turnId='dead-turn'
 const e=createWorkflow(f.adapters);assert.equal(e.recover(),true)
 const r=(await e.handle('workflow:list')).runs[0];assert.equal(r.status,'uncertain');assert.equal(f.ctx.calls.length,0)
 await assert.rejects(e.handle('workflow:start',{id:v.id,revision:r.revision,consent:true}),/No replay/)
})
test('invalid path, foreign scope, duplicate chat; no side effects on write failure',async()=>{
 for(const v of ['../x','C:/x','/x','.env','a/.git/x','a/../x','a/b:cmd','a/x.'])assert.equal(relative(v),null)
 const f=fixture(),a=spec();a.steps[1].chatId=a.steps[0].chatId;await assert.rejects(f.create(a),/unique/)
 const b=spec();b.steps[1].profile='p2';await assert.rejects(f.create(b),/Cross/)
 const c=spec();c.steps[1].inputs=[{from:'two',path:'draft.txt'}];await assert.rejects(f.create(c),/earlier/)
 const r=await f.create();f.ctx.failWrite=true;await assert.rejects(f.start(r),/disk/);assert.equal(f.ctx.calls.length,0)
 f.ctx.allowed=false;await assert.rejects(f.e.handle('workflow:list'),/unavailable/)
})
