'use strict'
// Real main/preload/workspace IPC fixture; no real providers or accounts.
const {app,safeStorage}=require('electron'),assert=require('node:assert/strict'),fs=require('fs'),path=require('path')
const root=path.resolve(__dirname,'..'),manifest=require('../package.json')
const base=process.env.CHECK_ASAR==='1'?path.join(root,manifest.build.directories.output,'win-unpacked','resources','app.asar','main'):path.join(root,'main')
const home=fs.mkdtempSync(path.join(fs.realpathSync.native(app.getPath('temp')),'chatik-workflow-fixture-')),project=path.join(home,'NestDesk Projects'),session=path.join(home,'sessionData')
fs.mkdirSync(project);fs.mkdirSync(session);app.setPath('userData',home);app.setPath('documents',home);app.setPath('sessionData',session)
app.commandLine.appendSwitch('disable-background-networking');app.commandLine.appendSwitch('disable-gpu')
const wait=ms=>new Promise(r=>setTimeout(r,ms))
fs.writeFileSync(path.join(project,'sample.txt'),'Synthetic project')
fs.writeFileSync(path.join(home,'settings.json'),JSON.stringify({licenseKey:'fixture-license',dolphinTokenEnc:'plain:fixture-token'}))
const setupPath=require.resolve(path.join(base,'setup.js')),realSetup=require(setupPath)
const fixture={ok:true,license:{devices_used:1,devices_limit:2,plan:'pro',expires_at:'2030-01-01'},profile:{country_name:'Fixture',timezone:'Europe/Amsterdam',locale:'nl_NL'},proxy:{host:'127.0.0.1',type:'http',port:1,login:'fixture',password:'only-test-secret'}}
require.cache[setupPath].exports=opts=>realSetup({...opts,validate:async key=>{await wait(800);return key==='fixture-license'?fixture:{ok:false}},run:async()=>({out:'Dolphin Anty'}),fetchJson:async(_,x)=>({status:200,body:{success:JSON.parse(x.body).token==='fixture-token'}})})
require(path.join(base,'route.js')).via=async()=>({status:200,text:async()=>''})
const cli=require(path.join(base,'codex.js')),status={installed:true,managed:true,version:'0.180.0',signed:true}
cli.binary=()=> 'fixture';cli.status=async()=>status
let identity='a'.repeat(64),turns=0,mode='complete',release=null
cli.controller=()=>({stop(){},cancelLimits:async()=>{},selection:(model,effort)=>({model,effort}),busy:()=>false,stale:()=>false,
 async handle(op,a){
  if(op==='codex:schedule-snapshot')return {identity,checkedAt:Date.now(),blocked:false,rows:[{kind:'primary',durationMins:300,percent:10,until:Date.now()+3600000},{kind:'secondary',durationMins:10080,percent:10,until:Date.now()+600000}]}
  if(op==='codex:limits')return [{kind:'primary',label:'5 hours',percent:84,until:Date.now()+600000}]
  if(op==='codex:models')return [{name:'Demo',model:'demo',efforts:['low','medium','high']}]
  return status
 }})
