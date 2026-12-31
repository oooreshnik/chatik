'use strict'
const {test}=require('node:test'),a=require('assert/strict'),{createGoals}=require('../main/task-goals'),{preLimit,handoff}=require('../main/parachute'),{createRecovery}=require('../main/task-recovery')
const now=1798730000000,scope={profile:'one',projectId:'project',root:'/fixture/project',chatId:'chat'},same=JSON.parse(JSON.stringify(scope)),hash='a'.repeat(64)
const mk=(initial=[])=>{let store=structuredClone(initial),n=0;return {g:createGoals({read:()=>store,write:v=>{store=structuredClone(v)},now:()=>now,uuid:()=>`id${++n}`}),rows:()=>structuredClone(store)}}
test('goal journal bounded scoped durable and no fake completion',()=>{
 const {g,rows}=mk();const v=g.add(scope,{title:'Build candidate',criteria:['Build verified','Test pass']});a.equal(v.status,'active');a.equal(v.steps[0].confirmedAt,null)
 a.equal(g.get({...scope,profile:'other'}),null);a.equal(g.get({...scope,projectId:'other'}),null);a.equal(g.get({...scope,chatId:'other'}),null);a.equal(g.get({...scope,root:'/other'}),null)
 a.throws(()=>g.add(scope,{title:'Second',criteria:['x']}),/архивируйте/)
 const args={id:v.id,revision:v.revision,stepId:v.steps[0].id,confirmed:true};a.throws(()=>g.confirm(scope,args),/подтверждение/);a.throws(()=>g.confirm({...scope,chatId:'other'},{...args,consent:true}),/изменилась/)
 const v2=g.confirm(same,{...args,consent:true});a.equal(v2.status,'active');a.equal(v2.steps[0].confirmedAt,now)
 a.throws(()=>g.confirm(scope,{...args,consent:true}),/изменилась/)
 // Reopen container using exact persisted snapshot, no inference dispatch calls.
 const resumed=createGoals({read:rows,write:()=>{throw Error('fixture read only')}});a.deepEqual(resumed.get(scope),v2)
 const v3=g.confirm(scope,{id:v2.id,revision:v2.revision,stepId:v2.steps[1].id,confirmed:true,consent:true});a.equal(v3.status,'completed')
 const reopen=g.confirm(scope,{id:v3.id,revision:v3.revision,stepId:v3.steps[0].id,confirmed:false,consent:true});a.equal(reopen.status,'active')
 const archived=g.archive(scope,{id:reopen.id,revision:reopen.revision,consent:true});a.equal(archived.status,'archived')
 a.equal(g.add(scope,{title:'New goal',criteria:['Check']}).status,'active');a.equal(rows().length,2)
})
test('goal input rejects excess, duplicates, control chars and fake scope',()=>{
 const {g}=mk();for(const criteria of [[],['dup','dup'],Array(13).fill('v'),['x\x00'],[{}],['x'.repeat(201)]])a.throws(()=>g.add(scope,{title:'Valid',criteria}))
 a.throws(()=>g.add({...scope,root:''},{title:'x',criteria:['v']}));a.throws(()=>g.add(scope,{title:'x'.repeat(241),criteria:['v']}));a.equal(g.get(scope),null)
})
const win=(percent,resetAt=now+3600000,durationMins=300)=>({percent,resetAt,durationMins})
test('real near-limit observation is bounded, no predicted or stale reset',()=>{
 a.equal(preLimit(undefined,[win(20)],now),null);a.equal(preLimit(undefined,[win(86,now-1)],now),null);a.equal(preLimit(undefined,[win(90,now+3600000,60)],now),null);a.equal(preLimit(undefined,[win(90),win(96)],now),null)
 const p=preLimit(null,[win(86)],now);a.equal(p[0].level,85);a.equal(p[0].percent,86);a.equal(p[0].observedAt,now)
 a.equal(preLimit(p,[win(89)],now+10),p);a.equal(preLimit(p,[win(100,now-1)],now),p)
 const q=preLimit(p,[win(96),win(90,now+1000,10080)],now+10);a.equal(q.length,2);a.equal(q[0].level,95);a.equal(q[1].level,85)
 const last=preLimit(q,[win(100)],now+20);a.equal(last[0].level,100);a.equal(last.length,2);a.equal(preLimit(last,[win(96)],now+30),last)
 const newer=preLimit(last,[win(85,now+7200000)],now+40);a.equal(newer[0].level,85);a.equal(newer[0].resetAt,now+7200000)
})
test('Parachute metadata intentionally strips workspace/credential/thread/tool fields; goal exact scope only',()=>{
 const {g}=mk(),goal=g.add(scope,{title:'Build',criteria:['Test']});const row={...scope,status:'uncertain',updatedAt:now,threadId:'provider-secret-thread',providerTurnId:'provider-secret-turn',accountIdentity:'account-secret',prompt:'private message',promptHash:'private-hash',checkpointBefore:{key:'private-checkpoint',partial:true},steps:[{kind:'tool',file:'private-file',args:'secret-args'},{kind:'approval'}],uncertainEffects:true,parachutePoints:preLimit(null,[win(96)],now)}
 const report=handoff(row,goal);a.equal(report.stepCounts.tool,1);a.equal(report.possibleExternalEffects,true);a.equal(report.goal.criteria[0].userConfirmed,false);a.equal(report.hasBeforeImage,true);a.equal(report.partialBeforeImage,true)
 const encoded=JSON.stringify(report);for(const value of ['provider-secret','account-secret','private message','private-hash','private-checkpoint','private-file','secret-args','/fixture/project'])a.ok(!encoded.includes(value),value)
 a.equal(handoff(row,{...goal,chatId:'other'}).goal,undefined);a.throws(()=>handoff(null,goal));a.throws(()=>handoff({...row,status:'prepared'},goal))
})
test('pre-limit marker saved in actual recovery journal and survives recovery; no auto replay or quota failure inference',()=>{
 let data=[],dispatches=0,n=0;const make=()=>createRecovery({read:()=>data,write:v=>{data=structuredClone(v)},profile:'one',eligible:()=>({ok:false}),dispatch:async()=>{dispatches++},now:()=>now,uuid:()=>`uuid${++n}`})
 const r=make(),prepared=r.prepare({...scope,provider:'codex',agent:'codex',access:'read',turnId:'t',messageIndex:0,promptHash:hash,accountIdentity:hash});r.beforeDispatch(prepared.id)
 r.observeQuota(prepared.id,[win(86)]);a.equal(r.list()[0].status,'dispatching');a.equal(r.list()[0].parachutePoints[0].percent,86)
 r.session(prepared.id,'thread');r.providerTurn(prepared.id,'turn');r.observeQuota(prepared.id,[win(98)]);a.equal(r.list()[0].status,'running');a.equal(r.list()[0].quotaResetAt,0)
 const resumed=make();resumed.recover();a.equal(resumed.list()[0].status,'uncertain');a.equal(resumed.list()[0].parachutePoints[0].level,95);a.equal(dispatches,0)
})
const digest=v=>require('crypto').createHash('sha256').update(v).digest('hex')
const {tailMatches}=require('../main/task-recovery'),{verifiedReceipt}=require('../main/task-goals')
test('terminal result linked only to exact local goal/chat/turn/hash; user confirmation remains explicit',()=>{
 const {g}=mk(),goal=g.add(scope,{title:'Build',criteria:['Review result']})
 const chat={root:scope.root,id:scope.chatId,projectId:scope.projectId,codexThread:'thread',messages:[{role:'user',text:'Task'},{role:'assistant',turnId:'turn',text:'Result'}]},r={...scope,id:'row',turnId:'turn',status:'completed',updatedAt:now,threadId:'thread',accountIdentity:hash,providerTurnId:'provider-turn',messageIndex:0,assistantMessageIndex:1,resultHash:digest('Result'),promptHash:digest('Task'),attempts:[]}
 const receipt=verifiedReceipt(scope,goal,chat,[r]);a.equal(receipt.localTurnId,'turn');a.equal(receipt.resultHash,digest('Result'))
 for(const row of [{...r,status:'waiting-quota'},{...r,updatedAt:now-1},{...r,profile:'other'},{...r,threadId:'wrong'},{...r,turnId:'wrong'},{...r,resultHash:hash},{...r,promptHash:hash},{...r,attempts:[{}]}])a.equal(verifiedReceipt(scope,goal,chat,[row]),null)
 a.equal(verifiedReceipt(scope,goal,{...chat,messages:[chat.messages[0],{...chat.messages[1],error:'error'}]},[r]),null)
 const args={id:goal.id,revision:goal.revision,stepId:goal.steps[0].id,confirmed:true,consent:true,useVerifiedResult:true}
 a.throws(()=>g.confirm(scope,args),/подтверждённого/);a.equal(g.get(scope).status,'active');const done=g.confirm(scope,args,receipt);a.equal(done.status,'completed');a.equal(done.steps[0].evidence.localTurnId,'turn')
})
test('repeat quota continuation binds exact appended local assistant receipt, requires consent again, and never replays automatically',async()=>{
 let data=[],dispatches=0,n=0,time=now,renewed=now+3600000,shouldBreak=false
 const messages=[{role:'user',text:'Task'},{role:'assistant',turnId:'original',text:'Limit'}]
 const evidence=resetAt=>({kind:'provider-limit',verified:true,terminal:true,windowMins:300,resetAt,identity:hash})
 const make=()=>createRecovery({read:()=>data,write:v=>{data=structuredClone(v)},profile:'one',eligible:r=>({ok:tailMatches(r,{messages}),scope:r,promptHash:r.promptHash,messageIndex:r.messageIndex,busy:false,stamp:'same'}),snapshot:async()=>({identity:hash,checkedAt:time,blocked:false,rows:[{durationMins:300,until:renewed,percent:5}]}),inspectRemote:async r=>({verified:true,threadId:r.threadId,turnId:r.providerTurnId,status:'failed'}),dispatch:async()=>{const i=++dispatches,id='new'+i,text=i===1?'Again limit':'Completed';messages.push({role:'user',text:'Continue'},{role:'assistant',turnId:id,text});return {threadId:'thread',localTurnId:shouldBreak?null:id,turnId:'remote'+i,terminal:true,status:i===1?'quota':'completed',quotaEvidence:evidence(renewed),resultHash:digest(text),assistantMessageIndex:messages.length-1}},now:()=>time,uuid:()=>`uuid${++n}`})
 const init=make(),p=init.prepare({...scope,provider:'codex',agent:'codex',access:'read',turnId:'original',messageIndex:0,promptHash:digest('Task'),accountIdentity:hash});init.beforeDispatch(p.id);init.session(p.id,'thread');init.providerTurn(p.id,'first');let row=init.interruptedByQuota(p.id,evidence(now+1000))
 const first=await init.continueTask({id:row.id,revision:row.revision,consent:true});a.equal(first.status,'waiting-quota');a.equal(dispatches,1);a.equal(first.attemptCount,1)
 a.equal(data[0].lastContinuation.localTurnId,'new1');a.equal(data[0].lastContinuation.assistantMessageIndex,3);a.equal(tailMatches(data[0],{messages}),true)
 a.equal(tailMatches(data[0],{messages:[...messages,{role:'user',text:'extra'}]}),false);a.equal(tailMatches(data[0],{messages:[...messages.slice(0,-1),{...messages.at(-1),text:'Tampered'}]}),false)
 const restored=make();restored.recover();a.equal(dispatches,1);a.equal((await restored.assess(row.id)).ready,false)
 time+=3600001;renewed=time+3600000;row=restored.list()[0];a.equal((await restored.assess(row.id)).ready,true)
 await a.rejects(restored.continueTask({id:row.id,revision:row.revision,consent:false}));a.equal(dispatches,1)
 const done=await restored.continueTask({id:row.id,revision:row.revision,consent:true});a.equal(done.status,'completed');a.equal(dispatches,2)
 await a.rejects(restored.continueTask({id:row.id,revision:done.revision,consent:true}));a.equal(dispatches,2)
})

