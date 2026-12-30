'use strict'
const test=require('node:test'),assert=require('node:assert/strict'),{createPlanner,initial}=require('../main/planner')
function fixture({profile='primary',result,initialValue,now=()=>Date.parse('2026-12-30T12:00:00Z')}={}){
 let db=initialValue,authorized=true,stamp='scope-a',projectSelected=true,access='read',busy=false,scopeProfile=profile,serial=0,dispatchCalls=0
 const ctx={profile,projectId:'project-1',chatId:'chat-1',agent:'codex',model:'fixture-model',effort:'low',access:'read'}
 const make=()=>createPlanner({profile,read:()=>db,write:v=>{db=JSON.parse(JSON.stringify(v))},authorized:()=>authorized,now,id:()=>String(++serial).padStart(6,'0'),
  scope:r=>({...ctx,profile:scopeProfile,projectId:r.projectId==='project-1'?'project-1':'other',root:'C:/fixtures/project',projectActive:r.projectId==='project-1',projectSelected,chatAvailable:r.chatId==null||r.chatId==='chat-1',authorized,stamp,access,busy}),
  dispatch:async p=>{dispatchCalls++;p.onStarted();if(result)return result(p);return {profile,projectId:p.projectId,chatId:p.chatId,turnId:p.turnId,verified:true,status:'completed',summary:'Fixture result',artifacts:['out/result.mp4','../private','C:\\secret','./a.txt']}}})
 let planner=make()
 const op=(op,v={})=>planner.handle('planner:'+op,v)
 const add=(v={})=>op('add',{title:'Сделать прототип',body:'synthetic only',kind:'task',projectId:'project-1',priority:'high',date:'2026-12-31',...v})
 const prepare=(e,extra={})=>op('prepare',{...ctx,id:e.id,revision:e.revision,prompt:'Синтетическое поручение',...extra})
 return {op,add,prepare,ctx,db:()=>db,dispatchCalls:()=>dispatchCalls,change(v){if('authorized'in v)authorized=v.authorized;if('stamp'in v)stamp=v.stamp;if('projectSelected'in v)projectSelected=v.projectSelected;if('access'in v)access=v.access;if('busy'in v)busy=v.busy;if('scopeProfile'in v)scopeProfile=v.scopeProfile},restart(){planner=make();return planner.recover()},planner:()=>planner}
}
test('task, idea, category/date/priority, revision and historical manual completion/reopen',async()=>{
 const f=fixture(),task=await f.add(),idea=await f.add({kind:'idea',title:'Новая идея',projectId:null})
 assert.equal(task.priority,'high');assert.equal(idea.kind,'idea')
 await assert.rejects(f.add({date:'2026-02-31'}))
 await assert.rejects(f.op('edit',{id:task.id,revision:0,title:'stale'}))
 let row=await f.op('edit',{id:task.id,revision:task.revision,title:'Новая задача',category:'Контент'})
 row=await f.op('done',{id:row.id,revision:row.revision})
 assert.equal(row.status,'done');assert.equal(row.completion.kind,'manual')
 assert.equal((await f.op('stats')).done,1)
 row=await f.op('reopen',{id:row.id,revision:row.revision})
 assert.equal(row.status,'open')
 const s=await f.op('stats');assert.equal(s.done,0);assert.equal(s.completionEvents,1);assert.equal(s.series.at(-1).reopened,1)
 row=await f.op('archive',{id:row.id,revision:row.revision});assert.equal(row.status,'archived')
 await f.op('restore',{id:row.id,revision:row.revision})
 assert.equal((await f.op('list')).entries.length,2)
})
test('proposal does not dispatch, explicit confirmation exact context, one-time and user reviewed completion',async()=>{
 const f=fixture(),task=await f.add(),p=await f.prepare(task)
 assert.equal(f.dispatchCalls(),0)
 await assert.rejects(f.op('start',{proposalId:p.id,consent:false}))
 const r=await f.op('start',{proposalId:p.id,consent:true})
 assert.equal(f.dispatchCalls(),1);assert.equal(r.status,'open')
 const a=r.attempts[0]
 assert.equal(a.status,'result');assert.equal(a.verified,true)
 assert.deepEqual(a.artifacts,['out/result.mp4','a.txt'])
 await assert.rejects(f.op('start',{proposalId:p.id,consent:true}))
 const done=await f.op('confirm-result',{id:r.id,revision:r.revision,attemptId:a.id,consent:true})
 assert.equal(done.status,'done');assert.equal(done.completion.kind,'agent-reviewed')
})
test('confirmed explicit auto-close only; unverified and wrong turn remain open',async()=>{
 const f=fixture(),e=await f.add(),p=await f.prepare(e,{autoClose:true})
 assert.equal((await f.op('start',{proposalId:p.id,consent:true})).status,'done')
 const bad=fixture({result:p=>({profile:p.profile,projectId:p.projectId,chatId:p.chatId,turnId:'other-turn',verified:true,status:'completed',summary:'incorrect'})})
 const task=await bad.add(),proposal=await bad.prepare(task,{autoClose:true})
 const r=await bad.op('start',{proposalId:proposal.id,consent:true})
 assert.equal(r.status,'open');assert.equal(r.attempts[0].status,'uncertain');assert.doesNotMatch(r.attempts[0].summary,/incorrect/)
 await assert.rejects(bad.prepare(r),/неопределённый/)
 assert.ok(await bad.prepare(r,{reviewedPrior:true}))
})
test('scope changes after approval, foreign profile, wrong project, wrong access and occupied chat fail closed',async()=>{
 const f=fixture(),task=await f.add()
 await assert.rejects(f.prepare(task,{profile:'other'}))
 await assert.rejects(f.prepare(task,{projectId:'other'}))
 await assert.rejects(f.prepare(task,{access:'write'}))
 f.change({busy:true});await assert.rejects(f.prepare(task));f.change({busy:false})
 const p=await f.prepare(task);f.change({stamp:'changed'})
 await assert.rejects(f.op('start',{proposalId:p.id,consent:true}))
 assert.equal(f.dispatchCalls(),0)
 const p2=await f.prepare(task);f.change({projectSelected:false})
 await assert.rejects(f.op('start',{proposalId:p2.id,consent:true}))
 assert.equal(f.dispatchCalls(),0)
})
test('starting is durable, restart uncertain no replay; profile store cannot be read in another profile',async()=>{
 const f=fixture(),task=await f.add()
 const db=JSON.parse(JSON.stringify(f.db()));db.entries.find(e=>e.id===task.id).attempts.push({id:'attempt-1',turnId:'turn-1',status:'starting',profile:'primary',createdAt:Date.now()})
 const resumed=fixture({initialValue:db})
 assert.equal(resumed.restart(),true)
 const list=await resumed.op('list');assert.equal(list.entries[0].attempts[0].status,'uncertain');assert.equal(resumed.dispatchCalls(),0)
 const other=fixture({profile:'second',initialValue:db})
 await assert.rejects(other.op('list'),/другому профилю/)
 resumed.change({authorized:false});await assert.rejects(resumed.op('list'))
})
test('provider throws after possible send: uncertain not retried; error and cancellation remain open',async()=>{
 for(const bad of [
  ()=>{throw Error('network after sending')},
  p=>({profile:p.profile,projectId:p.projectId,chatId:p.chatId,turnId:p.turnId,status:'failed',verified:false,summary:'error'}),
  p=>({profile:p.profile,projectId:p.projectId,chatId:p.chatId,turnId:p.turnId,status:'cancelled',verified:false,summary:'cancel'})
 ]){
  const f=fixture({result:bad}),e=await f.add(),p=await f.prepare(e,{autoClose:true})
  const r=await f.op('start',{proposalId:p.id,consent:true})
  assert.equal(r.status,'open');assert.ok(['uncertain','failed','cancelled'].includes(r.attempts[0].status));assert.equal(f.dispatchCalls(),1)
 }
})

test('trusted recovery reconciliation closes only exact verified original turn without replay',async()=>{
 const f=fixture(),e=await f.add(),db=JSON.parse(JSON.stringify(f.db()))
 db.entries[0].attempts.push({id:'attempt-2',turnId:'turn-2',profile:'primary',projectId:'project-1',chatId:'chat-1',status:'running',autoClose:true,createdAt:Date.now()})
 const resumed=fixture({initialValue:db});resumed.restart()
 const result={profile:'primary',projectId:'project-1',chatId:'chat-1',turnId:'turn-2',verified:true,status:'completed',summary:'Confirmed recovered result'}
 assert.equal(resumed.planner().reconcile({entryId:e.id,attemptId:'attempt-2',result:{...result,turnId:'different'}}),false)
 assert.equal(resumed.planner().reconcile({entryId:e.id,attemptId:'attempt-2',result}).status,'done')
 assert.equal(resumed.dispatchCalls(),0)
 await assert.rejects(resumed.op('reconcile',{entryId:e.id,attemptId:'attempt-2',result}))
})
