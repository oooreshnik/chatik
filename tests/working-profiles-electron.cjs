'use strict'
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{spawn}=require('node:child_process')
const wp=require('../main/working-profiles')
const home=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'chatik-profile-electron-'))
const registry=wp.registry(home)
const p=registry.handle('create',{name:'Fixture secondary'},'primary',()=>true),dir=registry.profileDir(p.id)
const exe=path.resolve(__dirname,'../node_modules/electron/dist/electron.exe'),entry=path.join(__dirname,'working-profiles-process.cjs')
const running=[]
function start(id){
 const proc=spawn(exe,[entry,'--chatik-profile='+id],{env:{...wp.launchEnv(process.env),CHATIK_PROFILE_TEST_HOME:home},windowsHide:true,stdio:'ignore'})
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
 console.log('PASS: two real Electron process locks, independent userData/sessionData, parallel synthetic tasks; secondary exit leaves primary running.')
})().catch(err=>{console.error(err);process.exitCode=1}).finally(async()=>{
 for(const proc of running)if(proc.exitCode===null)proc.kill()
 await wait(800)
 // only this fixture-specific root created above
 fs.rmSync(home,{recursive:true,force:true,maxRetries:4,retryDelay:250})
})