test('legacy attempted rows without exact local receipt do not fall back to original message pair',()=>{
 const messages=[{role:'user',text:'Task'},{role:'assistant',turnId:'original',text:'Limit'}]
 a.equal(tailMatches({messageIndex:0,attempts:[],lastContinuation:null},{messages}),true)
 a.equal(tailMatches({messageIndex:0,attempts:[{id:'legacy'}],lastContinuation:null},{messages}),false)
 a.equal(tailMatches({messageIndex:0,attempts:null,lastContinuation:null},{messages}),false)
 const freshClaim={messageIndex:0,attempts:[{id:'current'}],claim:'current',status:'continuation-claimed'}
 a.equal(tailMatches(freshClaim,{messages}),false)
 a.equal(tailMatches(freshClaim,{messages},{allowClaim:true}),true)
 a.equal(tailMatches({...freshClaim,claim:'different'},{messages},{allowClaim:true}),false)
 a.equal(tailMatches({...freshClaim,status:'uncertain'},{messages},{allowClaim:true}),false)
})
test('provider completed without exact local receipt remains uncertain, never completed or replayed',async()=>{
 let data=[],dispatches=0,n=0
 const messages=[{role:'user',text:'Task'},{role:'assistant',turnId:'original',text:'Limit'}]
 const evidence={kind:'provider-limit',verified:true,terminal:true,windowMins:300,resetAt:now-1,identity:hash}
 const service=createRecovery({read:()=>data,write:v=>{data=structuredClone(v)},profile:'one',eligible:r=>({ok:tailMatches(r,{messages}),scope:r,promptHash:r.promptHash,messageIndex:r.messageIndex,busy:false,stamp:'same'}),snapshot:async()=>({identity:hash,checkedAt:now,blocked:false,rows:[{durationMins:300,until:now+3600000,percent:5}]}),inspectRemote:async r=>({verified:true,threadId:r.threadId,turnId:r.providerTurnId,status:'failed'}),dispatch:async()=>{dispatches++;messages.push({role:'user',text:'Continue'},{role:'assistant',turnId:'missing',text:'Completed'});return {threadId:'thread',localTurnId:null,turnId:'newremote',terminal:true,status:'completed',resultHash:digest('Completed'),assistantMessageIndex:3}},now:()=>now,uuid:()=>`uuid${++n}`})
 const prepared=service.prepare({...scope,provider:'codex',agent:'codex',access:'read',turnId:'original',messageIndex:0,promptHash:digest('Task'),accountIdentity:hash});service.beforeDispatch(prepared.id);service.session(prepared.id,'thread');service.providerTurn(prepared.id,'first');const row=service.interruptedByQuota(prepared.id,evidence)
 const result=await service.continueTask({id:row.id,revision:row.revision,consent:true});a.equal(result.status,'uncertain');a.equal(dispatches,1);a.equal(data[0].lastContinuation??null,null)
 await a.rejects(service.continueTask({id:row.id,revision:result.revision,consent:true}));a.equal(dispatches,1)
})
test('decision checkpoint: one durable question, scope/revision/explicit consent, legacy rows migrate lazily, answer releases only local gate',()=>{
 const {g,rows}=mk();const v=g.add(scope,{title:'Build',criteria:['Review result']})
 const old=rows();delete old[0].decisions;let saved=structuredClone(old),i=0
 const restored=createGoals({read:()=>saved,write:next=>{saved=structuredClone(next)},uuid:()=>`decision-${++i}`,now:()=>now})
 a.equal(restored.gate(scope).blocked,false)
 const args={id:v.id,revision:v.revision,kind:'review_required',question:'Which artifact?',suggestion:'Inspect test receipt',consent:true}
 a.throws(()=>restored.openDecision({...scope,profile:'foreign'},args));a.throws(()=>restored.openDecision(scope,{...args,consent:false}));a.throws(()=>restored.openDecision(scope,{...args,kind:'execute'}));a.throws(()=>restored.openDecision(scope,{...args,question:'x'.repeat(281)}))
 const pending=restored.openDecision(scope,args);a.equal(pending.steps[0].confirmedAt,null);a.equal(pending.decisions.length,1);a.equal(pending.decisions[0].state,'open');a.equal(restored.gate(scope).blocked,true)
 const restart=createGoals({read:()=>saved,write:next=>{saved=structuredClone(next)},uuid:()=>`restart-${++i}`,now:()=>now})
 a.equal(restart.gate(scope).blocked,true);a.equal(restart.gate({...scope,chatId:'other'}).blocked,false);a.equal(restart.gate({...scope,profile:'other'}).blocked,false)
 a.throws(()=>restart.confirm(scope,{id:v.id,revision:pending.revision,stepId:v.steps[0].id,confirmed:true,consent:true}),/уточнение/)
 a.throws(()=>restart.openDecision(scope,{...args,revision:pending.revision}),/открытое/)
 const resolve={id:v.id,revision:pending.revision,decisionId:pending.decisions[0].id,dismiss:false,answer:'Reviewed only',consent:true}
 a.throws(()=>restart.resolveDecision(scope,{...resolve,revision:v.revision}));a.throws(()=>restart.resolveDecision({...scope,root:'/wrong'},resolve));a.throws(()=>restart.resolveDecision(scope,{...resolve,decisionId:'wrong'}));a.throws(()=>restart.resolveDecision(scope,{...resolve,answer:''}));a.throws(()=>restart.resolveDecision(scope,{...resolve,consent:false}))
 const done=restart.resolveDecision(scope,resolve);a.equal(done.status,'active');a.equal(done.steps[0].confirmedAt,null);a.equal(done.decisions[0].resolution,'Reviewed only');a.equal(restart.gate(scope).blocked,false);a.notEqual(restart.gate(scope).revision,pending.revision)
 a.throws(()=>restart.resolveDecision(scope,resolve))
 const heldAgain=restart.openDecision(scope,{...args,id:done.id,revision:done.revision,kind:'paused',question:'Pause now'}),archived=restart.archive(scope,{id:heldAgain.id,revision:heldAgain.revision,consent:true});a.equal(archived.decisions.at(-1).state,'archived');a.equal(restart.gate(scope).blocked,false);a.equal(archived.decisions.length,2)
})
test('decision hold respects genuine recovery eligibility and invalidates in-flight proof; handoff exports only typed decision state',async()=>{
 let data=[],dispatches=0,probes=0,snapshots=0,n=0,interleave=false
 const {g}=mk();let goal=g.add(scope,{title:'Goal',criteria:['Done']})
 function hold(){goal=g.openDecision(scope,{id:goal.id,revision:goal.revision,kind:'blocked',question:'Private decision question',suggestion:'Private proposed answer',consent:true});return goal}
 function resolve(){goal=g.resolveDecision(scope,{id:goal.id,revision:goal.revision,decisionId:goal.decisions.at(-1).id,dismiss:false,answer:'Private answer',consent:true});return goal}
 const r=createRecovery({read:()=>data,write:v=>{data=structuredClone(v)},profile:'one',eligible:row=>{const gate=g.gate(row);return gate.blocked?{ok:false,message:gate.reason}:{ok:true,scope:row,promptHash:row.promptHash,messageIndex:row.messageIndex,busy:false,stamp:'scope:'+gate.revision}},snapshot:async()=>{snapshots++;if(interleave){hold();resolve();interleave=false}return {identity:hash,checkedAt:now,blocked:false,rows:[{durationMins:300,until:now+3600000,percent:5}]}},inspectRemote:async row=>{probes++;return {verified:true,threadId:row.threadId,turnId:row.providerTurnId,status:'failed'}},dispatch:async()=>{dispatches++;throw Error('must not dispatch')},now:()=>now,uuid:()=>`rec-${++n}`})
 const p=r.prepare({...scope,provider:'codex',agent:'codex',access:'read',turnId:'original',messageIndex:0,promptHash:hash,accountIdentity:hash});r.beforeDispatch(p.id);r.session(p.id,'thread');r.providerTurn(p.id,'provider-turn');const stopped=r.interruptedByQuota(p.id,{kind:'provider-limit',verified:true,terminal:true,windowMins:300,resetAt:now+1000,identity:hash})
 hold();const gate=await r.assess(stopped.id);a.equal(gate.ready,false);a.match(gate.reason,/ожидает решения/);a.equal(snapshots,0);a.equal(probes,0)
 await a.rejects(r.continueTask({id:stopped.id,revision:stopped.revision,consent:true}));a.equal(dispatches,0)
 const report=handoff(data[0],goal);a.equal(report.goal.decisionState,'blocked');a.equal(report.goal.decisionCount,1);a.ok(!JSON.stringify(report).includes('Private decision'))
 resolve();a.equal(g.gate(scope).blocked,false);a.equal(dispatches,0);interleave=true
 const stale=await r.assess(stopped.id);a.equal(stale.ready,false);a.match(stale.reason,/изменился/);a.equal(dispatches,0)
 const available=await r.assess(stopped.id);a.equal(available.ready,true);a.equal(dispatches,0);a.equal(data[0].status,'waiting-quota');a.equal(handoff(data[0],goal).goal.decisionState,null);a.ok(!JSON.stringify(handoff(data[0],goal)).includes('Private answer'))
})
test('decision journal bounded, explicit dismiss logs and new question never overwrites prior answers',()=>{
 const {g,rows}=mk();let row=g.add(scope,{title:'Decision limit',criteria:['Check']})
 for(let i=0;i<16;i++){row=g.openDecision(scope,{id:row.id,revision:row.revision,kind:'clarification',question:'Q '+i,consent:true});row=g.resolveDecision(scope,{id:row.id,revision:row.revision,decisionId:row.decisions.at(-1).id,dismiss:true,consent:true})}
 a.equal(rows()[0].decisions.length,16);a.equal(rows()[0].decisions[0].question,'Q 0');a.equal(rows()[0].decisions[0].state,'dismissed');a.throws(()=>g.openDecision(scope,{id:row.id,revision:row.revision,kind:'clarification',question:'Overflow',consent:true}),/предел/)
})
test('decision opened and answered between persisted continuation claim and final launch invalidates trusted stamp, not renderer stamp',async()=>{
 let data=[],dispatches=0,n=0,stamps=[];const {g}=mk();let goal=g.add(scope,{title:'Build',criteria:['Review']})
 const {claimEligibilityMatches}=require('../main/task-recovery')
 const eligibility=row=>{const gate=g.gate(row);return {ok:!gate.blocked,scope:row,promptHash:row.promptHash,messageIndex:row.messageIndex,busy:false,stamp:'exact:'+gate.revision}}
 const service=createRecovery({read:()=>data,write:v=>{data=structuredClone(v)},profile:'one',eligible:eligibility,snapshot:async()=>({identity:hash,checkedAt:now,blocked:false,rows:[{durationMins:300,until:now+3600000,percent:5}]}),inspectRemote:async row=>({verified:true,threadId:row.threadId,turnId:row.providerTurnId,status:'failed'}),dispatch:async resumed=>{
  const initial=data[0],expected='exact:'+goal.revision;stamps.push(resumed.eligibilityStamp);a.equal(resumed.eligibilityStamp,expected);a.equal(initial.attempts.at(-1).eligibilityStamp,expected);a.equal(claimEligibilityMatches(initial,resumed,eligibility(initial)),true);a.equal(claimEligibilityMatches(initial,{...resumed,eligibilityStamp:'forged'},eligibility(initial)),false)
  // Represents awaited verifyRoute and fresh account/limit probe after claim.
  await Promise.resolve();goal=g.openDecision(scope,{id:goal.id,revision:goal.revision,kind:'review_required',question:'Recheck launch',consent:true});a.equal(claimEligibilityMatches(data[0],resumed,eligibility(data[0])),false)
  goal=g.resolveDecision(scope,{id:goal.id,revision:goal.revision,decisionId:goal.decisions.at(-1).id,dismiss:true,consent:true});a.equal(g.gate(scope).blocked,false);a.equal(claimEligibilityMatches(data[0],resumed,eligibility(data[0])),false)
  if(!claimEligibilityMatches(data[0],resumed,eligibility(data[0])))throw Error('changed before provider launch');dispatches++
 },now:()=>now,uuid:()=>`stamp-${++n}`})
 const p=service.prepare({...scope,provider:'codex',agent:'codex',access:'read',turnId:'original',messageIndex:0,promptHash:hash,accountIdentity:hash});service.beforeDispatch(p.id);service.session(p.id,'thread');service.providerTurn(p.id,'provider-turn');const stopped=service.interruptedByQuota(p.id,{kind:'provider-limit',verified:true,terminal:true,windowMins:300,resetAt:now+1000,identity:hash})
 await a.rejects(service.continueTask({id:stopped.id,revision:stopped.revision,consent:true,eligibilityStamp:'forged'}),/Не удалось подтвердить/);a.equal(stamps.length,1);a.equal(dispatches,0);a.equal(data[0].status,'uncertain');a.equal((await service.assess(stopped.id)).ready,false)
})
