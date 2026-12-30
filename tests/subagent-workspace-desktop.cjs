'use strict'
// Real Electron setup/preload/workspace + actual local JSONL child processes.
// All providers, native choices and network boundaries are synthetic.
const {app,dialog,BrowserWindow,safeStorage}=require('electron'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{spawn}=require('node:child_process')
const home=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'chatik-child-ipc-')),docs=path.join(home,'docs'),sess=path.join(home,'session'),other=path.join(home,'other-project')
for(const d of [docs,sess,other])fs.mkdirSync(d)
app.setPath('userData',home);app.setPath('documents',docs);app.setPath('sessionData',sess);app.commandLine.appendSwitch('disable-background-networking');app.commandLine.appendSwitch('disable-gpu')
const base=path.resolve(__dirname,'../main'),wait=ms=>new Promise(r=>setTimeout(r,ms)),processes=[]
let win,actor,stage='startup',done=false,confirm=false,calls=0
const license={ok:true,license:{devices_used:1,devices_limit:5,plan:'pro',expires_at:'2030-01-01'},profile:{country_name:'Fixture',timezone:'Europe/Amsterdam',locale:'nl_NL'},proxy:{host:'127.0.0.1',type:'http',port:1,login:'fixture',password:'only-test-secret'}}
require(path.join(base,'route.js')).via=async()=>({status:200,text:async()=>''})
const cli=require(path.join(base,'codex.js'));cli.binary=()=> 'fixture';cli.status=async()=>({installed:true,signed:true,managed:true,version:'0.180.0'})
cli.controller=()=>({stop(){},cancelLimits:async()=>{},busy:()=>false,stale:()=>false,selection:(model,effort)=>({model,effort}),handle:async op=>op==='codex:schedule-snapshot'?{identity:'a'.repeat(64),blocked:false,checkedAt:Date.now(),rows:[]}:op==='codex:models'||op==='codex:limits'?[]:{installed:true,signed:true,managed:true}})
const engine=require(path.join(base,'engine.js'));engine.executable=()=>{throw Error('real CLI forbidden')};engine.start=()=>{throw Error('real provider forbidden')}
const agents=require(path.join(base,'agents.js')),real=agents.codex
agents.codex=opts=>{
 assert.equal(opts.writable,false);assert(opts.cwd.startsWith(home+path.sep));calls++
 const role=opts.prompt.includes('Fixture Alpha')?'a':opts.prompt.includes('Fixture Beta')?'b':'parent'
 return real({...opts,bin:'fixture',launch:(_bin,args,launchOpts)=>{
  assert(args.includes('features.multi_agent=false'))
  const child=spawn(process.execPath,[path.join(__dirname,'subagent-provider-fixture.cjs'),role,role==='a'?'12000':'20000',...(role==='a'?[path.join(home,'finish-a')]:[])],{cwd:launchOpts.cwd,env:{...launchOpts.env,ELECTRON_RUN_AS_NODE:'1'},windowsHide:true,stdio:['pipe','pipe','pipe']});processes.push(child);return child
 }})
}
dialog.showOpenDialog=async()=>({canceled:false,filePaths:[other]})
dialog.showMessageBox=async(_w,opt)=>({response:opt.title==='Субагент Чатика'&&confirm?1:0})
function finish(error){if(done)return;done=true;const result={passed:!error,stage,calls,pids:processes.map(x=>x.pid),home,error:error?String(error.stack||error).slice(0,2000):null};fs.writeFileSync(path.join(home,'result-fixture.json'),JSON.stringify(result));console.log(JSON.stringify(result));try{actor?.stop();win?.destroy()}catch{}for(const child of processes)if(child.exitCode===null)child.kill();app.exit(error?1:0);setTimeout(()=>process.exit(error?1:0),1000).unref()}
setTimeout(()=>finish(Error('fixture timeout')),70000).unref()
app.whenReady().then(async()=>{
 let settings={licenseKey:'',dolphinTokenEnc:'plain:fixture-token'}
 const setup=require(path.join(base,'setup.js'))({validate:async key=>key==='fixture-license'?license:{ok:false},run:async()=>({out:'fixture'}),fetchJson:async()=>({status:200,body:{success:true}}),loadSettings:()=>settings,saveSettings:s=>settings=s,authorize:e=>e.sender===win?.webContents&&e.senderFrame===e.sender?.mainFrame,secondaryProfile:false,profileActive:()=>true})
 actor=require(path.join(base,'workspace.js')).workspace({guard:setup.guard,lightSession:setup.lightSession,backend:'https://fixture.invalid',win:()=>win,proxyUrl:p=>'http://'+p.login+':'+p.password+'@'+p.host+':'+p.port,proxy:setup.proxy,isAuthorized:setup.isAuthorized,neuroOfficeEnabled:()=>false,prepareLogin:async()=>{throw Error('Live login forbidden')},setLocalTest:setup.setLocalTest,localTest:setup.localTest,loadSettings:()=>settings,saveSettings:s=>settings=s,encrypt:v=>safeStorage.encryptString(v).toString('base64'),decrypt:v=>safeStorage.decryptString(Buffer.from(v,'base64')),workProfile:{id:'primary',name:'Fixture',secondary:false}})
 win=new BrowserWindow({show:false,width:360,height:300,webPreferences:{preload:path.join(base,'preload.js'),contextIsolation:true,nodeIntegration:false,sandbox:true,backgroundThrottling:false}})
 await win.loadURL('data:text/html;charset=utf-8,<html><body></body></html>')
 const js=s=>win.webContents.executeJavaScript(s),ipc=(op,a={})=>js("window.nest.call("+JSON.stringify(op)+","+JSON.stringify(a)+")")
 stage='license';assert.equal((await js("window.nest.validateLicense('fixture-license')")).ok,true);assert.equal((await js("window.nest.workspace()")).license.plan,'pro')
 await js('window.events=[];window.nest.event(e=>window.events.push(e));true');await ipc('local-test',{enabled:true})
 const state=await ipc('state'),root=state.root,project=state.projectRegistry.find(p=>p.root===root)
 const chat=await ipc('chat:create',{root,title:'Current chat'}),ref={chatId:chat.id,projectId:project.id}
 const view=async()=>assert.equal(await ipc('artifact:view',{root,chatId:chat.id,epoch:require('node:crypto').randomUUID()}),true)
 await view()
 const intent={...ref,role:'research',prompt:'Fixture Alpha',model:'gpt-test',effort:'low'}
 stage='decline';assert.equal((await ipc('subagents:state',ref)).canStart,true);const declined=await ipc('subagents:start',intent);assert(declined.cancelled);assert.equal(calls,0)
 confirm=true;stage='launch';const a=await ipc('subagents:start',intent),b=await ipc('subagents:start',{...intent,role:'review',prompt:'Fixture Beta'});assert(a.child.id!==b.child.id)
 async function until(fn,label){for(let i=0;i<100;i++){const v=await fn();if(v)return v;await wait(100)}throw Error('Timeout '+label)}
 const running=await until(async()=>{const v=await ipc('subagents:state',ref);return v.rows.length===2&&v.rows.every(r=>r.status==='running'&&r.result)?v:null},'two child runtimes');assert.equal(calls,2);assert.notEqual(processes[0].pid,processes[1].pid);assert.equal(running.canStart,false)
 await assert.rejects(ipc('subagents:start',intent));await assert.rejects(ipc('send',{id:chat.id,root,agent:'codex',write:true,prompt:'Must not conflict',files:[],turnId:'33333333-3333-4333-8333-333333333333'}),/субагента/);assert.equal(calls,2)
 stage='switch';const switched=await ipc('project',{});assert.equal(switched.root,other);assert.equal((await ipc('subagents:state',ref)).available,false);await assert.rejects(ipc('subagents:stop',{...ref,id:b.child.id}))
 await ipc('project',{root});await view();const returned=await ipc('subagents:state',ref);assert.equal(returned.rows.length,2)
 stage='stop-one';await ipc('subagents:stop',{...ref,id:b.child.id});fs.writeFileSync(path.join(home,'finish-a'),'1');const final=await until(async()=>{const v=await ipc('subagents:state',ref);return v.rows.every(r=>['completed','cancelled'].includes(r.status))?v:null},'both terminals')
 const ra=final.rows.find(r=>r.id===a.child.id),rb=final.rows.find(r=>r.id===b.child.id);assert.equal(ra.status,'completed');assert(ra.terminalVerified);assert.equal(rb.status,'cancelled');assert.equal(ra.result,'Synthetic a result');assert(!JSON.stringify(final).includes('fixture-secret-output'))
 const saved=(await ipc('state')).chats.find(c=>c.id===chat.id);assert.equal(saved.subagents.length,2)
 const events=await js('window.events');assert(events.some(e=>e.kind==='subagent:change'&&e.child?.status==='running'));assert(events.some(e=>e.kind==='subagent:change'&&e.child?.status==='completed'))
 stage='complete';finish()
}).catch(finish)
