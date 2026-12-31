'use strict'
// Isolated real Electron main/preload/workspace process. Only providers and native user choice are mocked.
const {app,dialog,BrowserWindow,safeStorage}=require('electron'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const root=process.env.CHATIK_CONTROL_FIXTURE_ROOT,role=process.env.CHATIK_CONTROL_ROLE
if(!root||!role||!path.basename(root).startsWith('chatik-control-e2e-'))throw Error('fixture only')
const localLeaseTest=role==='local-a'||role==='local-b'
let routeProbes=0,networkAttempts=0
if(localLeaseTest){
 // Fail even if a future adapter accidentally stops using the route mock.
 const forbidden=()=>{networkAttempts++;throw Error('Offline fixture: network forbidden')}
 require('node:net').Socket.prototype.connect=forbidden
 require('node:tls').connect=forbidden
 globalThis.fetch=forbidden
 app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND')
 app.whenReady().then(()=>require('electron').session.defaultSession.webRequest.onBeforeRequest(
  {urls:['http://*/*','https://*/*','ws://*/*','wss://*/*']},(_,cb)=>{networkAttempts++;cb({cancel:true})}))
}
const versionRoot=path.resolve(__dirname,'..'),manifest=require('../package.json')
const base=process.env.CHECK_ASAR==='1'?path.join(versionRoot,manifest.build.directories.output,'win-unpacked','resources','app.asar','main'):path.join(versionRoot,'main')
const wp=require(path.join(base,'working-profiles.js')),registry=wp.registry(root),id=wp.parseProfile(process.argv)
const home=registry.profileDir(id,{create:true}),docs=path.join(root,'docs-'+role)
fs.mkdirSync(docs,{recursive:true});app.setPath('userData',root);app.setPath('documents',docs)
const sess=path.join(root,'session-'+role);fs.mkdirSync(sess,{recursive:true});app.setPath('sessionData',sess)
app.commandLine.appendSwitch('disable-background-networking');app.commandLine.appendSwitch('disable-gpu');app.commandLine.appendSwitch('disable-http-cache')
fs.writeFileSync(path.join(home,'settings.json'),JSON.stringify({licenseKey:'',dolphinTokenEnc:'plain:fixture-token'}))
const wait=ms=>new Promise(r=>setTimeout(r,ms))
const deadline=Date.now()+175000
async function until(fn,label,ms=20000){const t=Math.min(deadline,Date.now()+ms);while(Date.now()<t){try{const v=await fn();if(v)return v}catch{}await wait(150)}throw Error('Timeout: '+label)}
const fixture={ok:true,license:{devices_used:1,devices_limit:5,plan:'pro',expires_at:'2030-01-01'},profile:{country_name:'Fixture',timezone:'Europe/Amsterdam',locale:'nl_NL'},proxy:{host:'127.0.0.1',type:'http',port:1,login:'fixture',password:'only-test-secret'}}
const setupPath=require.resolve(path.join(base,'setup.js')),realSetup=require(setupPath)
require.cache[setupPath].exports=opts=>realSetup({...opts,validate:async key=>key==='fixture-license'?fixture:{ok:false},run:async()=>({out:'Dolphin Anty'}),fetchJson:async()=>({status:200,body:{success:true}})})
// workspace.verifyRoute() calls require('./route').via dynamically. There
// is no call through to the real adapter, including on an unexpected probe.
require(path.join(base,'route.js')).via=async(proxy,url,options)=>{
 if(localLeaseTest){
  assert.equal(proxy.host,'127.0.0.1')
  assert.equal(options?.method,'HEAD')
  routeProbes++
 }
 return {status:200,text:async()=>''}
}
const cli=require(path.join(base,'codex.js'))
cli.binary=()=> 'fixture';cli.status=async()=>({installed:true,signed:true,managed:true,version:'0.180.0'})
cli.controller=()=>({stop(){},cancelLimits:async()=>{},busy:()=>false,stale:()=>false,selection:(model,effort)=>({model,effort}),handle:async op=>op==='codex:schedule-snapshot'?{identity:require('node:crypto').createHash('sha256').update('mock-account-'+id).digest('hex'),blocked:false,checkedAt:Date.now(),rows:[]}:op==='codex:models'?[]:op==='codex:limits'?[]:{installed:true,signed:true,managed:true}})
const engine=require(path.join(base,'engine.js'));engine.executable=()=>{throw Error('real CLI forbidden')};engine.start=()=>{throw Error('real engine forbidden')}
require(path.join(base,'agents.js')).codex=({emit,cwd,writable,prompt})=>{
 if(role==='source'||!writable||!path.resolve(cwd).startsWith(path.resolve(home)+path.sep))throw Error('fixture root or access mismatch')
 if(prompt.includes('Fixture start rejection'))throw Error('Synthetic provider start rejected')
 fs.writeFileSync(path.join(home,'actual-task.json'),JSON.stringify({cwd,prompt,writable,provider:'mock'}))
 fs.writeFileSync(path.join(cwd,'fixture-produced.txt'),role)
 let resolve,done=false;const result=new Promise(r=>resolve=r)
 const complete=(cancelled=false)=>{if(done)return;done=true;clearInterval(timer);emit({kind:'provider-terminal',terminal:true,status:cancelled?'cancelled':'completed'});resolve(cancelled?'Stopped mock':'')}
 const timer=setInterval(()=>{if(fs.existsSync(path.join(home,'finish-fixture')))complete()},100)
 emit({kind:'session',value:'fixture-thread-'+role});emit({kind:'text',value:'Synthetic actual provider '+role})
 return {done:result,stop:()=>complete(true),steer:async text=>{fs.writeFileSync(path.join(home,'steer-fixture.txt'),text)},respond(){}}
}
let declineNext=false,confirmations=0
dialog.showMessageBox=async(_win,opts)=>{
 if(opts.title==='Командный центр'){
  const accept=!declineNext;declineNext=false;confirmations++
  fs.appendFileSync(path.join(home,'confirmation-fixture.log'),JSON.stringify({accept,message:opts.message,detail:opts.detail})+'\n')
  return {response:accept?1:0}
 }
 return {response:opts.defaultId??0}
}
let completed=false,stage='startup'
function mark(name){stage=name;try{fs.writeFileSync(path.join(home,'stage-fixture.txt'),name)}catch{}}
function finish(error){if(completed)return;completed=true;const out={role,profileId:id,passed:!error,stage,error:error?String(error.stack||error).slice(0,2000):null,confirmations};fs.writeFileSync(path.join(home,'result-fixture.json'),JSON.stringify(out));app.exit(error?1:0)}
app.on('browser-window-created',(_,win)=>{
 mark('window-created');win.hide();win.webContents.setBackgroundThrottling(false)
 win.webContents.once('did-finish-load',async()=>{
  const js=script=>win.webContents.executeJavaScript(script),ipc=(op,a={})=>js("window.nest.call("+JSON.stringify(op)+","+JSON.stringify(a)+")")
  try{
   mark('renderer-loaded')
   // Explicitly exercise real setup IPC with the synthetic license instead of
   // racing the UI's stored-license startup. This never changes production auth.
   await until(()=>js("typeof window.nest?.validateLicense==='function'&&document.querySelector('#startup')?.hidden"),'gate ready',35000)
   mark('license-validation')
   const license=await Promise.race([js("window.nest.validateLicense('fixture-license')"),wait(12000).then(()=>{throw Error('License IPC timed out')})]);assert.equal(license.ok,true)
   const local=await Promise.race([js("window.nest.workspace()"),wait(12000).then(()=>{throw Error('Workspace unlock timed out')})]);assert.equal(local.license.plan,'pro')
   const state=await until(()=>Promise.race([ipc('state'),wait(3000).then(()=>null)]),'authorized workspace',25000);mark('workspace-ready')
   await Promise.race([ipc('local-test',{enabled:true}),wait(12000).then(()=>{throw Error('Local test IPC timed out')})]);mark('local-mode')
   if(localLeaseTest){
    mark('ordinary-local-send')
    assert(state.root.startsWith(path.join(home,'profile-documents')+path.sep))
    const chat=await ipc('chat:create',{root:state.root,title:'Проверка',workMode:'code'})
    const result=await ipc('send',{id:chat.id,root:state.root,agent:'codex',write:true,prompt:'Привет',files:[]})
    assert.equal(result.id,chat.id)
    assert.equal(result.messages.at(-1).role,'assistant')
    assert(!result.messages.at(-1).error)
    assert(result.messages.at(-1).text.includes('Synthetic actual provider '+role))
    assert(routeProbes>=2)
    assert.equal(networkAttempts,0)
    return finish()
   }
   if(role!=='source'){
    const p=state.projectRegistry.find(x=>x.root===state.root);assert(p?.id)
    mark('configure-target');await ipc('command-center:control-configure',{enabled:true,senders:['primary']});const cfg=await ipc('command-center:control-config');fs.writeFileSync(path.join(home,'control-config-fixture.json'),JSON.stringify(cfg));mark('target-configured')
    fs.writeFileSync(path.join(home,'ready-fixture.json'),JSON.stringify({id,projectId:p.id,root:state.root}))
    await until(()=>fs.existsSync(path.join(root,'shutdown-fixture')),'shutdown',160000)
    return finish()
   }
   mark('configure-source');await ipc('command-center:control-configure',{enabled:true,senders:[]});const cfg=await ipc('command-center:control-config');fs.writeFileSync(path.join(home,'control-config-fixture.json'),JSON.stringify(cfg));mark('source-configured')
   mark('waiting-targets');const targets=await until(async()=>{const v=await ipc('command-center:control-targets');fs.writeFileSync(path.join(home,'targets-fixture.json'),JSON.stringify(v));return v.length===2&&v.every(t=>t.projects[0]?.canCreate)?v:null},'two real receiver targets',35000)
   assert(targets.every(t=>!Object.hasOwn(t,'identity')))
   const payload=(t,title,prompt)=>{const p=t.projects[0];return {targetProfileId:t.profileId,targetEpoch:t.epoch,projectId:p.projectId,chatId:null,kind:'create-chat',access:'write',title,...(prompt?{prompt}:{})}}
   const status=c=>ipc('command-center:control-status',{commandId:c.commandId})
   declineNext=true
   const declined=await ipc('command-center:control-submit',payload(targets[0],'Declined fixture','No execution'));assert.equal(declined.state,'cancelled');assert(!declined.commandId)
   const only=await ipc('command-center:control-submit',payload(targets[0],'Create only fixture'))
   const saved=await until(async()=>{const s=await status(only);return s.state==='finished'?s:null},'chat-only creation')
   assert(saved.chatId&&saved.code==='chat-created')
   const seen=await until(async()=>{const list=await ipc('command-center:control-targets');return list.find(t=>t.profileId===targets[0].profileId)?.projects[0]?.chats?.find(c=>c.chatId===saved.chatId&&c.title==='Create only fixture')},'created chat appears on target')
   assert(seen.chatId===saved.chatId)
   mark('submitting-tasks')
   const taskA=await ipc('command-center:control-submit',payload(targets[0],'New task A','Mock verified task A')),taskB=await ipc('command-center:control-submit',payload(targets[1],'New task B','Mock verified task B'))
   assert.equal(taskA.state,'queued');assert.equal(taskB.state,'queued')
   const started=await until(async()=>{const [a,b]=await Promise.all([status(taskA),status(taskB)]);return a.state==='started'&&b.state==='started'?[a,b]:null},'two actual provider starts',35000)
   assert(started[0].chatId&&started[1].chatId&&started[0].chatId!==started[1].chatId)
   const active=await until(async()=>{const v=await ipc('command-center:control-targets');return v.length===2&&v.every(t=>t.projects[0]?.chats?.some(c=>c.turnId))?v:null},'signed active turn metadata')
   const tA=active.find(x=>x.profileId===targets[0].profileId),c=tA.projects[0].chats.find(c=>c.turnId)
   assert(c.canStop&&!c.canSteer)
   const stop=await ipc('command-center:control-submit',{targetProfileId:tA.profileId,targetEpoch:tA.epoch,projectId:tA.projects[0].projectId,chatId:c.chatId,kind:'stop',access:'read',turnId:c.turnId})
   assert.equal(stop.state,'queued')
   await until(async()=>{const a=await status(taskA);return a.state==='finished'},'one stop completes actual turn')
   assert.equal((await status(taskB)).state,'started')
   fs.writeFileSync(path.join(registry.profileDir(targets[1].profileId),'finish-fixture'),'1')
   await until(async()=>{const b=await status(taskB);return b.state==='finished'},'second completes')
   const readyAgain=await until(async()=>{const v=await ipc('command-center:control-targets');return v.find(t=>t.profileId===targets[0].profileId&&t.projects[0]?.canCreate)},'target ready again')
   const bad=await ipc('command-center:control-submit',payload(readyAgain,'Retained failed task','Fixture start rejection'))
   const refused=await until(async()=>{const s=await status(bad);return s.state==='rejected'?s:null},'failed optional task retained')
   assert(refused.chatId&&refused.code==='chat-created-start-rejected')
   const retained=await until(async()=>{const v=await ipc('command-center:control-targets');const matches=v.find(t=>t.profileId===targets[0].profileId)?.projects[0]?.chats?.filter(c=>c.chatId===refused.chatId)||[];return matches.length===1?matches:null},'retained chat visible')
   assert.equal(retained.length,1)
   const actuals=targets.map(t=>JSON.parse(fs.readFileSync(path.join(registry.profileDir(t.profileId),'actual-task.json'),'utf8')))
   assert.notEqual(actuals[0].cwd,actuals[1].cwd);assert(actuals.every(x=>x.writable&&x.provider==='mock'&&fs.existsSync(path.join(x.cwd,'fixture-produced.txt'))))
   assert(confirmations>=7);fs.writeFileSync(path.join(root,'shutdown-fixture'),'1')
   finish()
  }catch(e){try{fs.writeFileSync(path.join(root,'shutdown-fixture'),'1')}catch{};finish(e)}
 })
})
setTimeout(()=>finish(Error('fixture global timeout')),180000).unref()
if(process.env.ND_CONTROL_MINIMAL==='1'){
 // Lightweight harness using production setup, workspace and preload IPC.
 // The real license validator and providers are the same synthetic adapters
 // above; no authorization handler or workspace validation is bypassed.
 app.setPath('userData',home)
 if(!app.requestSingleInstanceLock())finish(Error('Fixture instance lock failed'))
 else app.whenReady().then(()=>{
  const release=registry.begin(id);app.on('will-quit',()=>release())
  let mainWindow
  const settingsFile=path.join(home,'settings.json'),loadSettings=()=>JSON.parse(fs.readFileSync(settingsFile,'utf8')),saveSettings=s=>fs.writeFileSync(settingsFile,JSON.stringify(s))
  const setup=realSetup({validate:async key=>key==='fixture-license'?fixture:{ok:false},run:async()=>({out:'fixture'}),fetchJson:async()=>({status:200,body:{success:true}}),loadSettings,saveSettings,authorize:e=>e.sender===mainWindow?.webContents&&e.senderFrame===e.sender?.mainFrame,secondaryProfile:id!=='primary',profileActive:()=>id==='primary'||registry.secondaryActive(id)})
  require(path.join(base,'workspace.js')).workspace({guard:setup.guard,lightSession:setup.lightSession,backend:'https://fixture.invalid',win:()=>mainWindow,proxyUrl:p=>'http://'+p.login+':'+p.password+'@'+p.host+':'+p.port,proxy:setup.proxy,isAuthorized:setup.isAuthorized,neuroOfficeEnabled:()=>false,prepareLogin:async()=>{throw Error('Live login forbidden')},setLocalTest:setup.setLocalTest,localTest:setup.localTest,loadSettings,saveSettings,encrypt:value=>safeStorage.encryptString(value).toString('base64'),decrypt:value=>safeStorage.decryptString(Buffer.from(value,'base64')),workProfile:{id,name:'Fixture '+role,secondary:id!=='primary'},activityShare:{base:registry.root,profiles:()=>registry.list(id),authorized:setup.isPro}})
  mainWindow=new BrowserWindow({show:false,width:360,height:300,webPreferences:{preload:path.join(base,'preload.js'),contextIsolation:true,nodeIntegration:false,sandbox:true,backgroundThrottling:false}})
  mainWindow.loadURL('data:text/html;charset=utf-8,<html><body><span id="startup" hidden></span></body></html>')
 }).catch(finish)
}else require(path.join(base,'main.js'))
