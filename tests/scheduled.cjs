'use strict'
const assert=require('node:assert/strict')
const {createScheduler,snapshotOf,fiveHour}=require('../main/scheduled')
const MIN=60000
async function run(){
 let clock=1700000000000,store=[],sent=[],events=[],polls=0,n=0,mode='ok',who='a@example.invalid',network=true
 let windows=[{kind:'primary',durationMins:300,percent:100,until:clock+2*MIN},{kind:'secondary',durationMins:10080,percent:5,until:clock+100*MIN}]
 let gate=null,deliverGate=null
 const raw=()=>snapshotOf({type:'chatgpt',email:who},windows,clock)
 const make=(profile='profile-a')=>createScheduler({profile,now:()=>clock,id:()=>String(++n),read:()=>store,write:v=>{store=structuredClone(v)},emit:e=>events.push(e),
  eligible:r=>mode==='ok'?{ok:true,stamp:'original'}:mode==='busy'?{status:'waiting-busy',message:'busy'}:mode==='bad'?{fatal:true,message:'changed'}:{status:'waiting-context',message:'wrong folder'},
  snapshot:async()=>{polls++;if(gate)await gate;if(!network)throw Error('offline');return raw()},
  deliver:async r=>{sent.push(r);if(deliverGate)await deliverGate;return {id:r.chatId,messages:[{role:'assistant',text:'ok'}]}}
 })
 let scheduler=make()
 const draft={root:'C:/project',projectId:'project-1',chatId:'chat-1',agent:'codex',model:'mock-model',effort:'high',access:'write',prompt:'Сделай тест',consent:true}
 assert.equal(fiveHour(windows).percent,100)
 assert.equal(snapshotOf({type:'apiKey'},windows,clock),null)
 const identity=raw().identity;assert.equal(identity.length,64);assert.ok(!JSON.stringify(raw()).includes(who))
 await assert.rejects(scheduler.handle('scheduled:create',{...draft,consent:false,trigger:'timer',dueAt:clock+MIN}),/Подтвердите/)
 const one=await scheduler.handle('scheduled:create',{...draft,trigger:'quota'})
 assert.equal(one.resetAt,clock+2*MIN);assert.equal(one.identity,undefined)
 const initialPolls=polls;await scheduler.tick();assert.equal(polls,initialPolls);assert.equal(sent.length,0)
 clock+=2*MIN;await scheduler.tick();assert.equal(sent.length,0);assert.equal(scheduler.list()[0].status,'waiting-limit')
 // A remaining value alone is not proof of reset; require a changed provider window after due time.
 windows[0].percent=0;clock+=MIN;await scheduler.tick();assert.equal(sent.length,0)
 windows[0].until=clock+5*60*MIN;clock+=MIN;windows[1].percent=100;await scheduler.tick();assert.equal(sent.length,0)
 windows[1].percent=4;clock+=MIN;await scheduler.tick();assert.equal(sent.length,1);assert.equal(sent[0].chatId,'chat-1');assert.equal(sent[0].model,'mock-model');assert.equal(sent[0].access,'write');assert.equal(scheduler.list()[0].status,'completed')
 clock+=MIN;await scheduler.tick();assert.equal(sent.length,1)
 // Timer still verifies real account and quota; wait for busy/mismatched context.
 const two=await scheduler.handle('scheduled:create',{...draft,trigger:'timer',dueAt:clock+MIN})
 mode='busy';clock+=MIN;await scheduler.tick();assert.equal(scheduler.list().find(x=>x.id===two.id).status,'waiting-busy')
 mode='wrong';clock+=MIN;await scheduler.tick();assert.equal(scheduler.list().find(x=>x.id===two.id).status,'waiting-context')
 mode='ok';network=false;clock+=MIN;await scheduler.tick();assert.equal(scheduler.list().find(x=>x.id===two.id).status,'waiting-network')
 const before=polls;await scheduler.tick();assert.equal(polls,before)
 network=true;clock+=MIN;who='new@example.invalid';await scheduler.tick();assert.equal(scheduler.list().find(x=>x.id===two.id).status,'paused');assert.equal(sent.length,1)
 // Explicit editing and consent creates a new revision. Mode change suspends pending schedule.
 const re=await scheduler.handle('scheduled:edit',{...draft,id:two.id,trigger:'timer',dueAt:clock+MIN});assert.equal(re.id,two.id)
 scheduler.pauseAll();clock+=MIN;await scheduler.tick();assert.equal(sent.length,1);assert.equal(scheduler.list().find(x=>x.id===two.id).status,'paused')
 await scheduler.handle('scheduled:cancel',{id:two.id});assert.equal(scheduler.list().find(x=>x.id===two.id).status,'cancelled')
 await scheduler.handle('scheduled:delete',{id:two.id});assert.ok(!scheduler.list().find(x=>x.id===two.id))
 // If user cancels while awaiting a provider snapshot, no send.
 const three=await scheduler.handle('scheduled:create',{...draft,trigger:'timer',dueAt:clock+MIN})
 let release;gate=new Promise(r=>release=r);clock+=MIN;const ticking=scheduler.tick()
 await new Promise(setImmediate);await scheduler.handle('scheduled:cancel',{id:three.id});release();await ticking;gate=null;assert.equal(sent.length,1)
 // Process stops between durable claim and delivery: next session marks uncertain, never sends.
 const four=await scheduler.handle('scheduled:create',{...draft,trigger:'timer',dueAt:clock+MIN})
 clock+=MIN;let releaseDelivery;deliverGate=new Promise(r=>releaseDelivery=r)
 const inflight=scheduler.tick();await new Promise(setImmediate)
 assert.equal(scheduler.list().find(x=>x.id===four.id).status,'starting')
 assert.equal(sent.length,2)
 const restarted=make();restarted.recover();assert.equal(restarted.list().find(x=>x.id===four.id).status,'uncertain')
 clock+=MIN;await restarted.tick();assert.equal(sent.length,2)
 releaseDelivery();await inflight;deliverGate=null
 const different=make('profile-b');assert.equal(different.list().length,0)
 // No true 5-hour data => no quota job creation.
 windows=windows.filter(x=>x.durationMins!==300)
 await assert.rejects(restarted.handle('scheduled:create',{...draft,trigger:'quota'}),/5-часового/)
 console.log('scheduled: deterministic timer, real quota window proof, weekly block, stale/error wait, identity/profile scoping, pause/cancel/delete, crash at-most-once passed')
}
run().catch(e=>{console.error(e);process.exitCode=1})
