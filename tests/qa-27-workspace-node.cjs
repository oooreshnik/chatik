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
let actor,providerCalls=0,routeChecks=0,probeHook=null
async function scenario(){
 mod('route').via=async()=>{routeChecks++;return {status:200,text:async()=>''}}
 Object.assign(mod('codex'),{binary:()=> 'fixture',status:async()=>({signed:true}),controller:()=>({busy:()=>false,stop(){},cancelLimits:async()=>{},selection:()=>({model:'',effort:''}),handle:async(op,args)=>{if(op==='codex:capabilities'){providerCalls++;assert(args.stillBound());if(probeHook)await probeHook();return {schemaVersion:1,goal:{state:'unknown'},persistence:{state:'unknown'}}}return null}})})
 mod('agents').codex=()=>assert.fail('provider turn must not start')
 actor=mod('workspace').workspace({guard:(op,fn)=>handlers[op]=fn,win:()=>({webContents:wc}),backend:'fixture',proxyUrl:()=> 'http://localhost:1',proxy:()=>({type:'http',host:'localhost',port:1}),localTest:()=>true,isAuthorized:()=>true,loadSettings:()=>({}),saveSettings(){}})
 const {root}=await call('state');assert(path.isAbsolute(root))
 const first=await call('chat:create',{root,title:'Goal first'}),second=await call('chat:create',{root,title:'Goal second'})
 const scope=c=>({root,chatId:c.id,projectId:c.projectId,profile:'primary',epoch:randomUUID()})
 async function select(s){assert.equal(await call('artifact:view',s),true)}
 let a=scope(first);await select(a)
 assert.equal(await call('recovery:goal-get',a),null)
 const goal=await call('recovery:goal-add',{...a,title:'Fixture Goal A',criteria:['Inspect','Verify']})
 assert.equal(goal.title,'Fixture Goal A');assert.equal(goal.steps.length,2);assert.equal(goal.verifiedResult,null)
 assert.equal(Object.hasOwn(await call('state'),'goalJournal'),false)
 for(const wrong of [{chatId:second.id},{projectId:'fake'},{profile:'wrong'},{epoch:randomUUID()}])await assert.rejects(call('recovery:goal-get',{...a,...wrong}))
 await assert.rejects(call('recovery:goal-get',a,foreign));await assert.rejects(call('recovery:goal-add',{...a,title:'Duplicate',criteria:['No']}))
 const change={...a,id:goal.id,revision:goal.revision,stepId:goal.steps[0].id,confirmed:true}
 await assert.rejects(call('recovery:goal-confirm',change))
 await assert.rejects(call('recovery:goal-confirm',{...change,consent:true,useVerifiedResult:true,receiptId:'fake',receiptCompletedAt:1}))
 const on=await call('recovery:goal-confirm',{...change,consent:true});assert.equal(on.steps[0].confirmedAt!==null,true)
 await assert.rejects(call('recovery:goal-confirm',{...change,consent:true}))
 const before=providerCalls;await assert.rejects(call('codex:capabilities',{model:'fixture'}));assert.equal(providerCalls,before)
 const result=await call('recovery:goal-capabilities',{...a,model:'fixture'});assert.equal(result.goal.state,'unknown');assert.equal(providerCalls,before+1)
 await assert.rejects(call('recovery:goal-capabilities',{...a,model:'fixture',threadId:'renderer-cannot-inject'}));assert.equal(providerCalls,before+1)
 const b=scope(second);probeHook=async()=>select(b)
 await assert.rejects(call('recovery:goal-capabilities',{...a,model:'fixture'}),/Контекст/);assert.equal(providerCalls,before+2);probeHook=null
 assert.equal(await call('recovery:goal-get',b),null);await assert.rejects(call('recovery:goal-get',a))
 const other=await call('recovery:goal-add',{...b,title:'Fixture Goal B',criteria:['Check']});assert.notEqual(other.id,goal.id)
 actor.reset();const state=await call('state');assert.equal(Object.hasOwn(state,'goalJournal'),false);assert.equal(state.activeTurns.length,0)
 a=scope(first);await select(a)
 const restored=await call('recovery:goal-get',a);assert.equal(restored.id,goal.id);assert.equal(restored.revision,on.revision);assert.equal(restored.steps[0].confirmedAt!==null,true)
 const archived=await call('recovery:goal-archive',{...a,id:goal.id,revision:restored.revision,consent:true});assert.equal(archived.status,'archived')
 await select(b);assert.equal((await call('recovery:goal-get',b)).id,other.id)
 assert.equal(providerCalls,2);assert.equal(routeChecks,2)
 console.log('PASS actual workspace IPC: goal scope, explicit consent/revision, encrypted-storage adapter restart, separate chat, direct capability denied, current scoped capability, stale async capability rejected; no provider turn or real network')
}
scenario().then(()=>finish(0),e=>{console.error(e);finish(1)})
function finish(code){try{actor?.stop()}finally{Module._load=originalLoad;fs.rmSync(home,{recursive:true,force:true,maxRetries:3});process.exit(code)}}
