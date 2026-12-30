'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {createSubagentHarness,updateRecord,records,recoverHistory}=require('../main/subagent-harness')
const wait=()=>new Promise(setImmediate)
function fixture(){
 const db={chats:[{id:'chat',projectId:'project',subagents:[]}]},chat=db.chats[0],scope={db,chat,profileId:'profile',projectId:'project',chatId:'chat',root:'root',accountStamp:'proof',parentTurnId:'parent',model:'gpt-test',effort:'low'}
 let selected=true,allowed=true,approve=true,confirmCount=0,launchCount=0
 const events=[],tasks=new Map()
 const harness=createSubagentHarness({resolveScope:()=>selected?scope:null,alive:s=>allowed&&s.db===db,confirm:async()=>{confirmCount++;return approve},persist:(s,r)=>updateRecord(s.chat,r),emit:(_s,e)=>events.push(e),
 launch:async(_s,row,opts)=>{launchCount++;let resolve;const done=new Promise(r=>resolve=r);const task={done,stop(){opts.emit({kind:'provider-terminal',terminal:true,status:'cancelled'});resolve('stopped')},respond(){throw Error('unexpected approval')}};tasks.set(row.id,{task,emit:opts.emit,resolve});opts.emit({kind:'provider-turn',turnId:'fixture'});return {task}}
 })
 return {db,chat,scope,harness,events,tasks,setSelected:v=>selected=v,setAllowed:v=>allowed=v,setApprove:v=>approve=v,counts:()=>({confirmCount,launchCount})}
}
const intent={chatId:'chat',projectId:'project',parentTurnId:'parent',role:'review',prompt:'Review the selected project'}
test('two actual child runtimes, scoped confirmation, real text/terminal, independent cancellation',async()=>{
 const f=fixture(),a=await f.harness.start(intent,{source:'parent'}),b=await f.harness.start({...intent,role:'test'},{source:'parent'})
 await wait();assert.equal(f.counts().launchCount,2);assert.equal(f.harness.count(),2);assert.notEqual(a.child.id,b.child.id)
 await assert.rejects(f.harness.start(intent))
 const ta=f.tasks.get(a.child.id),tb=f.tasks.get(b.child.id)
 ta.emit({kind:'text',value:'First result'});tb.emit({kind:'text',value:'Second partial'})
 ta.emit({kind:'live-work',event:{type:'command',phase:'completed',itemId:'id',raw:'SECRET',outputBytes:4}})
 assert.throws(()=>f.harness.stop({...f.scope,chatId:'other'},b.child.id))
 f.harness.stop(f.scope,b.child.id);await wait()
 assert.equal(f.harness.count(),1);assert.equal(records(f.chat).find(x=>x.id===b.child.id).status,'cancelled')
 ta.emit({kind:'provider-terminal',terminal:true,status:'completed'});ta.resolve('');await wait()
 const result=f.harness.parentResult(f.scope,a.child.id);assert.equal(result.status,'completed');assert.equal(result.result,'First result');assert(result.terminalVerified)
 assert(!JSON.stringify(records(f.chat)).includes('SECRET'));assert.equal(f.harness.count(),0)
 assert.throws(()=>f.harness.parentResult({...f.scope,parentTurnId:'another'},a.child.id))
})
test('decline no runtime, scope revoke blocks start, missing terminal stays unknown and no restart',async()=>{
 const f=fixture();f.setApprove(false);assert((await f.harness.start(intent)).cancelled);assert.equal(f.counts().launchCount,0)
 f.setApprove(true);f.setSelected(false);await assert.rejects(f.harness.start(intent));assert.equal(f.counts().launchCount,0)
 f.setSelected(true);const {child}=await f.harness.start(intent);await wait();f.tasks.get(child.id).resolve('');await wait()
 assert.equal(records(f.chat)[0].status,'unknown');assert.equal(records(f.chat)[0].terminalVerified,false)
 f.chat.subagents[0].status='running';assert(recoverHistory(f.db));assert.equal(records(f.chat)[0].status,'unknown')
})
