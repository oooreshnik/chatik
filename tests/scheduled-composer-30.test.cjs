'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path')
const {createScheduler,snapshotOf,handleComposerSchedule}=require('../main/scheduled')
const {createCommandSchedule}=require('../main/command-schedule')
const MIN=60000
const START=Date.UTC(2027,0,2,1,0,0)
const BASE={root:'C:/mock',projectId:'project-1',chatId:'chat-1',agent:'codex',model:'mock-model',effort:'high',access:'read',economy:false,skipWorkspaceContext:false,prompt:'Synthetic delayed message',consent:true}
function harness({profile='profile-a',store=[],id}={}){
 let time=START,n=0,auth=true,local=true,identity='synthetic@example.invalid',context=true,sent=0,snapshotDelay=0,quota=0
 const scheduler=createScheduler({profile,now:()=>time,id:id||(()=>String(++n)),read:()=>store,write:next=>store.splice(0,store.length,...structuredClone(next)),
  eligible:r=>context&&r.root===BASE.root&&r.projectId===BASE.projectId&&r.chatId===BASE.chatId&&['codex','custom-codex'].includes(r.agent)&&r.model===BASE.model&&r.effort===BASE.effort&&r.access===BASE.access?{ok:true,stamp:'exact-scope'}:{ok:false,status:'waiting-context',message:'wrong scope'},
  snapshot:async()=>{time+=snapshotDelay;return snapshotOf({type:'chatgpt',email:identity},[{kind:'primary',durationMins:300,percent:quota,until:time+5*60*MIN},{kind:'secondary',durationMins:10080,percent:0,until:time+7*24*60*MIN}],time)},
  deliver:async r=>{sent++;return {scheduledId:r.id,profile:r.profile,chatId:r.chatId,status:'completed',verified:true,chat:{id:r.chatId,messages:[{role:'assistant',text:'Synthetic result'}]}}}})
 const composer=(op,v={})=>handleComposerSchedule({scheduler,authorized:()=>auth,canMutate:()=>local},op,v)
 const draft=(requestId='req-1',trigger='timer',dueAt=time+2*MIN,extra={})=>({...BASE,id:undefined,revision:undefined,trigger,dueAt:trigger==='timer'?dueAt:0,offsetMinutes:trigger==='quota'?3:0,missedPolicy:'pause',receiptRequired:true,requestId,...extra})
 return {scheduler,composer,draft,store,profile,setAuth:v=>auth=v,setLocal:v=>local=v,setIdentity:v=>identity=v,setContext:v=>context=v,setQuota:v=>quota=v,setDelay:v=>snapshotDelay=v,advance:n=>time+=n,now:()=>time,sent:()=>sent}
}
test('workspace actual scheduled IPC routes to the trusted modern composer adapter',()=>{
 const source=fs.readFileSync(path.join(__dirname,'../main/workspace.js'),'utf8')
 const route=source.match(/if\(typeof op==='string'&&op\.startsWith\('scheduled:'\)\)\{[\s\S]*?\n  \}/)?.[0]
 assert(route,'actual scheduled IPC missing')
 assert.match(route,/handleComposerSchedule\(\{scheduler,authorized:\(\)=>!internal&&!!db&&!lightSession\(\)&&isAuthorized\(\),canMutate:\(\)=>localTest\(\)&&!db\?\.room\?\.enabled\},op,a\)/)
 assert.doesNotMatch(route,/a\.requestId!==undefined/)
 assert.match(source,/const chat=db\.chats\.find\(c=>c\.id===row\.chatId&&c\.root===row\.root&&c\.projectId===row\.projectId\)/)
})
test('modern payload equals current/requested renderer shape; timer has durable scoped receipt and never sends early',async()=>{
 const h=harness();const d=h.draft()
 const r=await h.composer('scheduled:create',d)
 assert.equal(r.dueAt,d.dueAt);assert.equal(r.profile,h.profile);assert.equal(r.receiptRequired,true);assert.equal(r.strictReceipt,false)
 assert.equal(r.offsetMinutes,0);assert.equal(r.missedPolicy,'pause');assert.equal(r.identity,undefined)
 assert.equal((await h.composer('scheduled:create',d)).id,r.id)
 assert.equal((await h.composer('scheduled:list')).length,1)
 await h.scheduler.tick();h.advance(2*MIN-1);await h.scheduler.tick();assert.equal(h.sent(),0)
 h.advance(1);await h.scheduler.tick();assert.equal(h.sent(),1)
 assert.equal((await h.composer('scheduled:list'))[0].status,'completed')
 assert.equal((await h.composer('scheduled:create',d)).id,r.id)
 h.advance(MIN);await h.scheduler.tick();assert.equal(h.sent(),1)
})
test('queue, quota+offset and missed-time choice work through local composer; actual quota is required',async()=>{
 const h=harness()
 const queued=await h.composer('scheduled:create',h.draft('q','queue'))
 assert.equal(queued.trigger,'queue');assert.equal(queued.dueAt,h.now())
 const quota=await h.composer('scheduled:create',h.draft('quota','quota',undefined,{missedPolicy:'run-when-open'}))
 assert.equal(quota.offsetMinutes,3);assert.equal(quota.resetAt,h.now()+5*60*MIN)
 assert.equal(quota.receiptRequired,true)
 await h.composer('scheduled:cancel',{id:queued.id,revision:queued.revision})
 assert.equal((await h.composer('scheduled:list')).find(r=>r.id===queued.id).status,'cancelled')
})
test('explicit consent, authorization, valid timing, exact scope and request ID required; no privileged renderer fields',async()=>{
 const h=harness()
 for(const extra of [{consent:false},{strictReceipt:true},{profile:'foreign'},{identity:'foreign'},{scopeStamp:'forged'},{route:'forged'},{receiptRequired:false},{requestId:undefined},{requestId:'bad.id'},{dueAt:'1700000000000'},{dueAt:h.now()-1},{dueAt:h.now()+366*24*60*MIN},{offsetMinutes:1},{missedPolicy:'invented'},{chatId:'foreign'},{model:'unavailable'},{access:'write'}]){
  await assert.rejects(h.composer('scheduled:create',h.draft('bad','timer',undefined,extra)))
 }
 h.setAuth(false);await assert.rejects(h.composer('scheduled:list'));await assert.rejects(h.composer('scheduled:create',h.draft()))
 h.setAuth(true);h.setLocal(false);await assert.rejects(h.composer('scheduled:create',h.draft()))
 assert.equal(h.store.length,0);assert.equal(h.sent(),0)
})
test('edit is pinned to source, revision checked, identical durable retry succeeds; cancellation requires current revision',async()=>{
 const h=harness()
 const old=await h.composer('scheduled:create',h.draft())
 const edit=h.draft('edit','timer',h.now()+4*MIN,{id:old.id,revision:old.revision,prompt:'Edited synthetic prompt'})
 await assert.rejects(h.composer('scheduled:edit',{...edit,chatId:'other'}))
 await assert.rejects(h.composer('scheduled:edit',{...edit,revision:'stale'}))
 const changed=await h.composer('scheduled:edit',edit)
 assert.notEqual(changed.revision,old.revision);assert.equal(changed.prompt,edit.prompt);assert.equal(changed.dueAt,edit.dueAt)
 assert.equal((await h.composer('scheduled:edit',edit)).revision,changed.revision)
 await assert.rejects(h.composer('scheduled:cancel',{id:changed.id}))
 await assert.rejects(h.composer('scheduled:cancel',{id:changed.id,revision:old.revision}))
 await h.composer('scheduled:cancel',{id:changed.id,revision:changed.revision});h.advance(5*MIN);await h.scheduler.tick();assert.equal(h.sent(),0)
})
test('receipt-backed row cannot downgrade to legacy editing; genuine receipt-less legacy edit remains valid',async()=>{
 const h=harness()
 const row=await h.composer('scheduled:create',h.draft('receipt-backed'))
 const legacyEdit={...BASE,id:row.id,trigger:'timer',dueAt:h.now()+4*MIN,prompt:'Legacy attempt'}
 await assert.rejects(h.composer('scheduled:edit',legacyEdit),/Обновите ревизию и ID запроса/)
 await assert.rejects(h.composer('scheduled:edit',{...legacyEdit,revision:row.revision}),/Обновите ревизию и ID запроса/)
 assert.equal(h.scheduler.list()[0].revision,row.revision)
 const valid={...legacyEdit,requestId:'safe-edit',revision:row.revision}
 const edited=await h.composer('scheduled:edit',valid)
 assert.equal(edited.receiptRequired,true);assert.equal((await h.composer('scheduled:edit',valid)).revision,edited.revision)
 const old=await h.composer('scheduled:create',{...BASE,trigger:'timer',dueAt:h.now()+6*MIN})
 const compatible=await h.composer('scheduled:edit',{...BASE,id:old.id,trigger:'timer',dueAt:h.now()+7*MIN})
 assert.equal(compatible.id,old.id);assert.notEqual(compatible.revision,old.revision)
 assert.equal(compatible.receiptRequired,undefined)
})
test('native Command Center authorization remains distinct; composer cannot edit or delete its strict row',async()=>{
 const h=harness();let native=false;let inspected
 const adapter=createCommandSchedule({profile:h.profile,scheduler:h.scheduler,now:h.now,authorized:()=>true,resolve:d=>({profile:h.profile,projectId:d.projectId,chatId:d.chatId,access:d.access,model:d.model,effort:d.effort,root:BASE.root,stamp:'exact-scope'}),confirm:async plan=>{inspected=plan;return native}})
 const draft={...BASE,targetProfileId:h.profile,kind:'start',trigger:'timer',dueAt:h.now()+2*MIN,requestId:'native',missedPolicy:'pause'}
 assert.equal((await adapter.handle('command-center:schedule-create',draft)).ok,false)
 assert.equal(h.store.length,0);native=true
 const strict=(await adapter.handle('command-center:schedule-create',draft)).row
 let strictRow=(await h.composer('scheduled:list'))[0]
 assert.equal(strictRow.strictReceipt,true);assert.equal(inspected.agent,'codex')
 await assert.rejects(h.composer('scheduled:edit',h.draft('edit','timer',h.now()+5*MIN,{id:strict.id,revision:strict.revision})))
 await assert.rejects(h.composer('scheduled:delete',{id:strict.id}))
 // A custom Codex agent scheduled in its own composer remains unchanged even
 // when the user explicitly confirms a new time in the Command Center.
 const custom=await h.composer('scheduled:create',h.draft('custom','timer',h.now()+3*MIN,{agent:'custom-codex'}))
 await adapter.handle('command-center:schedule-edit',{id:custom.id,revision:custom.revision,requestId:'custom-edit',trigger:'timer',dueAt:h.now()+4*MIN})
 const current=h.scheduler.list().find(row=>row.id===custom.id)
 assert.equal(inspected.agent,'custom-codex');assert.equal(current.agent,'custom-codex');assert.equal(current.strictReceipt,true)
})
test('deadline elapsed during fresh snapshot never creates overdue row; replay uses existing receipt',async()=>{
 const h=harness();h.setDelay(3*MIN)
 await assert.rejects(h.composer('scheduled:create',h.draft()),/Время запуска уже прошло/)
 assert.equal(h.store.length,0);assert.equal(h.sent(),0)
})
test('missed timer pause and later run retain existing user choice and account proof',async()=>{
 const h=harness()
 const pause=await h.composer('scheduled:create',h.draft('pause'))
 const later=await h.composer('scheduled:create',h.draft('later','timer',undefined,{missedPolicy:'run-when-open'}))
 h.advance(3*MIN);h.scheduler.recover()
 assert.equal(h.scheduler.list().find(r=>r.id===pause.id).status,'paused')
 assert.equal(h.scheduler.list().find(r=>r.id===later.id).status,'planned')
 h.setIdentity('other@example.invalid');await h.scheduler.tick()
 assert.equal(h.scheduler.list().find(r=>r.id===later.id).status,'paused')
 assert.equal(h.sent(),0)
})
test('colliding record IDs in shared storage do not mutate or leak another profile',async()=>{
 const store=[];let aSeq=0,bSeq=0
 const a=harness({profile:'a',store,id:()=>aSeq++===0?'same':String(aSeq)})
 const b=harness({profile:'b',store,id:()=>bSeq++===0?'same':String(bSeq)})
 const ar=await a.composer('scheduled:create',a.draft('req-a'))
 const br=await b.composer('scheduled:create',b.draft('req-b'))
 assert.equal(ar.id,br.id)
 assert.equal(a.scheduler.list().length,1);assert.equal(b.scheduler.list().length,1)
 const changed=await a.composer('scheduled:edit',a.draft('edit','timer',a.now()+4*MIN,{id:ar.id,revision:ar.revision}))
 assert.equal(b.scheduler.list()[0].revision,br.revision)
 await a.composer('scheduled:cancel',{id:changed.id,revision:changed.revision})
 assert.equal(b.scheduler.list()[0].status,'planned')
 await a.composer('scheduled:delete',{id:ar.id})
 assert.equal(a.scheduler.list().length,0);assert.equal(b.scheduler.list().length,1)
 b.advance(2*MIN);await b.scheduler.tick();assert.equal(b.sent(),1);assert.equal(a.sent(),0)
})

