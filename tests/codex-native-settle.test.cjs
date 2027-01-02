'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const path=require('node:path'),fs=require('node:fs')
const {spawn}=require('node:child_process'),{EventEmitter}=require('node:events')
const {PassThrough,Writable}=require('node:stream')
const {codex}=require('../main/agents')
const {createChatActivity}=require('../main/chat-activity')
const {admission}=require('../main/turn-admission')
const tick=()=>new Promise(resolve=>setImmediate(resolve))
const cwd=process.cwd()
const cleanEnv=()=>Object.fromEntries(Object.entries(process.env).filter(([k])=>/^(?:SystemRoot|WINDIR|PATH|TEMP|TMP|COMSPEC|PATHEXT)$/i.test(k)))
test('actual native process close retains overlapping writer admission after terminal receipt',async t=>{
 let child
 // Keep the synthetic writable app server alive after sending its terminal receipt.
 // No network access, no profiles, no workspace file writes.
 const script="const r=require('node:readline').createInterface({input:process.stdin});const send=v=>process.stdout.write(JSON.stringify(v)+'\\n');r.on('line',l=>{const m=JSON.parse(l);if(m.method==='initialize')send({id:m.id,result:{}});else if(m.method==='thread/start')send({id:m.id,result:{thread:{id:'thread'},cwd:m.params.cwd,sandbox:{type:'workspaceWrite'},approvalPolicy:'on-request'}});else if(m.method==='turn/start'){send({id:m.id,result:{turn:{id:'turn'}}});setImmediate(()=>send({method:'turn/completed',params:{threadId:'thread',turn:{id:'turn',status:'completed'}}}))}}).on('close',()=>setTimeout(()=>process.exit(0),450));"
 const task=codex({cwd,env:cleanEnv(),prompt:'synthetic only',writable:true,emit(){},bin:'fixture',launch:(_bin,_args,opts)=>child=spawn(process.execPath,['-e',script],{...opts,stdio:['pipe','pipe','pipe']})})
 t.after(()=>{if(child&&child.exitCode===null&&child.signalCode===null)child.kill()})
 const registry=createChatActivity(()=>{},3)
 const queue=admission({limit:3,active:()=>registry.items(),notify(){}})
 const input={profileId:'fixture',projectId:'p',chatId:'old',turnId:'one',root:cwd,executionRoot:cwd,write:true,provider:'codex'}
 const row=registry.begin({...input,label:'old'})
 let entered=false
 const other=queue.reserve({...input,chatId:'new',turnId:'two',root:path.join(cwd,'nested'),executionRoot:path.join(cwd,'nested')}).then(r=>{entered=true;return r})
 const retired=task.settled.then(()=>{registry.end(row,'completed');queue.pump()})
 assert.equal(await task.done,'')
 await tick()
 assert.equal(entered,false);assert.equal(registry.count(),1);assert.equal(child.exitCode,null)
 await retired
 assert.notEqual(child.exitCode,null)
 const reservation=await other
 assert.equal(entered,true)
 reservation.release()
})
test('unconfirmed interrupt timeout and kill attempt cannot manufacture native settlement',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const child=new EventEmitter(),events=[]
 let kills=0,turnReady
 const ready=new Promise(r=>turnReady=r)
 child.stdout=new PassThrough();child.stderr=new PassThrough()
 const answer=m=>setImmediate(()=>child.stdout.write(JSON.stringify(m)+'\n'))
 child.stdin=new Writable({write(data,_,callback){
  const m=JSON.parse(data)
  if(m.method==='initialize')answer({id:m.id,result:{}})
  else if(m.method==='thread/start')answer({id:m.id,result:{thread:{id:'thread'},cwd,sandbox:{type:'workspaceWrite'},approvalPolicy:'on-request'}})
  else if(m.method==='turn/start')answer({id:m.id,result:{turn:{id:'turn'}}})
  else if(m.method==='turn/interrupt')answer({id:m.id,result:{}})
  callback()
 }})
 child.kill=()=>{kills++;return true} // request accepted; no exit/close receipt
 const task=codex({cwd,env:{},prompt:'synthetic only',writable:true,bin:'fixture',launch:()=>child,emit:e=>{events.push(e);if(e.kind==='provider-turn')turnReady()}})
 let settled=false;task.settled.then(()=>settled=true)
 try{
  await ready
  task.stop()
  t.mock.timers.tick(6000)
  assert.ok(await task.done)
  await tick()
  assert.equal(settled,false)
  t.mock.timers.tick(1600)
  assert.ok(kills>0);await tick();assert.equal(settled,false)
  t.mock.timers.tick(6000)
  assert.ok(events.some(e=>e.kind==='warning'&&e.message.includes('workspace remains locked')))
  child.emit('exit',0);await tick();assert.equal(settled,false)
  child.emit('close',0);await task.settled;assert.ok(settled)
  assert.equal(events.some(e=>e.kind==='provider-terminal'),false)
 }finally{
  child.stdout.end();child.stderr.end();child.emit('close',0)
 }
})
test('workspace uses process settlement for send and stop before its final root release',()=>{
 const source=fs.readFileSync(path.join(__dirname,'../main/workspace.js'),'utf8')
 assert.match(source,/settled\(\)\{return task\?\.settled\|\|task\?\.done\}/)
 assert.match(source,/reply\.error=await \(task\.settled\|\|task\.done\)[\s\S]*?await releaseRoot\?\.\(\)/)
})
