'use strict'
// Actual production workspace work:call + recovery service + claim + send.
// Local fake Electron/safeStorage/provider/route. No true account/network.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict')
const Module=require('node:module'),{EventEmitter}=require('node:events'),{randomUUID}=require('node:crypto')
const home=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'chatik27-resume-'))
fs.mkdirSync(path.join(home,'sessionData'));fs.mkdirSync(path.join(home,'codex-home'));fs.writeFileSync(path.join(home,'codex-home','auth.json'),'synthetic metadata fixture')
const app=Object.assign(new EventEmitter(),{getPath:()=>home,getVersion:()=>require('../package.json').version,getAppPath:()=>path.resolve(__dirname,'..'),whenReady:async()=>{},setPath(){},commandLine:{appendSwitch(){}}})
const electron={app,nativeImage:null,dialog:{showOpenDialog:async()=>({canceled:true})},safeStorage:{isEncryptionAvailable:()=>true,encryptString:t=>Buffer.from('fixture-sealed:'+Buffer.from(t).toString('base64')),decryptString:b=>Buffer.from(b.toString().slice('fixture-sealed:'.length),'base64').toString()},ipcMain:new EventEmitter(),session:{},shell:{},Notification:{isSupported:()=>false}}
const originalLoad=Module._load
Module._load=function(name,...args){if(name==='electron')return electron;if(name==='node-pty')throw Error('Native PTY not part of this fixture');return originalLoad.call(this,name,...args)}
const mod=name=>require(path.join(__dirname,'../main',name))
const handlers={},wc={id:1,isDestroyed:()=>false,mainFrame:{},send(){}},call=(op,a={})=>handlers['work:call']({sender:wc,senderFrame:wc.mainFrame},op,a)
const reset=Date.now()+3600000,identity='a'.repeat(64),otherIdentity='b'.repeat(64),status={installed:true,managed:true,version:'0.180.0',signed:true}
let actor,blocked=false,launches=0,probes=0,fresh=0,route='http://localhost:1',scenarioMode='success',resuming=false,changed=false,lastThread,lastTurn,goalScope,goal
async function scenario(){
 mod('route').via=async()=>({status:200,text:async()=>''})
 Object.assign(mod('codex'),{binary:()=> 'fixture',status:async()=>status,controller:()=>({busy:()=>false,stale:()=>false,stop(){},cancelLimits:async()=>{},selection:(model,effort)=>({model,effort}),handle:async(op,args)=>{
  if(op==='codex:recovery-probe'){probes++;assert.equal(args.threadId,lastThread);assert.equal(args.providerTurnId,lastTurn);return {verified:true,threadId:lastThread,turnId:lastTurn,status:'failed'}}
  if(op==='codex:schedule-snapshot'){
   let who=identity
   if(resuming&&args.taskMeter===true){fresh++;changed=true
    if(scenarioMode==='account')who=otherIdentity
    if(scenarioMode==='auth')fs.appendFileSync(path.join(home,'codex-home','auth.json'),'changed')
    if(scenarioMode==='route')route='http://localhost:2'
    if(scenarioMode==='goal'){const hold=await call('recovery:goal-decision-open',{...goalScope,id:goal.id,revision:goal.revision,kind:'clarification',question:'Changed during claim?',consent:true});goal=await call('recovery:goal-decision-resolve',{...goalScope,id:goal.id,revision:hold.revision,decisionId:hold.decisions.at(-1).id,dismiss:false,answer:'Changed context',consent:true})}
   }
   return {identity:who,checkedAt:Date.now(),blocked,rows:[{kind:'primary',durationMins:300,percent:blocked?100:10,until:blocked?reset:reset+18000000},{kind:'secondary',durationMins:10080,percent:10,until:reset+600000}]}
  }
  if(op==='codex:limits')return [{kind:'primary',percent:84,until:reset}]
  return status
 }})})
 mod('agents').codex=({emit,session,prompt})=>{
  launches++;const thread=session||randomUUID(),turn=randomUUID();lastThread=thread;lastTurn=turn
  emit({kind:'session',value:thread});emit({kind:'provider-turn',threadId:thread,turnId:turn})
  if(!session){blocked=true;emit({kind:'text',value:'Synthetic partial result'});emit({kind:'provider-limit',limitStop:mod('provider-quota').classifyCodexFailure({codexErrorInfo:'usageLimitExceeded',message:"You've hit your usage limit.",resetsAt:reset})});emit({kind:'provider-terminal',threadId:thread,turnId:turn,status:'failed',terminal:true});return {done:Promise.resolve('Synthetic terminal quota'),stop(){},respond(){}}}
  assert.match(prompt,/Продолжи незавершённое/);assert.equal(changed,true,'fresh guard must run before provider continuation')
  emit({kind:'text',value:'Synthetic continuation result'});emit({kind:'provider-terminal',threadId:thread,turnId:turn,status:'completed',terminal:true})
  return {done:Promise.resolve(''),stop(){},respond(){}}
 }
 actor=mod('workspace').workspace({guard:(op,fn)=>handlers[op]=fn,win:()=>({webContents:wc}),backend:'fixture',proxyUrl:()=>route,proxy:()=>({type:'http',host:'localhost',port:1}),localTest:()=>true,isAuthorized:()=>true,loadSettings:()=>({}),saveSettings(){}})
 const {root}=await call('state');assert(path.isAbsolute(root))
 for(const mode of ['success','account','auth','route','goal']){
  scenarioMode=mode;blocked=false;resuming=false;changed=false;route='http://localhost:1';fs.writeFileSync(path.join(home,'codex-home','auth.json'),'synthetic metadata fixture '+mode)
  const chat=await call('chat:create',{root,title:'Fixture '+mode})
  const original=await call('send',{root,id:chat.id,prompt:'Synthetic original '+mode,agent:'codex',codexModel:'demo',effort:'medium',write:false,files:[]});assert.equal(original.messages.at(-1).limitStop?.verified,true)
  const row=(await call('recovery:list')).find(x=>x.chatId===chat.id);assert.equal(row.status,'waiting-quota')
  blocked=false;actor.reset();await call('state');const before=launches
  if(mode==='goal'){
   goalScope={root,chatId:chat.id,projectId:chat.projectId,profile:'primary',epoch:randomUUID()};assert.equal(await call('artifact:view',goalScope),true)
   goal=await call('recovery:goal-add',{...goalScope,title:'Fixture goal',criteria:['Review result']})
   const hold=await call('recovery:goal-decision-open',{...goalScope,id:goal.id,revision:goal.revision,kind:'waiting_approval',question:'Review?',consent:true})
   assert.equal((await call('recovery:check',{id:row.id})).ready,false);assert.equal(launches,before)
   goal=await call('recovery:goal-decision-resolve',{...goalScope,id:goal.id,revision:hold.revision,decisionId:hold.decisions.at(-1).id,dismiss:false,answer:'Review done',consent:true});assert.equal(launches,before)
  }
  assert.equal((await call('recovery:check',{id:row.id})).ready,true)
  resuming=true;const c=await call('recovery:continue',{id:row.id,revision:row.revision,consent:true,reviewedExternal:true});assert.equal(c.status,mode==='success'?'completed':'uncertain',mode+': '+c.message);assert.equal(launches,before+(mode==='success'?1:0));assert.equal(changed,true)
  await assert.rejects(call('recovery:continue',{id:row.id,revision:c.revision,consent:true}));assert.equal(launches,before+(mode==='success'?1:0))
 }
 assert.equal(fresh,5);assert.equal(launches,6);assert.equal(probes,10)
 console.log('PASS actual recovery workspace: exact first claim and same-account fresh verified quota launched once; changed account, auth metadata, route or Goal decision revision at final proof blocked provider; restart no replay; terminal local receipt checked')
}
scenario().then(()=>finish(0),e=>{console.error(e);finish(1)})
function finish(code){try{actor?.stop()}finally{Module._load=originalLoad;fs.rmSync(home,{recursive:true,force:true,maxRetries:3});process.exit(code)}}
