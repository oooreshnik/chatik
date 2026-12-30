'use strict'
const {createProjectSession}=require('../main/project-session')
const {test}=require('node:test')
const assert=require('node:assert/strict')
const A='00000000-0000-4000-8000-000000000001', B=A.slice(0,-1)+'2'
function fixture(overrides={}) {
 const calls=[]
 const s=createProjectSession({async attach(id){
  calls.push(['attach',id])
  return {projectId:id,ready:()=>true,detach:()=>calls.push(['detach',id]),
   perform:target=>calls.push([target,id]),...overrides}
 }})
 return {s,calls}
}
test('same volume, one attachment, no implicit provider request',async()=>{
 const {s,calls}=fixture()
 const a=await s.open(A)
 assert.equal(await s.open(A),a)
 await s.run(a,'claude',{})
 s.select(a,'codex')
 assert.equal(calls.length,2)
 await assert.rejects(s.run(a,'claude',{}))
 for(const target of ['codex','terminal','preview','editor'])await s.run(a,target,{})
 assert.deepEqual(calls,['attach','claude','codex','terminal','preview','editor'].map(t=>[t,A]))
})
test('old project and queued tasks cannot follow a switch or a reopen',async()=>{
 const {s,calls}=fixture()
 const a=await s.open(A)
 const b=await s.open(B)
 await assert.rejects(s.run(a,'claude',{}))
 await s.run(b,'claude',{})
 await s.open(A)
 await assert.rejects(s.run(a,'terminal',{}))
 assert.deepEqual(calls,[['attach',A],['detach',A],['attach',B],['claude',B],['detach',B],['attach',A]])
})
test('disconnect invalidates every target, no fallback',async()=>{
 let ok=true
 const {s,calls}=fixture({ready:()=>ok})
 const a=await s.open(A)
 ok=false
 await assert.rejects(s.run(a,'claude',{}))
 ok=true
 await assert.rejects(s.run(a,'terminal',{}))
 assert.deepEqual(calls,[['attach',A]])
})
test('no simultaneous writes or switching during a request',async()=>{
 let finish
 const wait=new Promise(resolve=>{finish=resolve})
 const {s}=fixture({perform:()=>wait})
 const a=await s.open(A)
 const request=s.run(a,'claude',{})
 await assert.rejects(s.run(a,'terminal',{}))
 await assert.rejects(s.close())
 await assert.rejects(s.open(B))
 assert.throws(()=>s.select(a,'codex'))
 finish('done')
 assert.equal(await request,'done')
 await s.close()
})
test('deny paths, fake handles, unknown targets and missing engine',async()=>{
 const {s,calls}=fixture()
 for(const id of ['../test',null,undefined,'C:/docs'])await assert.rejects(s.open(id))
 const a=await s.open(A)
 await assert.rejects(s.run({...a},'terminal',{}))
 await assert.rejects(s.run(a,'shell',{}))
 assert.deepEqual(calls,[['attach',A]])
 await assert.rejects(createProjectSession({attach:()=>null}).open(A))
})
test('reject mismatched volume and failed detach',async()=>{
 const {s,calls}=fixture({projectId:B,detach:()=>{throw Error('disconnect failed')}})
 await assert.rejects(s.open(A))
 await assert.rejects(s.open(B))
 assert.deepEqual(calls,[['attach',A]])
})
test('concurrent opens cannot attach multiple guests',async()=>{
 const {s,calls}=fixture()
 const first=s.open(A)
 await assert.rejects(s.open(B))
 await first
 assert.deepEqual(calls,[['attach',A]])
})
test('failed operation requires a fresh session',async()=>{
 const {s}=fixture({perform:()=>{throw Error('guest failed')}})
 const ticket=await s.open(A)
 await assert.rejects(s.run(ticket,'claude',{}),/guest failed/)
 await assert.rejects(s.run(ticket,'editor',{}),/заново/)
 assert.notEqual(await s.open(A),ticket)
})
