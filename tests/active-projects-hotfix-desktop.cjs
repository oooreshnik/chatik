'use strict'
// Isolated real Electron setup/preload/workspace IPC fixture. No user DB,
// provider network calls, real agent process, or production renderer required.
const {app,dialog,BrowserWindow,safeStorage}=require('electron'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const home=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'chatik-active-hotfix-')),docs=path.join(home,'docs'),sess=path.join(home,'session'),projectB=path.join(home,'project-b')
for(const d of [docs,sess,projectB])fs.mkdirSync(d)
app.setPath('userData',home);app.setPath('documents',docs);app.setPath('sessionData',sess)
app.commandLine.appendSwitch('disable-background-networking');app.commandLine.appendSwitch('disable-gpu');app.commandLine.appendSwitch('disable-http-cache')
const base=path.resolve(__dirname,'../main'),wait=ms=>new Promise(r=>setTimeout(r,ms))
let calls=0,stopped=[],stage='startup',done=false,win,workspace
const tasks=new Map()
const fixture={ok:true,license:{devices_used:1,devices_limit:5,plan:'pro',expires_at:'2030-01-01'},profile:{country_name:'Fixture',timezone:'Europe/Amsterdam',locale:'nl_NL'},proxy:{host:'127.0.0.1',type:'http',port:1,login:'fixture',password:'only-test-secret'}}
require(path.join(base,'route.js')).via=async()=>({status:200,text:async()=>''})
const cli=require(path.join(base,'codex.js'))
cli.binary=()=> 'fixture';cli.status=async()=>({installed:true,signed:true,managed:true,version:'0.180.0'})
cli.controller=()=>({stop(){},cancelLimits:async()=>{},busy:()=>false,stale:()=>false,selection:(model,effort)=>({model,effort}),handle:async op=>op==='codex:schedule-snapshot'?{identity:'a'.repeat(64),blocked:false,checkedAt:Date.now(),rows:[]}:op==='codex:models'||op==='codex:limits'?[]:{installed:true,signed:true,managed:true}})
const engine=require(path.join(base,'engine.js'));engine.executable=()=>{throw Error('real CLI forbidden')};engine.start=()=>{throw Error('real provider forbidden')}
require(path.join(base,'agents.js')).codex=({emit,cwd,prompt})=>{
 assert(cwd.startsWith(home+path.sep));calls++
 const key=prompt.includes('Fixture Alpha')?'a':prompt.includes('Fixture Beta')?'b':null;assert(key)
 let resolve,finished=false;const done=new Promise(r=>resolve=r)
 const complete=cancelled=>{if(finished)return;finished=true;emit({kind:'provider-terminal',terminal:true,status:cancelled?'cancelled':'completed'});resolve(cancelled?'Stopped mock':'')}
 tasks.set(key,{complete,cwd})
 emit({kind:'session',value:'fixture-thread-'+key});emit({kind:'provider-turn',turnId:'fixture-provider-turn-'+key});emit({kind:'text',value:'Hello '})
 emit({kind:'live-work',event:{type:'command',phase:'started',itemId:'fixture-command-'+key,label:'Fixture',at:Date.now()}})
 emit({kind:'text',value:'world'})
 emit({kind:'live-work',event:{type:'command',phase:'completed',itemId:'fixture-command-'+key,label:'Fixture',durationMs:42,exitCode:0,at:Date.now()}})
 return {done,stop:()=>{stopped.push(key);complete(true)},respond(){},steer:async()=>{}}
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
 const a=await ipc('chat:create',{root:rootA,title:'Alpha chat'}),ta='11111111-1111-4111-8111-111111111111'
 const pendingA=ipc('send',{id:a.id,root:rootA,agent:'codex',write:true,prompt:'Fixture Alpha',files:[],turnId:ta})
 async function until(fn,label){for(let i=0;i<80;i++){const v=await fn();if(v)return v;await wait(100)}throw Error('Timeout '+label)}
 stage='first-running';const rowA=await until(async()=>{const v=await ipc('active-projects:list');return v.rows.find(r=>r.chatId===a.id&&r.providerStarted)},'Alpha started')
 assert.equal(rowA.turnId,ta);assert(rowA.startedAt&&rowA.updatedAt);assert(!('root' in rowA));assert.equal(rowA.action,'command')
 stage='project-switch';const switched=await ipc('project',{});assert.equal(switched.root,projectB)
 const b=await ipc('chat:create',{root:projectB,title:'Beta chat'}),tb='22222222-2222-4222-8222-222222222222'
 const pendingB=ipc('send',{id:b.id,root:projectB,agent:'codex',write:true,prompt:'Fixture Beta',files:[],turnId:tb})
 stage='two-running';const both=await until(async()=>{const v=await ipc('active-projects:list');return v.rows.length===2&&v.rows.every(r=>r.providerStarted)?v:null},'two real active jobs')
 assert.equal(calls,2);assert.notEqual(both.rows[0].projectId,both.rows[1].projectId);assert.notEqual(tasks.get('a').cwd,tasks.get('b').cwd)
 const rowB=both.rows.find(r=>r.chatId===b.id);assert(rowB)
 await assert.rejects(ipc('active-projects:open',{projectId:rowA.projectId,chatId:b.id,turnId:tb}))
 stage='navigate-a';const nav=await ipc('active-projects:open',{projectId:rowA.projectId,chatId:a.id,turnId:ta});assert.equal(nav.state.root,rootA);assert.equal(nav.chatId,a.id);assert.equal(nav.state.activeProjects.rows.length,2);assert.deepEqual(stopped,[])
 const mockEvents=await js('window.events');assert(mockEvents.some(e=>e.kind==='active-projects'&&e.rows?.length===2))
 stage='stop-one';await ipc('stop',{chatId:a.id,turnId:ta});const finalA=await pendingA
 assert.equal(finalA.messages.at(-1).cancelled,true);assert.deepEqual(stopped,['a'])
 const liveA=finalA.liveWork.find(r=>r.turnId===ta);assert.equal(liveA.event.phase,'completed');assert.deepEqual(liveA.anchor,{messageIndex:finalA.messages.length-1,textOffset:6,sequence:0});assert.equal(finalA.messages.at(-1).turnId,ta)
 const one=await ipc('active-projects:list');assert.equal(one.rows.length,1);assert.equal(one.rows[0].chatId,b.id)
 await assert.rejects(ipc('active-projects:open',{projectId:rowA.projectId,chatId:a.id,turnId:ta}))
 stage='navigate-b';const navB=await ipc('active-projects:open',{projectId:rowB.projectId,chatId:b.id,turnId:tb});assert.equal(navB.state.root,projectB);assert.equal(navB.chatId,b.id)
 tasks.get('b').complete(false);const finalB=await pendingB;assert.equal(finalB.messages.at(-1).text,'Hello world');assert(!finalB.messages.at(-1).cancelled)
 assert.equal((await ipc('active-projects:list')).rows.length,0);assert.deepEqual(stopped,['a'])
 stage='complete';finish()
}).catch(finish)
