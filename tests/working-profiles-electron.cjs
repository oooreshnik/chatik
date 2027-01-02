'use strict'
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{spawn}=require('node:child_process')
const wp=require('../main/working-profiles')
const fixture=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'chatik-profile-electron-'))
const home=path.join(fixture,'Копия 2.5')
fs.mkdirSync(home)
// Optional compatibility test. Only use the known, tracked 2.2 registry code
// and synthetic files. Never read or migrate the installed application's data.
const legacy=process.env.QA25_FROM_22==='1'
const snapshots=new Map()
function seed22(){
 const {randomUUID}=require('node:crypto'),{execFileSync}=require('node:child_process')
 const revision='ab3ed5cde7f6fd47ddd3992a143508ea0fbeb93f'
 const old=path.join(fixture,'Исходный 2.2'),modules=path.join(fixture,'modules')
 fs.mkdirSync(old);fs.mkdirSync(modules)
 for(const name of ['working-profiles','profile-identity-contract','theme-palettes','proxy-connection-check','route']){
  const contents=execFileSync('git',['show',revision+':main/'+name+'.js'],{cwd:__dirname,windowsHide:true})
  fs.writeFileSync(path.join(modules,name+'.js'),contents)
 }
 const r=require(path.join(modules,'working-profiles')).registry(old)
 const pin={id:randomUUID(),country:'DE'}
 const second=r.handle('create',{id:randomUUID(),name:'Тестовый второй',routeBinding:pin},'primary',()=>true)
 for(const id of ['primary',second.id]){
  const dir=r.profileDir(id,{create:true})
  const route=id==='primary'?{id:randomUUID(),country:'DE'}:pin
  fs.writeFileSync(path.join(dir,'settings.json'),JSON.stringify({routeRequired:true,assignedRoute:route,routeEnc:'fixture-'+id}))
  fs.writeFileSync(path.join(dir,'workspace-v1.bin'),'synthetic history '+id)
  fs.mkdirSync(path.join(dir,'codex-home'),{recursive:true})
  fs.writeFileSync(path.join(dir,'codex-home','auth.json'),'synthetic auth '+id)
 }
 // Copy each fixture file using the exact Unicode path. On Windows the
 // recursive cpSync path in Node 22.22.2 also created a mojibake directory.
 for(const file of fs.readdirSync(old,{recursive:true})){
  const source=path.join(old,file)
  if(fs.statSync(source).isFile()){
   const bytes=fs.readFileSync(source)
   const copy=path.join(home,file)
   fs.mkdirSync(path.dirname(copy),{recursive:true})
   fs.writeFileSync(copy,bytes,{flag:'wx'})
   snapshots.set(source,bytes);snapshots.set(copy,bytes)
  }
 }
 assert.equal(snapshots.size,14)
 assert.deepEqual(wp.registry(home).get(second.id).routeBinding,pin)
 return second
}
const registry=wp.registry(home)
const p=legacy?seed22():registry.handle('create',{name:'Fixture secondary'},'primary',()=>true),dir=registry.profileDir(p.id)
const exe=path.resolve(__dirname,'../node_modules/electron/dist/electron.exe'),entry=path.join(__dirname,'working-profiles-process.cjs')
const running=[]
function start(id){
 const proc=spawn(exe,[entry,'--chatik-profile='+id],{env:{...wp.launchEnv(process.env),CHATIK_PROFILE_TEST_HOME:home,CHECK_ASAR:process.env.CHECK_ASAR==='1'?'1':'0'},windowsHide:true,stdio:'ignore'})
 proc.on('error',()=>{});running.push(proc);return proc
}
const wait=ms=>new Promise(r=>setTimeout(r,ms))
async function until(test,description,timeout=16000){const limit=Date.now()+timeout;while(Date.now()<limit){if(test())return;await wait(100)}throw Error(description)}
function count(base){try{return fs.readFileSync(path.join(base,'fixture-task.log'),'utf8').trim().split('\n').filter(Boolean).length}catch{return 0}}
async function quit(proc,base){
 fs.writeFileSync(path.join(base,'fixture-stop'),'1')
 await until(()=>proc.exitCode!==null,'fixture process did not stop')
 assert.equal(proc.exitCode,0)
}
;(async()=>{
 const primary=start('primary')
 await until(()=>count(home)>=3,'primary failed to start')
 const secondary=start(p.id),baseline=count(home)
 await until(()=>count(dir)>=3&&count(home)>baseline+1,'both independent process jobs did not advance')
 assert.equal(primary.exitCode,null);assert.equal(secondary.exitCode,null)
 assert.equal(registry.list('primary').filter(x=>x.running).length,2)
 const before=count(home)
 await quit(secondary,dir)
 await until(()=>count(home)>before+1,'primary task did not continue after secondary exit')
 await quit(primary,home)
 if(legacy){
  for(const [file,original] of snapshots)assert.deepEqual(fs.readFileSync(file),original)
  assert.equal(wp.registry(home).list('primary').length,2)
  console.log('PASS 2.2 registry copy, two profiles, original and copied pins, history and synthetic auth unchanged')
 }
 console.log('PASS: two real Electron process locks, independent userData/sessionData, parallel synthetic tasks; secondary exit leaves primary running.')
})().catch(err=>{console.error(err);process.exitCode=1}).finally(async()=>{
 for(const proc of running)if(proc.exitCode===null)proc.kill()
 await wait(800)
 // only this fixture-specific root created above
 fs.rmSync(fixture,{recursive:true,force:true,maxRetries:4,retryDelay:250})
})
