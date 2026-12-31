'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {coordinator,settings,parsePlan,recover}=require('../main/windsurf')
const {createSubagentHarness,updateRecord}=require('../main/subagent-harness')
const tick=()=>new Promise(setImmediate)
const tasks=[1,2,3].map(slot=>({slot,taskId:'t'+slot,goal:'Задача '+slot,output:'Проверить '+slot,dependsOn:slot===3?['t1','t2']:[]}))
function setup(t){
 const chat={id:'chat',projectId:'p'},db={chats:[chat]},scope={db,chat,profileId:'a',root:'root',projectId:'p',chatId:'chat',accountStamp:'test'}
 const calls=[],events=[],merges=[],state={allowed:true,selected:true,approve:true}
 const alive=s=>s===scope&&state.allowed
 const harness=createSubagentHarness({resolveScope:()=>scope,alive,confirm:async()=>state.approve,persist:(_,r)=>updateRecord(chat,r),emit(){},
  launch:async(s,r,{emit})=>{
   const {promise,resolve}=Promise.withResolvers()
   const task={done:promise,stop:()=>{emit({kind:'provider-terminal',terminal:true,status:'cancelled'});resolve('stop')},steer:async text=>{task.note=text}}
   calls.push({r,task,done:(result,status='completed')=>{
    emit({kind:'text',value:JSON.stringify(result)})
    emit({kind:'tokens',input:12,output:4})
    if(status)emit({kind:'provider-terminal',terminal:true,status})
    resolve('')
   }})
   emit({kind:'provider-turn'})
   return {task}
  }
 })
 const selection=(model,effort)=>{if(model==='missing')throw Error('model');return {model,effort}}
 const wind=coordinator({harness,alive,selected:()=>state.selected,available:()=>true,selection,save(){},emit:e=>events.push(e),confirm:async()=>true,
  integrate:async(s,r,reports,guard,started)=>{assert(guard());assert.equal(harness.count(),0);started();merges.push(reports);return {ok:true}}})
 t.after(()=>wind.shutdown())
 const cmd=async(op,a={})=>{const x=await wind.handle(scope,op,{runId:chat.windsurf?.id,...a});await tick();return x}
 const start=async()=>{await cmd('start',{goal:'Собрать сайт'});calls[0].done({tasks});await tick()}
 return {chat,db,cmd,start,calls,events,merges,state,harness,wind,scope}
}
test('DAG rejects cycles, missing dependencies, invalid models and extra workers',()=>{
 const cfg=settings({},(model,effort)=>({model,effort}))
 assert.throws(()=>parsePlan(JSON.stringify({tasks:[{...tasks[0],dependsOn:['t3']},...tasks.slice(1)]}),cfg,'x'),/Цикл/)
 assert.throws(()=>parsePlan(JSON.stringify({tasks:[tasks[2]]}),cfg,'x'))
 assert.throws(()=>settings({count:7},()=>({})))
 assert.throws(()=>settings({lead:{model:'custom'}},()=>({model:'',effort:''})))
})
test('real harness runs two independent steps, waits for both, then integrates three scoped reports',async t=>{
 const x=setup(t);await x.start()
 assert.equal(x.harness.count(),2)
 await x.cmd('steer',{taskId:'t1',text:'Светлая тема'})
 assert.equal(x.calls[1].task.note,'Светлая тема')
 x.calls[2].done({summary:'B'});await tick();assert.equal(x.calls.length,3)
 x.calls[1].done({summary:'A'});await tick();assert.equal(x.calls.length,4)
 assert.match(x.calls[3].r.prompt,/\["A","B"\]/)
 x.calls[3].done({summary:'C'});await tick()
 assert.equal(x.chat.windsurf.status,'succeeded');assert.equal(x.merges[0].length,3)
 assert.equal(x.chat.windsurf.tasks[0].usage.input,12)
 assert(x.events.every(e=>e.profileId==='a'&&e.chatId==='chat'))
})
test('blocker, lost terminal, retry once, pause and team cancellation',async t=>{
 const x=setup(t);await x.start()
 x.calls[1].done({summary:'A',question:'Какой цвет?'})
 x.calls[2].done({summary:'B'},null);await tick()
 const r=x.chat.windsurf
 assert.deepEqual(r.tasks.map(t=>t.status),['blocked','unknown','queued'])
 await x.cmd('pause');await x.cmd('retry',{taskId:'t1',text:'Синий'})
 assert.equal(x.calls.length,3)
 await x.cmd('resume');assert.match(x.calls[3].r.prompt,/Синий/)
 x.calls[3].done({},'failed');await tick()
 await assert.rejects(x.cmd('retry',{taskId:'t1'}))
 await x.cmd('stop');assert.equal(r.status,'cancelled');assert.equal(x.merges.length,0)
})
test('stop only one child, forbid cross-scope and stale requests, never replay on restart',async t=>{
 const x=setup(t);await x.start()
 await assert.rejects(x.cmd('stop',{runId:'other'}))
 await assert.rejects(x.wind.handle({...x.scope,profileId:'other'},'state',{}))
 await x.cmd('stop',{taskId:'t2'})
 assert.equal(x.harness.count(),1)
 const copy=structuredClone(x.db);assert(recover(copy));assert(!recover(copy))
 assert.equal(copy.chats[0].windsurf.tasks[0].status,'unknown')
 await x.cmd('stop');assert.equal(x.harness.count(),0)
 assert.equal(x.chat.windsurf.status,'cancelled');assert.equal(x.merges.length,0)
})
test('invalid model and declined native approval launch no processes',async t=>{
 const x=setup(t)
 await assert.rejects(x.cmd('start',{goal:'goal',config:{slots:[{model:'missing'}]}}))
 x.state.approve=false;await x.cmd('start',{goal:'goal'})
 assert.equal(x.calls.length,0);assert.equal(x.chat.windsurf.status,'blocked')
})
test('auto solo uses one integration, role settings persist per project',async t=>{
 const x=setup(t);await x.cmd('settings',{config:{slots:[{name:'Мастер'}]}})
 assert.equal((await x.cmd('state')).config.slots[0].name,'Мастер')
 await x.cmd('start',{goal:'goal'});x.calls[0].done({tasks:[]});await tick()
 assert.deepEqual(x.merges,[[]]);assert.equal(x.chat.windsurf.status,'succeeded')
})
test('usage threshold cancels a reader and prevents integration',async t=>{
 const x=setup(t)
 await x.cmd('start',{goal:'goal',config:{count:1,slots:[{tokens:10}]}})
 x.calls[0].done({tasks:[tasks[0]]});await tick()
 x.calls[1].done({summary:'A'});await tick()
 const node=x.chat.windsurf.tasks[0]
 assert.equal(node.status,'cancelled');assert.match(node.reason,/токенов/)
 assert.equal(x.merges.length,0)
})
test('six independent jobs respect the profile ceiling and do not replay finished tasks',async t=>{
 const x=setup(t)
 await x.cmd('start',{goal:'goal',config:{count:6,auto:false}})
 x.calls[0].done({tasks:Array.from({length:6},(_,i)=>({...tasks[0],slot:i+1,taskId:'t'+(i+1)}))})
 await tick()
 for(let i=1;i<=6;i++){
  assert.equal(x.harness.count(),Math.min(2,7-i))
  x.calls[i].done({summary:'A'+i});await tick()
 }
 assert.equal(x.merges[0].length,6)
 assert.equal(x.calls.length,7)
})

test('switching the UI project preserves the authorized team until integration',async t=>{
 const x=setup(t);await x.start();x.state.selected=false
 x.calls[1].done({summary:'A'});x.calls[2].done({summary:'B'});await tick()
 assert.equal(x.calls.length,4)
 x.calls[3].done({summary:'C'});await tick()
 assert.equal(x.merges.length,1);assert.equal(x.chat.windsurf.status,'succeeded')
})
