'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {coordinator,settings,parsePlan,recover,integrationReports}=require('../main/windsurf')
const {createSubagentHarness,updateRecord}=require('../main/subagent-harness')
const tick=()=>new Promise(setImmediate)
const node=(taskId,slot,dependsOn=[])=>({taskId,slot,goal:'Поручение '+taskId,output:'Проверяемый вывод',dependsOn})
const selection=(model,effort)=>({model,effort})
const setup=t=>{
 const chat={id:'chat',projectId:'p'},db={chats:[chat]},scope={db,chat,profileId:'a',root:'root',projectId:'p',chatId:'chat',accountStamp:'test'}
 const calls=[],events=[],merges=[],approvals=[],receipts=[],state={alive:true,selected:true,approve:true}
 const alive=s=>state.alive&&s.db===db&&s.chat===chat&&['profileId','projectId','chatId','root','accountStamp'].every(k=>s[k]===scope[k])
 const harness=createSubagentHarness({resolveScope:req=>({...scope,model:req.model||'',effort:req.effort||''}),alive,confirm:async()=>state.approve,persist:(_,r)=>updateRecord(chat,r),emit(){},
  launch:async(s,r,{emit})=>{
   const {promise,resolve}=Promise.withResolvers()
   let ended=false
   const task={done:promise,stop:()=>{if(!ended){ended=true;emit({kind:'provider-terminal',terminal:true,status:'cancelled'});resolve('stop')}}}
   calls.push({r,task,done:(result,status='completed')=>{
    assert(!ended);ended=true
    emit({kind:'text',value:JSON.stringify(result)})
    if(status)emit({kind:'provider-terminal',terminal:true,status})
    resolve('')
   }})
   emit({kind:'provider-turn'})
   return {task}
  }
 })
 const wind=coordinator({harness,alive,selected:()=>state.selected,available:()=>true,selection,
  save(){receipts.push(structuredClone(chat.windsurf))},emit:e=>events.push(e),
  confirm:async(s,r)=>{approvals.push(structuredClone(r.config));return state.approve},
  integrate:async(s,r,reports,guard,started)=>{assert(guard());assert.equal(harness.count(),0);started();merges.push(reports);return {ok:true}}
 })
 t.after(()=>wind.shutdown())
 const cmd=async(op,a={})=>{const x=await wind.handle(scope,op,{runId:chat.windsurf?.id,...a});await tick();return x}
 const start=async(config,tasks)=>{await cmd('start',{goal:'Собрать сайт',config});calls[0].done({tasks});await tick()}
 const finish=async(i,summary='Результат '+i)=>{calls[i].done({summary});await tick()}
 return {chat,db,cmd,start,finish,calls,events,merges,state,harness,wind,scope,approvals,receipts}
}
test('legacy settings retain original task cap; new caps are explicit and bounded',()=>{
 const legacy=settings({count:3},selection)
 assert.equal(legacy.maxTasks,3)
 assert.equal(settings({count:2,maxTasks:12},selection).maxTasks,12)
 for(const maxTasks of [0,1,13,'6',3.3])assert.throws(()=>settings({count:2,maxTasks},selection))
 assert.throws(()=>parsePlan(JSON.stringify({tasks:Array.from({length:4},(_,i)=>node('t'+i,1))}),legacy,'id'),/лимит/)
})
test('multi-step plan accepts slot reuse but rejects manual omission, cycles, bad slots and duplicates',()=>{
 const cfg=settings({count:2,maxTasks:6,auto:false},selection)
 const good=[node('a',1),node('b',1,['a']),node('c',2)]
 assert.deepEqual(parsePlan(JSON.stringify({tasks:good}),cfg,'run').map(x=>x.actorId),[1,1,2])
 for(const tasks of [[node('a',1),node('b',1)],[node('a',1,['b']),node('b',2,['a'])],[node('a',1),node('b',3)],[node('a',1),node('a',2)],[node('a',1,['missing']),node('b',2)]])
  assert.throws(()=>parsePlan(JSON.stringify({tasks}),cfg,'run'))
})
test('real harness keeps one worker per slot; freed slot advances independently and integrates only after terminal evidence',async t=>{
 const x=setup(t)
 await x.start({count:2,maxTasks:4,auto:false,slots:[{model:'m-a'},{model:'m-b'}]},[node('a',1),node('b',1),node('c',2),node('d',2,['b'])])
 assert.equal(x.approvals[0].maxTasks,4)
 assert.deepEqual(x.chat.windsurf.tasks.map(n=>n.status),['running','queued','running','queued'])
 assert.equal(x.harness.count(),2)
 assert.equal(x.calls[1].r.model,'m-a');assert.equal(x.calls[2].r.model,'m-b')
 await x.finish(2)
 assert.equal(x.harness.count(),1)
 assert.equal(x.calls.length,3)
 await x.finish(1)
 assert.equal(x.harness.count(),1)
 assert.match(x.calls[3].r.prompt,/Поручение b/)
 assert.equal(x.chat.windsurf.tasks[3].status,'queued')
 await x.finish(3,'Проверено B')
 assert.match(x.calls[4].r.prompt,/Проверено B/)
 assert.equal(x.merges.length,0)
 await x.finish(4)
 assert.equal(x.chat.windsurf.status,'succeeded')
 assert.deepEqual(x.merges[0].map(r=>r.taskId),['a','b','c','d'])
 assert(x.events.every(e=>e.profileId==='a'&&e.projectId==='p'&&e.chatId==='chat'))
 assert(x.receipts.at(-1).tasks.every(x=>x.status==='succeeded'))
})
test('user adds bounded next steps during active work with exact dependencies and no extra process limit',async t=>{
 const x=setup(t)
 await x.start({count:2,maxTasks:4},[node('a',1)])
 const r=x.chat.windsurf
 await assert.rejects(x.cmd('add',{text:'Bad',actorId:'1'}),/исполнитель/)
 await assert.rejects(x.cmd('add',{text:'Bad',dependsOn:['missing']}),/зависимост/)
 await assert.rejects(x.cmd('add',{text:'Bad',dependsOn:['a','a']}),/зависимост/)
 assert.equal(r.tasks.length,1)
 await x.cmd('add',{text:'Следом',actorId:1,dependsOn:['a']})
 assert.equal(r.tasks[1].status,'queued')
 await x.cmd('add',{text:'Независимо'})
 assert.equal(r.tasks[2].actorId,2)
 assert.equal(x.harness.count(),2)
 await x.cmd('add',{text:'После двух',actorId:2,dependsOn:[r.tasks[1].taskId,r.tasks[2].taskId]})
 await assert.rejects(x.cmd('add',{text:'Overflow'}),/лимит/)
 assert.equal(r.tasks.length,4)
 await x.finish(2)
 await x.finish(1)
 assert.match(x.calls[3].r.prompt,/Следом/)
 await x.finish(3)
 assert.match(x.calls[4].r.prompt,/После двух/)
 await x.finish(4)
 assert.equal(x.merges[0].length,4)
})
test('pause prevents refill, explicit retry remains bounded, cancelled dependency cannot integrate',async t=>{
 const x=setup(t)
 await x.start({count:1,maxTasks:3},[node('a',1),node('b',1,['a']),node('c',1,['b'])])
 await x.cmd('pause')
 x.calls[1].done({summary:'A',question:'Уточните'});await tick()
 assert.equal(x.calls.length,2)
 await x.cmd('retry',{taskId:'a',text:'Ответ'})
 await x.cmd('resume')
 assert.match(x.calls[2].r.prompt,/Ответ/)
 await x.finish(2)
 await x.cmd('stop',{taskId:'b'})
 assert.equal(x.harness.count(),0)
 assert.equal(x.chat.windsurf.tasks[2].status,'queued')
 await x.cmd('retry',{taskId:'b'})
 x.calls[4].done({summary:'Нет завершения'},null);await tick()
 await assert.rejects(x.cmd('retry',{taskId:'b'}),/Повтор/)
 await x.cmd('stop')
 assert.equal(x.chat.windsurf.status,'cancelled')
 assert.equal(x.merges.length,0)
})
test('interruption persists task IDs, dependencies and unknown state without replay; wrong scope fails closed',async t=>{
 const x=setup(t)
 await x.start({count:1,maxTasks:4},[node('a',1),node('b',1,['a'])])
 const r=x.chat.windsurf
 const saved=structuredClone(x.db);assert(recover(saved))
 const recovered=saved.chats[0].windsurf
 assert.equal(recovered.id,r.id);assert.equal(recovered.tasks[0].status,'unknown')
 assert.deepEqual(recovered.tasks[1].dependsOn,['a']);assert.equal(recovered.tasks[1].status,'unknown')
 assert.equal(recovered.status,'interrupted');assert.equal(recover(saved),false)
 await assert.rejects(x.wind.handle({...x.scope,profileId:'other'},'add',{runId:r.id,text:'cross'}))
 await assert.rejects(x.cmd('add',{runId:'other',text:'stale'}))
 assert.equal(r.tasks.length,2)
})
test('twelve steps and escaped report text remain within full valid integration JSON, no silent lost task',()=>{
 const blob='\\\n"'.repeat(300)
 const tasks=Array.from({length:12},(_,i)=>({taskId:'step'+i,actorId:i%3+1,role:'analysis',goal:blob.slice(0,650),output:blob.slice(0,300),
  result:{summary:'Уникальный '+i+' '+blob,files:Array(5).fill(blob.slice(0,150)),changes:Array(5).fill(blob.slice(0,150)),tests:Array(5).fill(blob.slice(0,150)),blockers:[],question:''}}))
 const original=structuredClone(tasks),reports=integrationReports(tasks)
 assert.deepEqual(tasks,original)
 const json=JSON.stringify(reports)
 assert(json.length<=24000)
 assert.deepEqual(JSON.parse(json).map(r=>r.taskId),tasks.map(t=>t.taskId))
 for(let i=0;i<reports.length;i++){
  assert(reports[i].detailsCompacted)
  assert(reports[i].report.summary.startsWith('Уникальный '+i+' '))
 }
})
test('queued step can move to another slot with a distinct model; live reassignment and invalid slot denied',async t=>{
 const x=setup(t)
 await x.start({count:2,maxTasks:3},[node('a',1),node('b',1)])
 const r=x.chat.windsurf
 const slot={model:'new-model',effort:'high',role:'review',minutes:4}
 await assert.rejects(x.cmd('assign',{taskId:'a',actorId:2,slot}),/ожидающий/)
 await assert.rejects(x.cmd('assign',{taskId:'b',actorId:3,slot}),/исполнитель/)
 await x.cmd('assign',{taskId:'b',actorId:2,slot})
 assert.equal(r.tasks[1].actorId,2)
 assert.equal(x.harness.count(),2)
 assert.equal(x.calls[2].r.model,'new-model')
 assert.equal(x.calls[2].r.effort,'high')
 assert.equal(x.calls[2].r.role,'review')
 await x.finish(2);await x.finish(1)
 assert.equal(x.merges[0].length,2)
})
test('twelve planned steps across six slots launch only two workers at once and integrate each exact ID once',async t=>{
 const x=setup(t)
 const tasks=Array.from({length:6},(_,i)=>node('first'+i,i+1)).concat(Array.from({length:6},(_,i)=>node('last'+i,i+1,['first'+i])))
 await x.start({count:6,maxTasks:12,auto:false},tasks)
 for(let i=1;i<=12;i++){
  const live=x.chat.windsurf.tasks.filter(t=>['starting','running','reviewing','stopping'].includes(t.status))
  assert.equal(x.harness.count(),Math.min(2,13-i))
  assert.equal(new Set(live.map(t=>t.actorId)).size,live.length)
  await x.finish(i)
 }
 assert.equal(x.chat.windsurf.status,'succeeded')
 assert.equal(x.calls.length,13)
 assert.deepEqual(x.merges[0].map(r=>r.taskId),tasks.map(t=>t.taskId))
})
test('automatic add prefers an actually free slot instead of one with fewer historical tasks',async t=>{
 const x=setup(t)
 await x.start({count:2,maxTasks:5},[node('a',1),node('b',1),node('c',2)])
 await x.finish(1)
 await x.finish(3)
 assert.equal(x.harness.count(),1)
 await x.cmd('add',{text:'Новый шаг после освобождения'})
 const last=x.chat.windsurf.tasks.at(-1)
 assert.equal(last.actorId,1)
 assert.equal(last.status,'running')
 await x.finish(2);await x.finish(4)
 assert.equal(x.merges[0].length,4)
})
