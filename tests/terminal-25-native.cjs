'use strict'
// Manual Windows smoke, production registry and two real ConPTY processes.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {terminals}=require('../main/terminal-registry')
const pty=require('node-pty')
const base=fs.mkdtempSync(path.join(os.tmpdir(),'chatik-pty-'))
const owner={},out=new Map(),exited=new Set(),released=new Set(),events=[]
const registry=terminals(e=>{
 events.push(e)
 if(e.kind==='pty')out.set(e.terminalId,(out.get(e.terminalId)||'')+e.value)
 if(e.kind==='exit')exited.add(e.terminalId)
})
async function until(test,label){
 const deadline=Date.now()+15000
 while(!test()){
  if(Date.now()>deadline)throw Error('Timeout '+label)
  await new Promise(resolve=>setTimeout(resolve,30))
 }
}
function open(name){
 const root=path.join(base,name)
 fs.mkdirSync(root)
 const {SystemRoot}=process.env
 return registry.open({owner,profileId:'fixture',projectId:name,chatId:'chat-'+name,root,shell:'cmd',
  spawn:()=>pty.spawn(path.join(SystemRoot,'System32','cmd.exe'),['/d','/q','/k','prompt $G'],{
   cwd:root,env:{SystemRoot,PATH:path.join(SystemRoot,'System32')},cols:180,rows:24}),
  release:()=>released.add(name)})
}
async function smoke(){
 const a=open('first-project'),b=open('second-project')
 const read=scope=>out.get(scope.terminalId)||''
 const write=(scope,value)=>assert(registry.send(owner,'stdin',{...scope,value:value+'\r'}))
 assert.equal(registry.send({},'stdin',{...b,value:'echo wrong\r'}),false)
 write(a,'echo ACTIVE_A_%CD%');write(b,'echo ACTIVE_B_%CD%')
 await until(()=>read(a).includes('ACTIVE_A_'+a.root)&&read(b).includes('ACTIVE_B_'+b.root),'two scoped cwd outputs')
 assert(registry.send(owner,'resize',{...b,cols:130,rows:30}))
 assert(registry.send(owner,'close',a))
 await until(()=>exited.has(a.terminalId)&&released.has(a.projectId),'first exit')
 assert.equal(registry.send(owner,'stdin',{...a,value:'echo late\r'}),false)
 assert.equal(registry.size,1)
 write(b,'echo SECOND_STILL_RUNNING')
 await until(()=>read(b).includes('SECOND_STILL_RUNNING'),'second alive')
 assert(!read(a).includes('ACTIVE_B_'));assert(!read(b).includes('ACTIVE_A_'))
 assert(registry.send(owner,'close',b))
 await until(()=>exited.has(b.terminalId)&&released.size===2,'second exit')
 assert.equal(registry.size,0)
 for(const event of events){
  const expected=event.terminalId===a.terminalId?a:b
  for(const key of Object.keys(expected))assert.equal(event[key],expected[key])
 }
 console.log('PASS two real Windows PTYs: scoped cwd, output, owner, resize, independent close and release')
}
smoke().finally(async()=>{
 registry.closeAll()
 await until(()=>!registry.size,'cleanup')
 for(const name of ['first-project','second-project'])if(fs.existsSync(path.join(base,name)))fs.rmdirSync(path.join(base,name))
 fs.rmdirSync(base)
}).catch(err=>{console.error(err);process.exitCode=1})
