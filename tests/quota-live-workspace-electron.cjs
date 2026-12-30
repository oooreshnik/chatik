'use strict'
// Isolated real Electron setup/preload/workspace IPC fixture. No user DB,
// provider network calls, real agent process, or production renderer required.
const {app,dialog,BrowserWindow,safeStorage}=require('electron'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const home=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'chatik-quota-live-21-')),docs=path.join(home,'docs'),sess=path.join(home,'session'),projectB=path.join(home,'project-b')
for(const d of [docs,sess,projectB])fs.mkdirSync(d)
app.setPath('userData',home);app.setPath('documents',docs);app.setPath('sessionData',sess)
app.commandLine.appendSwitch('disable-background-networking');app.commandLine.appendSwitch('disable-gpu');app.commandLine.appendSwitch('disable-http-cache')
const base=path.resolve(__dirname,'../main'),wait=ms=>new Promise(r=>setTimeout(r,ms))
let calls=0,readCalls=0,controllerReads=0,clock=Date.now(),stopped=[],stage='startup',done=false,win,workspace
const tasks=new Map(),quotaRows=(percent=20)=>[{kind:'primary',durationMins:300,percent,resetAt:clock+3600000},{kind:'secondary',durationMins:10080,percent:30,resetAt:clock+86400000}]
const q=require(path.join(base,'quota-refresh.js')),actualQuota=q.createQuotaRefresh;q.createQuotaRefresh=opts=>actualQuota({...opts,now:()=>clock})
const fixture={ok:true,license:{devices_used:1,devices_limit:5,plan:'pro',expires_at:'2030-01-01'},profile:{country_name:'Fixture',timezone:'Europe/Amsterdam',locale:'nl_NL'},proxy:{host:'127.0.0.1',type:'http',port:1,login:'fixture',password:'only-test-secret'}}
require(path.join(base,'route.js')).via=async()=>({status:200,text:async()=>''})
const cli=require(path.join(base,'codex.js'))
cli.binary=()=> 'fixture';cli.status=async()=>({installed:true,signed:true,managed:true,version:'0.180.0'})
cli.controller=()=>({stop(){},cancelLimits:async()=>{},busy:()=>false,stale:()=>false,selection:(model,effort)=>({model,effort}),handle:async op=>op==='codex:schedule-snapshot'?{identity:'a'.repeat(64),blocked:false,checkedAt:Date.now(),rows:[]}:op==='codex:limits'?(controllerReads++,quotaRows()):op==='codex:models'?[]:{installed:true,signed:true,managed:true}})
const engine=require(path.join(base,'engine.js'));engine.executable=()=>{throw Error('real CLI forbidden')};engine.start=()=>{throw Error('real provider forbidden')}
require(path.join(base,'agents.js')).codex=({emit,cwd,prompt})=>{
 assert(cwd.startsWith(home+path.sep));calls++
 const key=prompt.includes('Fixture Alpha')?'a':prompt.includes('Fixture Beta')?'b':null;assert(key)
 let resolve,finished=false;const done=new Promise(r=>resolve=r)
 const complete=cancelled=>{if(finished)return;finished=true;emit({kind:'provider-terminal',terminal:true,status:cancelled?'cancelled':'completed'});resolve(cancelled?'Stopped mock':'')}
 tasks.set(key,{complete,cwd,emit})
 emit({kind:'session',value:'fixture-thread-'+key});emit({kind:'provider-turn',turnId:'fixture-provider-turn-'+key});emit({kind:'text',value:'Hello '})
 emit({kind:'live-work',event:{type:'command',phase:'started',itemId:'fixture-command-'+key,label:'Fixture',at:Date.now()}})
 emit({kind:'text',value:'world'})
 emit({kind:'live-work',event:{type:'command',phase:'completed',itemId:'fixture-command-'+key,label:'Fixture',durationMs:42,exitCode:0,at:Date.now()}})
 return {done,stop:()=>{stopped.push(key);complete(true)},respond(){},steer:async()=>{},readQuota:async()=>{readCalls++;return quotaRows(45)}}
}
dialog.showOpenDialog=async()=>({canceled:false,filePaths:[projectB]})
dialog.showMessageBox=async(_w,o)=>({response:o.defaultId??0})
function finish(err){
 if(done)return;done=true;console.log(JSON.stringify({passed:!err,stage,calls,stopped,home,error:err?String(err.stack||err):null}))
 try{workspace?.stop();win?.destroy()}catch{}
 app.exit(err?1:0);setTimeout(()=>process.exit(err?1:0),1000).unref()
}
setTimeout(()=>finish(Error('fixture timeout')),70000).unref()
app.whenReady().then(async()=>{
 let settings={licenseKey:'',dolphinTokenEnc:'plain:fixture-token'}
 const setup=require(path.join(base,'setup.js'))({validate:async key=>key==='fixture-license'?fixture:{ok:false},run:async()=>({out:'fixture'}),fetchJson:async()=>({status:200,body:{success:true}}),loadSettings:()=>settings,saveSettings:s=>settings=s,authorize:e=>e.sender===win?.webContents&&e.senderFrame===e.sender?.mainFrame,secondaryProfile:false,profileActive:()=>true})
 workspace=require(path.join(base,'workspace.js')).workspace({guard:setup.guard,lightSession:setup.lightSession,backend:'https://fixture.invalid',win:()=>win,proxyUrl:p=>'http://'+p.login+':'+p.password+'@'+p.host+':'+p.port,proxy:setup.proxy,isAuthorized:setup.isAuthorized,neuroOfficeEnabled:()=>false,prepareLogin:async()=>{throw Error('Live login forbidden')},setLocalTest:setup.setLocalTest,localTest:setup.localTest,loadSettings:()=>settings,saveSettings:s=>settings=s,encrypt:v=>safeStorage.encryptString(v).toString('base64'),decrypt:v=>safeStorage.decryptString(Buffer.from(v,'base64')),workProfile:{id:'primary',name:'Fixture',secondary:false}})
 win=new BrowserWindow({show:false,width:360,height:300,webPreferences:{preload:path.join(base,'preload.js'),contextIsolation:true,nodeIntegration:false,sandbox:true,backgroundThrottling:false}})
 await win.loadURL('data:text/html;charset=utf-8,<html><body></body></html>')
 const js=s=>win.webContents.executeJavaScript(s),ipc=(op,a={})=>js("window.nest.call("+JSON.stringify(op)+","+JSON.stringify(a)+")")
 stage='license';assert.equal((await js("window.nest.validateLicense('fixture-license')")).ok,true)
 assert.equal((await js("window.nest.workspace()")).license.plan,'pro')
 await js('window.events=[];window.nest.event(e=>window.events.push(e));true')
 await ipc('local-test',{enabled:true})
 const initial=await ipc('state'),rootA=initial.root;assert(rootA&&rootA!==projectB)
 stage='idle-read';const idle=await ipc('codex:quota-refresh');assert.equal(idle.rows[0].percent,20);assert.equal(controllerReads,1)
 const a=await ipc('chat:create',{root:rootA,title:'Alpha chat'}),ta='11111111-1111-4111-8111-111111111111'
 const pendingA=ipc('send',{id:a.id,root:rootA,agent:'codex',write:false,prompt:'Fixture Alpha',files:[],turnId:ta})
 async function until(fn,label){for(let i=0;i<80;i++){const v=await fn();if(v)return v;await wait(100)}throw Error('Timeout '+label)}
 stage='first-running';await until(async()=>{const v=await ipc('active-projects:list');return v.rows.find(r=>r.chatId===a.id&&r.providerStarted)},'Alpha started')
 const controllerAtStart=controllerReads
 clock+=1000;tasks.get('a').emit({kind:'provider-quota-snapshot',rows:quotaRows(25)})
 await until(async()=>{const ev=await js('window.events');return ev.find(e=>e.kind==='codex:quota-snapshot'&&e.rows[0].percent===25)},'provider event')
 const first=await ipc('codex:quota-refresh');assert.equal(first.source,'provider-event');assert.equal(controllerReads,controllerAtStart);assert.equal(readCalls,0)
 clock+=61000
 stage='active-read';const active=await ipc('codex:quota-refresh')
 assert.equal(active.rows[0].percent,45);assert.equal(readCalls,1);assert.equal(controllerReads,controllerAtStart)
 const cached=await ipc('codex:quota-refresh');assert.equal(cached.checkedAt,active.checkedAt);assert.equal(readCalls,1)
 stage='parallel';const switched=await ipc('project',{});assert.equal(switched.root,projectB)
 const b=await ipc('chat:create',{root:projectB,title:'Beta chat'}),tb='22222222-2222-4222-8222-222222222222'
 const pendingB=ipc('send',{id:b.id,root:projectB,agent:'codex',write:false,prompt:'Fixture Beta',files:[],turnId:tb})
 await until(async()=>{const v=await ipc('active-projects:list');return v.rows.length===2&&v.rows.every(r=>r.providerStarted)},'two jobs')
 const beforeParallel=controllerReads;clock+=61000
 const parallel=await ipc('codex:quota-refresh');assert.equal(parallel.rows[0].percent,45);assert.equal(readCalls,2);assert.equal(controllerReads,beforeParallel)
 assert.equal(calls,2);assert.deepEqual(stopped,[])
 tasks.get('a').complete(false);tasks.get('b').complete(false);await pendingA;await pendingB
 stage='ended';clock+=61000;const beforeEnd=controllerReads;await ipc('codex:quota-refresh');assert.equal(controllerReads,beforeEnd+1)
 assert.equal((await ipc('active-projects:list')).rows.length,0)
 stage='complete';finish()
}).catch(finish)
