'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {steerInput}=require('../main/attachments')
const {PassThrough,Writable}=require('node:stream'),{EventEmitter}=require('node:events')
test('steer rejects unsupported, oversized, changed, non-canonical and duplicate inputs',t=>{
 const root=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'chatik-уточнение-')))
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
 const put=(name,data)=>fs.writeFileSync(path.join(root,name),data)
 const input=files=>steerInput(root,files,'go',(_,n)=>n==='alias.txt'?'other.txt':n)
 put('x.png','text')
 put('x.txt','abc')
 assert.deepEqual(input(['x.txt']).images,[])
 for(const a of [[],['x.png'],['alias.txt'],['unsupported.exe'],['x.txt','x.txt'],[path.join(root,'x.txt')],Array(9).fill('x.txt')])assert.throws(()=>input(a))
 fs.truncateSync(path.join(root,'x.txt'),25000001)
 assert.throws(()=>input(['x.txt']),/большой/)
 for(const f of ['a.txt','b.txt','c.txt']){put(f,'');fs.truncateSync(path.join(root,f),17000000)}
 assert.throws(()=>input(['a.txt','b.txt','c.txt']),/50 МБ/)
})
test('Codex JSONL passes localImage and waits for a matching steering receipt',async()=>{
 const child=new EventEmitter(),events=[],sent=[],cwd=path.resolve(__dirname)
 child.stdout=new PassThrough();child.stderr=new PassThrough()
 child.kill=()=>{child.stdout.end();child.emit('close',0)}
 let ready
 const started=new Promise(resolve=>ready=resolve)
 const reply=(id,result)=>child.stdout.write(JSON.stringify({id,result})+'\n')
 child.stdin=new Writable({write(data,_,cb){
  const m=JSON.parse(data);sent.push(m);cb()
  const result={initialize:{},'thread/start':{thread:{id:'t'},cwd,sandbox:{type:'readOnly'},approvalPolicy:'never'},'turn/start':{turn:{id:'u'}}}[m.method]
  if(result)setImmediate(()=>reply(m.id,result))
 }})
 const task=require('../main/agents').codex({cwd,env:{},prompt:'test',bin:'fixture',launch:()=>child,emit:e=>{events.push(e);if(e.kind==='provider-turn')ready()}})
 await started
 const p=task.steer('check',['test.png'])
 const req=sent.at(-1)
 assert.equal(req.method,'turn/steer')
 assert.equal(req.params.expectedTurnId,'u')
 assert.deepEqual(req.params.input[1],{type:'localImage',path:'test.png'})
 assert(!events.some(e=>e.kind==='steered'))
 reply(req.id,{turnId:'u'});await p
 const second=task.steer('second')
 reply(sent.at(-1).id,{turnId:'foreign'});await assert.rejects(second)
 assert.deepEqual(events.filter(e=>e.kind==='steered').map(e=>e.value),['check'])
 task.stop()
})
