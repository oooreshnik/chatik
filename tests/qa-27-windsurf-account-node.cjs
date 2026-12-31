'use strict'
// Real work:call IPC route + workspace save/load, not Windows/native DPAPI.
// Electron, provider and protected-route request are synthetic; no network.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict')
const Module=require('node:module'),{EventEmitter}=require('node:events'),{randomUUID}=require('node:crypto')
const home=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'chatik27-workspace-'))
fs.mkdirSync(path.join(home,'sessionData'))
const app=Object.assign(new EventEmitter(),{getPath:()=>home,getVersion:()=>require('../package.json').version,getAppPath:()=>path.resolve(__dirname,'..'),whenReady:async()=>{},setPath(){},commandLine:{appendSwitch(){}}})
const electron={app,nativeImage:null,dialog:{showOpenDialog:async()=>({canceled:true})},safeStorage:{isEncryptionAvailable:()=>true,encryptString:t=>Buffer.from('fixture-sealed:'+Buffer.from(t).toString('base64')),decryptString:b=>Buffer.from(b.toString().slice('fixture-sealed:'.length),'base64').toString()},ipcMain:new EventEmitter(),session:{},shell:{},Notification:{isSupported:()=>false}}
const originalLoad=Module._load
Module._load=function(name,...args){if(name==='electron')return electron;if(name==='node-pty')throw Error('Native PTY not part of this fixture');return originalLoad.call(this,name,...args)}
const mod=name=>require(path.join(__dirname,'../main',name))
const handlers={},wc={id:1,isDestroyed:()=>false,mainFrame:{},send(){}},foreign={id:2,isDestroyed:()=>false,mainFrame:{},send(){}}
const call=(op,a={},sender=wc)=>handlers['work:call']({sender,senderFrame:sender.mainFrame},op,a)
let actor
async function scenario(){
 const runs=[];let loginCalls=0,pendingConsent=null
 electron.dialog.showMessageBox=async(_,opts)=>pendingConsent&&opts.title==='Windsurf'?pendingConsent.promise:{response:1}
 mod('route').via=async()=>({status:200,text:async()=>''})
 Object.assign(mod('codex'),{binary:()=> 'fixture',status:async()=>({signed:true}),controller:()=>({busy:()=>false,stop(){},cancelLimits:async()=>{},selection:()=>({model:'',effort:''}),handle:async(op)=>{if(op==='codex:login'||op==='codex:logout')loginCalls++;return null}})})
 mod('agents').codex=({emit,writable})=>{
  assert.equal(writable,false);const turnId=randomUUID(),threadId=randomUUID();let release
  const done=new Promise(r=>release=r),row={stopped:false,partial(text){emit({kind:'text',value:text})},finish(result){emit({kind:'text',value:JSON.stringify(result)});emit({kind:'provider-terminal',threadId,turnId,status:'completed',terminal:true});release('')}}
  runs.push(row);emit({kind:'session',value:threadId});emit({kind:'provider-turn',threadId,turnId})
  return {done,stop:()=>{row.stopped=true;emit({kind:'provider-terminal',threadId,turnId,status:'cancelled',terminal:true});release('')},respond(){}}
 }
 actor=mod('workspace').workspace({guard:(op,fn)=>handlers[op]=fn,win:()=>({webContents:wc}),backend:'fixture',proxyUrl:()=> 'http://localhost:1',proxy:()=>({type:'http',host:'localhost',port:1}),localTest:()=>true,isAuthorized:()=>true,loadSettings:()=>({}),saveSettings(){}})
 const authHome=mod('codex').environment(home,{}).CODEX_HOME;fs.mkdirSync(authHome,{recursive:true});fs.writeFileSync(path.join(authHome,'auth.json'),'fixture only')
 const {root}=await call('state'),chat=await call('chat:create',{root,title:'Team account'})
 const select=async()=>call('artifact:view',{root,chatId:chat.id,projectId:chat.projectId,profile:'primary',epoch:randomUUID()})
 await select()
 const scope={profileId:'primary',projectId:chat.projectId,chatId:chat.id}
 const state=()=>call('windsurf:state',scope)
 async function until(fn){for(let i=0;i<200;i++){if(await fn())return;await new Promise(r=>setTimeout(r,10))}throw Error('fixture timeout')}
 const first=await call('windsurf:start',{...scope,runId:null,goal:'Fixture',write:false,config:{count:1,maxTasks:2}})
 const runId=first.run.id;await until(()=>runs.length===1)
 await call('windsurf:pause',{...scope,runId})
 runs[0].finish({tasks:[{taskId:'a',slot:1,goal:'Inspect',output:'report',dependsOn:[]}]})
 await until(async()=>{const r=(await state()).run;return r.plan.status==='succeeded'&&r.status==='paused'})
 await call('codex:logout',{});assert.equal(loginCalls,1)
 // The UI's cached artifact selection is stale after logout; opening state must
 // reject until the actual same chat is rebound, then expose its existing run.
 await assert.rejects(state(),/Исходный чат/)
 await select()
 const after=(await state()).run
 await assert.rejects(call('windsurf:resume',{...scope,runId}),'Old run must not resume in new account')
 assert.equal(after.status,'cancelled');assert.equal(runs.length,1)
 const second=await call('windsurf:start',{...scope,runId,goal:'Second fixture',write:false,config:{count:1,maxTasks:2}})
 const secondId=second.run.id;await until(()=>runs.length===2)
 await call('windsurf:pause',{...scope,runId:secondId})
 runs[1].finish({tasks:[{taskId:'b',slot:1,goal:'Inspect',output:'report',dependsOn:[]}]})
 await until(async()=>{const r=(await state()).run;return r.plan.status==='succeeded'&&r.status==='paused'})
 fs.writeFileSync(path.join(authHome,'auth.json'),'new fixture metadata, no secret')
 await assert.rejects(call('windsurf:resume',{...scope,runId:secondId}))
 assert.equal((await state()).run.status,'interrupted');assert.equal(runs.length,2)
 const third=await call('windsurf:start',{...scope,runId:secondId,goal:'Active fixture',write:false})
 await until(()=>runs.length===3)
 runs[2].partial('already persisted local partial');await until(async()=>((await call('state')).chats.find(c=>c.id===chat.id).subagents.at(-1)?.result==='already persisted local partial'))
 fs.writeFileSync(path.join(authHome,'auth.json'),'changed while active')
 // No UI state access or provider event after revocation: watchdog must stop a silent child.
 await until(()=>runs[2].stopped)
 assert.equal((await state()).run.status,'interrupted')
 const stopped=(await call('state')).chats.find(c=>c.id===chat.id).subagents.at(-1)
 assert.equal(stopped.status,'unknown');assert.equal(stopped.terminalVerified,false);assert.equal(stopped.result,'already persisted local partial')
 pendingConsent=Promise.withResolvers()
 const pending=call('windsurf:start',{...scope,runId:third.run.id,goal:'Pending consent',write:false});pending.catch(()=>{})
 await new Promise(r=>setTimeout(r,40))
 await call('codex:logout',{});pendingConsent.resolve({response:1})
 await assert.rejects(pending);assert.equal(runs.length,3)
 console.log('PASS real workspace: paused queue invalidated at account change or external auth metadata change; active owned child stopped; delayed approval cannot launch with new account')
}
scenario().then(()=>finish(0),e=>{console.error(e);finish(1)})
function finish(code){try{actor?.stop()}finally{Module._load=originalLoad;fs.rmSync(home,{recursive:true,force:true,maxRetries:3});process.exit(code)}}
