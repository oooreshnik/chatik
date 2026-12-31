'use strict'
// Two real Electron processes, guarded preload -> workspace.send. Only the
// license, network and model are fixtures. No remote control opt-in.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const assert=require('node:assert/strict'),{spawn}=require('node:child_process')
const {setTimeout:wait}=require('node:timers/promises')
const wp=require('../main/working-profiles')
const tmp=fs.realpathSync.native(os.tmpdir()),prefix='chatik-control-e2e-Чатик Preview 2.3-'
const base=fs.mkdtempSync(path.join(tmp,prefix)),registry=wp.registry(base)
const children=[]
function start(role,name){
 const {id}=registry.handle('create',{name},'primary',()=>true),home=registry.profileDir(id)
 const env={...wp.isolatedEnv(home,process.env),ND_CONTROL_MINIMAL:'1',CHATIK_CONTROL_FIXTURE_ROOT:base,CHATIK_CONTROL_ROLE:role}
 const child=spawn(require('electron'),[require.resolve('./profile-control-desktop-process.cjs'),'--chatik-profile='+id],{env,windowsHide:true,stdio:'ignore'})
 children.push(child)
 const file=name=>path.join(home,name)
 async function read(name){
  const end=Date.now()+85000
  while(Date.now()<end){
   if(fs.existsSync(file(name)))return JSON.parse(fs.readFileSync(file(name),'utf8'))
   if(child.exitCode!==null||fs.existsSync(file('result-fixture.json')))break
   await wait(100)
  }
  const stage=fs.existsSync(file('stage-fixture.txt'))?fs.readFileSync(file('stage-fixture.txt'),'utf8'):'startup'
  throw Error(role+' failed at '+stage+' waiting for '+name)
 }
 return {id,child,async started(){
  const task=await read('actual-task.json')
  assert(task.writable&&task.prompt.includes('Привет'))
  assert.equal(fs.readFileSync(path.join(task.cwd,'fixture-produced.txt'),'utf8'),role)
  return task.cwd
 },async finish(){
  fs.writeFileSync(file('finish-fixture'),'1')
  assert.equal((await read('result-fixture.json')).passed,true)
 }}
}
async function run(){
 const a=start('local-a','Разработка'),rootA=await a.started()
 const b=start('local-b','Проверка'),rootB=await b.started()
 assert.notEqual(rootA,rootB)
 const wire=require('../main/shared-profile-transport').createSharedTransportSafe({base})
 const leases=()=>JSON.parse(wire.decryptString(fs.readFileSync(path.join(base,'profile-root-lease-v1','leases.bin')))).leases
 const active=leases()
 assert.equal(active.length,2)
 for(const [profile,root] of [[a,rootA],[b,rootB]])assert(active.some(r=>r.profileId===profile.id&&r.root===root&&!r.readonly))
 await b.finish()
 assert.deepEqual(leases().map(r=>r.profileId),[a.id])
 await a.finish()
 assert.deepEqual(leases(),[])
 console.log('PASS Electron: two independent ordinary sends, concurrent private leases, separate completion')
}
run().catch(e=>{console.error(e.message);process.exitCode=1}).finally(async()=>{
 for(const c of children)if(c.exitCode===null){const closed=new Promise(resolve=>c.once('close',resolve));c.kill();await closed}
 const real=fs.realpathSync.native(base)
 if(real===base&&path.dirname(real)===tmp&&path.basename(real).startsWith(prefix))fs.rmSync(real,{recursive:true,force:true,maxRetries:3})
})
