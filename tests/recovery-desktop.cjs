'use strict'
// Two distinct Electron processes; synthetic fixture only, no real accounts/network.
const {app}=require('electron'),assert=require('node:assert/strict'),fs=require('fs'),path=require('path')
const root=path.resolve(process.env.ND_RECOVERY_SOURCE),home=path.join(fs.realpathSync.native(path.dirname(process.env.ND_RECOVERY_HOME)),path.basename(process.env.ND_RECOVERY_HOME))
const phase=process.env.ND_RECOVERY_PHASE,base=process.env.CHECK_ASAR==='1'?path.join(process.env.ND_RECOVERY_ASAR||path.join(root,'release-280-preview1','win-unpacked','resources','app.asar'),'main'):path.join(root,'main')
assert.ok(['stop','resume'].includes(phase));assert.ok(path.basename(home).startsWith('chatik-recovery-fixture-'))
// Synthetic-only adapter: executor Windows DPAPI rejects its own ciphertext
// across fresh process launches. This authenticated test cipher never touches
// real installation or production code and is solely for the mock fixture.
const mockEncryption=process.env.ND_RECOVERY_FIXTURE_CRYPTO==='1'
if(mockEncryption){
 const {safeStorage}=require('electron'),crypto=require('node:crypto'),key=crypto.createHash('sha256').update('chatik-synthetic-recovery-fixture-v1').digest()
 safeStorage.isEncryptionAvailable=()=>true
 safeStorage.encryptString=s=>{const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',key,iv),body=Buffer.concat([cipher.update(String(s),'utf8'),cipher.final()]);return Buffer.concat([iv,cipher.getAuthTag(),body])}
 safeStorage.decryptString=b=>{const decipher=crypto.createDecipheriv('aes-256-gcm',key,b.subarray(0,12));decipher.setAuthTag(b.subarray(12,28));return Buffer.concat([decipher.update(b.subarray(28)),decipher.final()]).toString('utf8')}
}

const project=path.join(home,'NestDesk Projects'),session=path.join(home,'sessionData'),meta=path.join(home,'fixture-recovery.json')
fs.mkdirSync(project,{recursive:true});fs.mkdirSync(session,{recursive:true})
app.setPath('userData',home);app.setPath('documents',home);app.setPath('sessionData',session)
// Synthetic auth metadata only, for the prelaunch same-profile receipt guard.
const authFile=path.join(home,'codex-home','auth.json');fs.mkdirSync(path.dirname(authFile),{recursive:true});if(!fs.existsSync(authFile))fs.writeFileSync(authFile,'synthetic fixture only',{flag:'wx'})
app.commandLine.appendSwitch('disable-background-networking');app.commandLine.appendSwitch('disable-gpu')
const wait=ms=>new Promise(r=>setTimeout(r,ms))
let persisted=phase==='resume'?JSON.parse(fs.readFileSync(meta,'utf8')):null
const reset=persisted?.reset||Date.now()+3600000,identity='a'.repeat(64),thread='fixture-recovery-thread',originalTurn='fixture-original-turn',nextTurn='fixture-next-turn'
// Re-authorize only the synthetic license; workspace-v1.bin survives unchanged.
fs.writeFileSync(path.join(home,'settings.json'),JSON.stringify({licenseKey:'fixture-license',dolphinTokenEnc:'plain:fixture-token'}));if(phase==='stop')fs.writeFileSync(path.join(project,'sample.txt'),'Synthetic project')
const setupPath=require.resolve(path.join(base,'setup.js')),realSetup=require(setupPath)
const fixture={ok:true,license:{devices_used:1,devices_limit:2,plan:'pro',expires_at:'2030-01-01'},profile:{country_name:'Fixture',timezone:'Europe/Amsterdam',locale:'nl_NL'},proxy:{host:'127.0.0.1',type:'http',port:1,login:'fixture',password:'only-test-secret'}}
require.cache[setupPath].exports=opts=>realSetup({...opts,validate:async key=>{await wait(800);return key==='fixture-license'?fixture:{ok:false}},run:async()=>({out:'Dolphin Anty'}),fetchJson:async(_,x)=>({status:200,body:{success:JSON.parse(x.body).token==='fixture-token'}})})
require(path.join(base,'route.js')).via=async()=>({status:200,text:async()=>''})
const cli=require(path.join(base,'codex.js')),status={installed:true,managed:true,version:'0.180.0',signed:true}
cli.binary=()=> 'fixture';cli.status=async()=>status
let probes=0,turns=0,snapshotCount=0
cli.controller=()=>({stop(){},cancelLimits:async()=>{},selection:(model,effort)=>({model,effort}),busy:()=>false,stale:()=>false,
 async handle(op,a){
  if(op==='codex:recovery-probe'){probes++;assert.equal(a.threadId,thread);assert.equal(a.providerTurnId,originalTurn);assert.equal(a.accountIdentity,identity);assert.equal(fs.realpathSync.native(a.root),fs.realpathSync.native(project));return {verified:true,threadId:thread,turnId:originalTurn,status:'failed'}}
  if(op==='codex:schedule-snapshot'){snapshotCount++;const failed=phase==='stop'&&turns>0;return {identity,checkedAt:Date.now(),blocked:failed,rows:[{kind:'primary',durationMins:300,percent:failed?100:10,until:phase==='resume'?reset+18000000:reset},{kind:'secondary',durationMins:10080,percent:10,until:reset+600000}]}}
  if(op==='codex:limits')return [{kind:'primary',label:'5 hours',percent:84,until:reset}]
  if(op==='codex:models')return [{name:'Demo',model:'demo',efforts:['low','medium','high']}]
  return status
 }})
const agents=require(path.join(base,'agents.js')),pq=require(path.join(base,'provider-quota.js'))
agents.codex=({emit,cwd,session,prompt,writable,effort,codexModel})=>{
 turns++;assert.equal(fs.realpathSync.native(cwd),fs.realpathSync.native(project));assert.equal(writable,false);assert.equal(effort,'medium');assert.equal(codexModel,'demo')
 if(phase==='stop'){
  assert.ok(!session);assert.ok(prompt.includes('Synthetic recovery original'))
  emit({kind:'session',value:thread});emit({kind:'provider-turn',threadId:thread,turnId:originalTurn});emit({kind:'text',value:'Synthetic partial result'})
  emit({kind:'provider-limit',limitStop:pq.classifyCodexFailure({codexErrorInfo:'usageLimitExceeded',message:"You've hit your usage limit.",resetsAt:reset})})
  emit({kind:'provider-terminal',threadId:thread,turnId:originalTurn,status:'failed',terminal:true})
  return {done:Promise.resolve('Synthetic terminal quota'),stop(){},respond(){}}
 }
 assert.equal(session,thread);assert.notEqual(prompt,'Synthetic recovery original');assert.equal(turns,1)
 emit({kind:'session',value:thread});emit({kind:'provider-turn',threadId:thread,turnId:nextTurn});emit({kind:'text',value:'Synthetic continuation result'});emit({kind:'provider-terminal',threadId:thread,turnId:nextTurn,status:'completed',terminal:true})
 return {done:Promise.resolve(''),stop(){},respond(){}}
}
const checks=[]
function check(v,label){assert.ok(v,label);checks.push(label)}
let finished=false
function finish(error){if(finished)return;finished=true;const res={phase,encryption:mockEncryption?'fixture AES-GCM':'native safeStorage',ok:!error,checks,turns,snapshotCount,probes,error:error&&String(error.stack||error)};fs.writeFileSync(path.join(home,'report-'+phase+'.json'),JSON.stringify(res,null,2));console.log(JSON.stringify(res));app.exit(error?1:0)}
async function until(fn,label,timeout=80000){const limit=Date.now()+timeout;while(Date.now()<limit){if(await fn())return;await wait(100)}throw Error('Timeout: '+label)}
app.on('browser-window-created',(_,win)=>{
 win.hide();win.webContents.setBackgroundThrottling(false)
 win.webContents.once('did-finish-load',async()=>{
  const js=s=>win.webContents.executeJavaScript(s),call=(op,args={})=>js('window.nest.call('+JSON.stringify(op)+','+JSON.stringify(args)+')')
  try{
   await until(()=>js("!document.querySelector('.layout').hidden&&document.querySelector('#startup').hidden&&!document.querySelector('.layout').inert"),'stored login')
   const ready=()=>js("!document.querySelector('#assistantLiveButton')?.hidden")
   if(!await ready()){await until(()=>js("!document.querySelector('#mainCodexAction').hidden"),'local entry');await js("document.querySelector('#mainCodexAction').click()");await wait(150);await js("document.querySelector('#decisionOK')?.click()");await until(ready,'local Codex ready',15000)}
   let db=await call('state')
   if(phase==='stop'){
    const c=await call('chat:create',{root:db.root,workMode:'game',title:'Fixture Recovery'})
    let plannerTaskId=null,chat
    if(process.env.ND_PLANNER_RECOVERY==='1'){
     const p=db.projectRegistry.find(x=>x.root===db.root)
     const task=await call('planner:add',{title:'Recovery planner task',kind:'task',projectId:p.id})
     plannerTaskId=task.id
     const proposal=await call('planner:prepare',{id:task.id,revision:task.revision,profile:'primary',projectId:p.id,chatId:c.id,agent:'codex',model:'demo',effort:'medium',access:'read',prompt:'Synthetic recovery original',autoClose:true})
     const linked=await call('planner:start',{proposalId:proposal.id,consent:true})
     check(linked.status==='open'&&linked.attempts.at(-1)?.status==='waiting-quota','planner task waits for exact verified quota recovery')
     chat=(await call('state')).chats.find(x=>x.id===c.id)
    }else chat=await call('send',{root:db.root,id:c.id,prompt:'Synthetic recovery original',agent:'codex',codexModel:'demo',effort:'medium',write:false,workMode:'game',files:[]})
    console.log('FIXTURE_REPLY',JSON.stringify({error:chat.messages.at(-1).error,limitStop:chat.messages.at(-1).limitStop,text:chat.messages.at(-1).text,rows:await call('recovery:list')}));check(chat.messages.at(-1).limitStop?.verified===true,'terminal verified quota')
    const rows=await call('recovery:list'),r=rows.find(x=>x.chatId===c.id)
    check(r?.status==='waiting-quota'&&r.hasThread&&r.hasProviderTurn,'durable scoped interrupted task')
    if(process.env.ND_PLANNER_RECOVERY==='1'){
     const cc=await call('command-center:snapshot',{period:86400000}),q=cc.rows.find(x=>x.chatId===c.id)
     check(q?.status==='waiting-quota'&&q.outcome==='error'&&q.active===false&&q.quotaStop===true,'command center exact recovery waiting quota, terminal not active')
     await js("document.querySelector('#commandCenter').click()")
     await until(()=>js("document.querySelector('.cc-task')?.textContent.includes('Ждёт лимит')"),'command center renders waiting quota')
     await js("document.querySelector('.command-center-dialog').close()")
     check(turns===1,'opening command center does not replay quota task')
    }
    check(turns===1,'original once only')
    if(process.env.ND_RECOVERY_VIEW==='1'){check(await call('recovery:view-save',{root:db.root,chatId:c.id,draft:'Synthetic unsent draft'}),'encrypted selected chat/draft saved')}

    fs.writeFileSync(meta,JSON.stringify({reset,chatId:c.id,id:r.id,revision:r.revision,plannerTaskId}))
   }else{
    check(turns===0,'no automatic replay on restart')
    if(persisted.plannerTaskId){const task=(await call('planner:list')).entries.find(x=>x.id===persisted.plannerTaskId);check(task?.status==='open'&&task.attempts.at(-1)?.status==='waiting-quota','planner restored quota wait without replay')}
    if(process.env.ND_RECOVERY_VIEW==='1'){
     const view=await call('recovery:view-get');check(view?.chatId===persisted.chatId&&view.draft==='Synthetic unsent draft'&&view.workMode==='game','same selected chat and unsent draft persisted')
     check(await js("document.querySelector('#prompt')?.value==='Synthetic unsent draft'"),'actual renderer restored unsent draft without sending')
    }

    const c=db.chats.find(x=>x.id===persisted.chatId);check(c?.workMode==='game'&&c.messages.at(-1).text.includes('Synthetic partial result'),'original chat, mode and partial result restored')
    let r=(await call('recovery:list')).find(x=>x.id===persisted.id)
    check(r?.status==='waiting-quota'&&r.revision===persisted.revision,'same recovery state after process restart')
    if(persisted.plannerTaskId){const beforeCC=await call('command-center:snapshot',{period:86400000});check(beforeCC.rows.some(x=>x.chatId===c.id&&x.status==='waiting-quota'&&x.active===false),'command center durable waiting state after fixture restart')}
    const ready=await call('recovery:check',{id:r.id});check(ready.ready===true&&probes===1,'actual new quota and mocked terminal thread proof')
    r=await call('recovery:continue',{id:r.id,revision:r.revision,consent:true,reviewedExternal:true})
    check(r.status==='completed'&&turns===1,'one explicit continuation in same thread')
    if(persisted.plannerTaskId){const task=(await call('planner:list')).entries.find(x=>x.id===persisted.plannerTaskId);check(task?.status==='done'&&task.completion.kind==='agent'&&task.attempts.at(-1)?.verified===true,'planner reconciled original trusted recovery result without another turn')}
    if(persisted.plannerTaskId){const afterCC=await call('command-center:snapshot',{period:86400000});check(afterCC.rows.some(x=>x.chatId===c.id&&x.status==='limit-stop')&&afterCC.rows.some(x=>x.chatId===c.id&&x.status==='completed')&&!afterCC.rows.some(x=>x.status==='waiting-quota'),'confirmed continuation replaces live waiting status, preserves terminal history')}
    db=await call('state');check(db.chats.find(x=>x.id===c.id).messages.at(-1).text==='Synthetic continuation result','result committed to original chat')
    const duplicate=await call('recovery:continue',{id:r.id,revision:r.revision,consent:true}).then(()=>false,()=>true);check(duplicate&&turns===1,'duplicate continuation blocked')
   }
   finish()
  }catch(e){try{console.log('FIXTURE_UI',await js("({gate:document.querySelector('#gate')?.hidden,startup:document.querySelector('#startup')?.hidden,layout:document.querySelector('.layout')?.hidden,notice:document.querySelector('#notice')?.textContent})"))}catch{}finish(e)}
 })
})
setTimeout(()=>finish(Error('Recovery fixture timeout')),150000).unref()
require(path.join(base,'main.js'))