const agents=require(path.join(base,'agents.js'))
agents.codex=({emit,cwd,session,prompt,writable,effort,codexModel})=>{
 const turn='fixture-turn-'+(++turns),thread='fixture-thread-'+turns
 assert.equal(fs.realpathSync.native(cwd),fs.realpathSync.native(project));assert.equal(writable,false);assert.equal(effort,'medium');assert.equal(codexModel,'demo')
 assert.match(prompt,/Workflow fixture stage/)
 emit({kind:'session',value:thread});emit({kind:'provider-turn',threadId:thread,turnId:turn});emit({kind:'text',value:'Synthetic verified result '+turns})
 const terminal=()=>emit({kind:'provider-terminal',threadId:thread,turnId:turn,status:'completed',terminal:true})
 if(mode==='hold')return {done:new Promise(resolve=>{release=()=>{terminal();resolve('')}}),stop(){release?.()},respond(){}}
 if(mode==='complete')terminal()
 return {done:Promise.resolve(''),stop(){},respond(){}}
}
const checks=[];function check(v,label){assert.ok(v,label);checks.push(label)}
let finished=false
function finish(error){if(finished)return;finished=true;console.log(JSON.stringify({ok:!error,checks,turns,error:error&&String(error.stack||error)}));setTimeout(()=>process.exit(error?1:0),1000);app.exit(error?1:0)}
async function until(fn,label,timeout=30000){const limit=Date.now()+timeout;while(Date.now()<limit){if(await fn())return;await wait(100)}throw Error('Timeout: '+label)}
app.on('browser-window-created',(_,win)=>{
 win.hide();win.webContents.setBackgroundThrottling(false)
 win.webContents.once('did-finish-load',async()=>{
  const js=s=>win.webContents.executeJavaScript(s),call=(op,args={})=>js('window.nest.call('+JSON.stringify(op)+','+JSON.stringify(args)+')')
  try{
   await until(()=>js("!document.querySelector('.layout').hidden&&document.querySelector('#startup').hidden&&!document.querySelector('.layout').inert"),'stored login')
   const ready=()=>js("!document.querySelector('#assistantLiveButton')?.hidden")
   if(!await ready()){await until(()=>js("!document.querySelector('#mainCodexAction').hidden"),'local entry');await js("document.querySelector('#mainCodexAction').click()");await wait(150);await js("document.querySelector('#decisionOK')?.click()");await until(ready,'local Codex ready',15000)}
   let db=await call('state'),p=db.projectRegistry.find(x=>x.root===db.root)
   const profile=db.workProfile.id
   const create=async title=>{
    const chats=[]
    for(let i=0;i<2;i++)chats.push(await call('chat:create',{root:db.root,workMode:'code',title:title+' '+i}))
    return call('workflow:create',{profile,projectId:p.id,title,steps:chats.map((c,i)=>({id:'s'+(i+1),chatId:c.id,agent:'codex',model:'demo',effort:'medium',access:c.codexAccess==='write'?'write':'read',prompt:'Workflow fixture stage '+(i+1),inputs:[],outputs:[],requiresApproval:false}))})
   }
   const start=r=>call('workflow:start',{id:r.id,revision:r.revision,consent:true})
   const list=()=>call('workflow:list')
   let r=await create('Complete');check(turns===0,'draft creates no model turn')
   check(await call('workflow:start',{id:r.id,revision:r.revision,consent:false}).then(()=>false,()=>true),'explicit consent required')
   r=await start(r);check(r.status==='completed'&&r.steps.every(s=>s.verified)&&turns===2,'two genuine mock terminal results')
   db=await call('state');check(!('workflow' in db)&&r.steps.every(s=>db.chats.find(c=>c.id===s.chatId)?.messages.at(-1)?.text.includes('Synthetic verified result')),'private ledger and actual chat results')
   r=await create('Stale identity');identity='b'.repeat(64);r=await start(r);check(r.status==='paused'&&turns===2,'fresh account mismatch prevents dispatch');identity='a'.repeat(64)
   r=await create('Cancel');mode='hold';const run=start(r)
   await until(()=>turns===3&&!!release,'first stage running');const active=(await list()).runs.find(x=>x.id===r.id)
   await call('workflow:cancel',{id:r.id,revision:active.revision});release();r=await run
   check(r.status==='cancelled'&&r.steps[0].verified&&r.steps[1].status==='pending'&&turns===3,'stop downstream, preserve current genuine completion')
   r=await create('Uncertain');mode='uncertain';r=await start(r);check(r.status==='uncertain'&&turns===4,'missing provider terminal blocks next stage')
   check(await start(r).then(()=>false,()=>true)&&turns===4,'uncertain stage cannot replay')
   finish()
  }catch(e){try{console.log('FIXTURE_UI',await js("({gate:document.querySelector('#gate')?.hidden,startup:document.querySelector('#startup')?.hidden,layout:document.querySelector('.layout')?.hidden,notice:document.querySelector('#notice')?.textContent})"))}catch{}finish(e)}
 })
})
setTimeout(()=>finish(Error('Workflow fixture timeout')),150000).unref()
require(path.join(base,'main.js'))
