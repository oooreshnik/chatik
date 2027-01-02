'use strict'
// Actual workspace guard + assistant-live + voice dispatcher + native confirmation flow.
// Synthetic broker/connector only: no real profile, API, microphone, or network.
const {app,dialog,BrowserWindow,ipcMain,safeStorage}=require('electron'),assert=require('node:assert/strict'),fs=require('fs'),os=require('os'),path=require('path'),{EventEmitter}=require('events')
const root=path.resolve(__dirname,'..'),manifest=require('../package.json')
// QA-only selection of a direct project release directory. Never inspect an
// installed app or follow a reparse point outside the verified build.
function releaseOutput(root,manifest,disk){
 const name=process.env.QA_RELEASE_DIR??manifest.build.directories.output
 assert(typeof name==='string'&&/^release-310-preview1(?:-[A-Za-z0-9][A-Za-z0-9._-]{0,80})?$/.test(name),'QA_RELEASE_DIR must be a direct 3.1 release directory name')
 const realRoot=disk.realpathSync.native(root),out=path.join(realRoot,name)
 assert.equal(path.dirname(out),realRoot)
 for(const dir of [out,path.join(out,'win-unpacked'),path.join(out,'win-unpacked','resources')]){
  const st=disk.lstatSync(dir)
  assert(st.isDirectory()&&!st.isSymbolicLink(),'Invalid release directory: '+dir)
  assert.equal(disk.realpathSync.native(dir),dir,'Release path redirects through a link')
 }
 const archive=path.join(out,'win-unpacked','resources','app.asar'),st=disk.lstatSync(archive)
 assert(st.isFile()&&!st.isSymbolicLink()&&disk.realpathSync.native(archive)===archive,'Expected physical release ASAR')
 return out
}
const base=process.env.CHECK_ASAR==='1'?path.join(releaseOutput(root,manifest,require('original-fs')),'win-unpacked','resources','app.asar','main'):path.join(root,'main')
const home=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'chatik-31-e2e-'));app.setPath('userData',home);app.setPath('documents',home)
app.commandLine.appendSwitch('disable-background-networking');app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND')
const wait=()=>new Promise(setImmediate)
let ws,sent=[],events=[],handlers={},submitted=[],identity='a'.repeat(64),epoch='current-epoch',dialogResponse=1,dialogHold=null
const target=()=>({profileId:'peer',epoch,identity,busy:true,projects:[{projectId:'pr',name:'Remote',chats:[{chatId:'ch',title:'job',access:'read',canStop:true,turnId:'task-7',status:'working'}]}]})
const broker={config:()=>({enabled:true,available:true}),targets:()=>[target()],heartbeat:()=>{},poll:()=>{},submit:(intent,{confirmed})=>{assert.equal(confirmed,true);submitted.push(intent);return {commandId:'synthetic-command-'+submitted.length,state:'queued'}},close(){}}
const brokerModule=require(path.join(base,'profile-command-broker'));brokerModule.createProfileCommandBroker=()=>broker
const receiver=require(path.join(base,'profile-command-receiver'));receiver.createProfileCommandReceiver=()=>({identity:()=>identity,refresh:async()=>identity,clear(){}})
const liveModule=require.resolve(path.join(base,'assistant-live.js')),realLive=require(liveModule)
require.cache[liveModule].exports={...realLive,createLiveAssistant:opts=>realLive.createLiveAssistant({...opts,connector:(_,key)=>{
 assert.equal(key,'fixture-opaque-key');ws=new EventEmitter;ws.send=x=>(sent.push(x),true);ws.close=()=>{};return ws
}})}
dialog.showMessageBox=async()=>{if(dialogHold)await dialogHold;return {response:dialogResponse}}
app.whenReady().then(async()=>{
 const w=await fixture(),opened=[]
 const guard=(op,fn)=>handlers[op]=fn
 const win=()=>w,wc=w.webContents
 let settings={licenseKey:'fixture',assistantLive:{keyEnc:'enc:fixture-opaque-key',voice:'Kore'}}
 const activityShare={base:home,authorized:()=>true,profiles:()=>[{id:'primary',name:'Основной',status:'active'},{id:'peer',name:'Почта',status:'active'}]}
 const actor=require(path.join(base,'workspace.js')).workspace({guard,win,backend:'fixture',proxyUrl:()=> 'http://localhost:1',proxy:()=>({type:'http',host:'localhost',port:1}),prepareLogin:async()=>{},localTest:()=>true,isAuthorized:()=>true,loadSettings:()=>settings,saveSettings:s=>settings=s,encrypt:s=>'enc:'+s,decrypt:s=>s.slice(4),activityShare,openWorkingProfile:id=>{opened.push(id);return {launched:true,profile:{id}}}})
 const call=(op,a={})=>handlers['work:call']({sender:wc,senderFrame:wc.mainFrame},op,a)

 let held=null,requests=0,probes=0
 quota=async()=>{if(held)await held;return {identity,checkedAt:Date.now(),rows:[],blocked:false}}
 transport=async(_p,url,o)=>{
  if(o.method==='HEAD'){probes++;return new Response(null,{status:200})}
  assert.match(url,/streamGenerateContent/);requests++
  assert.ok(!o.body.includes('task-7'))
  return new Response('data: '+JSON.stringify({candidates:[{content:{parts:[{text:'{"order":[0,1]}'}]}}]})+'\n\n')
 }
 const uuid=require('node:crypto').randomUUID,db=await call('state'),context={root:db.root}
 const a=await call('chat:create',{...context,title:'Заметки'}),b=await call('chat:create',{...context,title:'Факты'})
 await call('chatAccess',{id:a.id,value:'read'})
 const view=c=>call('artifact:view',{...context,chatId:c.id,epoch:uuid()})
 assert.ok(await view(a))
 const command=(text,mode='Auto',requestId=uuid())=>call('voice31:request',{text,mode,requestId,selection:{model:'fixture',effort:'low'}})
 const resolve=(result,accept=true)=>call('voice31:resolve',{requestId:result.requestId,accept})
 const history=()=>call('voice31:open')
 const start=await history()
 assert.deepEqual(start.rows,[])
 const list=await command('Какие у меня профили и что в них выполняется?')
 assert.equal(list.outcome,'observed',list.message);assert.match(list.message,/Почта/);assert.match(list.message,/Основной/)
 assert.match((await command('Как идут задачи во втором профиле? Что в очереди?')).message,/task-7/)
 assert.equal((await command('открой профиль Чужой')).outcome,'blocked')
 assert.equal((await command('Поставь задачу в очередь профиля Почта на 14:30: план')).decision.reason,'cross')
 const p=await command('Открой второй профиль Почта')
 assert.equal(p.outcome,'pending',p.message);assert.equal(opened.length,0)
 assert.equal((await resolve(p)).outcome,'requested')
 await assert.rejects(resolve(p));assert.deepEqual(opened,['peer'])
 assert.equal((await command('open profile peer')).decision.reason,'no_progress')
 const stale=await command('Останови задачу task-7 в профиле Почта')
 epoch='next-epoch'
 await assert.rejects(resolve(stale));assert.equal(submitted.length,0)
 const deny=await command('Останови задачу task-7 в профиле Почта')
 dialogResponse=0;assert.equal((await resolve(deny)).outcome,'cancelled');dialogResponse=1
 const stop=await command('Останови задачу task-7 в профиле Почта')
 assert.equal((await resolve(stop)).outcome,'queued');assert.equal(submitted.length,1);assert.equal(submitted[0].turnId,'task-7')
 const project=db.projectRegistry.find(x=>x.root===db.root)
 const nav=await command('Открой проект '+project.id+', чат Факты')
 assert.equal(nav.outcome,'pending',nav.message)
 assert.equal((await resolve(nav)).navigation.chatId,b.id)
 await view(b);assert.ok(await call('voice31:navigated',{requestId:nav.requestId}))
 assert.equal((await history()).active,start.active);await view(a)
 const rebind=await command('Открой чат Факты');await view(b);await assert.rejects(resolve(rebind));await view(a)
 assert.equal(requests+probes,0)
 const plan=await command('проекты и чаты')
 assert.equal(plan.decision.route,'Deep');assert.equal(plan.outcome,'observed',plan.message);assert.equal(plan.steps.length,2)
 assert.equal(requests,1)
 const now=new Date(),clock=now.getHours()===23&&now.getMinutes()>55?'':' на 23:59'
 const schedule='Поставь задачу в очередь этого профиля'+clock+': тест'
 let release
 const cancel=await command(schedule)
 assert.equal(cancel.outcome,'pending',cancel.message)
 held=new Promise(r=>release=r)
 const pending=resolve(cancel);const check=assert.rejects(pending)
 for(let i=0;i<20&&!probes;i++)await wait()
 assert.ok(probes);await call('voice31:cancel');release();await check;held=null
 assert.match((await command('очередь')).message,/Очередь · 0/)
 const scheduled=await resolve(await command(schedule))
 assert.equal(scheduled.outcome,'scheduled')
 assert.match((await command('очередь')).message,/Очередь · 1/)
 await call('assistant:arm',{dispatcher:true});await call('assistant:start',{...context,chat:a.id,dispatcher:true,transport:1})
 ws.emit('open');ws.emit('message',{setupComplete:{}})
 ws.emit('message',{serverContent:{inputTranscription:{text:'Сколько задач?',finished:true}}})
 await wait()
 const record=await history()
 assert.equal(record.rows.at(-1).route,'Fast')
 ws.emit('message',{serverContent:{outputTranscription:{text:'Принято',finished:true},turnComplete:true}})
 await call('assistant:stop')
 assert.equal((await history()).rows.at(-1).text,'Принято')
 const disk=fs.readdirSync(home).find(x=>/^voice31-.*dat$/.test(x))
 assert.ok(disk&&safeStorage.isEncryptionAvailable())
 const encrypted=fs.readFileSync(path.join(home,disk))
 assert.ok(!encrypted.includes('Сколько задач'))
 const reopened=require(path.join(base,'voice-history')).history({scope:()=>disk.slice(8,-4),home,safe:safeStorage}).view()
 assert.equal(reopened.active,start.active);assert.ok(reopened.rows.some(x=>x.receipt?.state==='scheduled'))
 settings.licenseKey='second';assert.deepEqual((await history()).rows,[]);settings.licenseKey='fixture'
 assert.equal((await history()).active,start.active)
 ipcMain.handle('test-call',handlers['work:call'])
 const js=s=>wc.executeJavaScript(s,true)
 await w.loadFile(path.join(home,'ui.html'))
 const initialNetwork=requests+probes
 const samples=await js("(async()=>{const values=[];for(let i=0;i<108;i++){const text=['профили','сколько задач','чаты','projects','how many tasks','статус агента','queue','что в очереди','задачи во втором профиле'][i%9],start=performance.now();const r=await bridge.call('voice31:request',{text,mode:'Auto',requestId:crypto.randomUUID()});values.push([performance.now()-start,r.timing.localMs,r.decision.route,r.outcome,r.timing.calls])}return values})()")
 assert.ok(samples.every(x=>x[2]==='Fast'&&x[3]==='observed'&&x[4]===0));assert.equal(requests+probes,initialNetwork)
 const dist=i=>{const a=samples.map(r=>r[i]).sort((a,b)=>a-b);return {p50:+a[Math.ceil(a.length*.5)-1].toFixed(2),p95:+a[Math.ceil(a.length*.95)-1].toFixed(2)}}
 console.log(JSON.stringify({scopedReads:samples.length,routerMs:dist(1),rendererIpcWithHistoryMs:dist(0),network:0}))
 const until=async s=>{for(let i=0;i<70;i++){if(await js(s))return;await new Promise(r=>setTimeout(r,50))}throw Error(s+' '+await js('window.failure'))}
 await js("document.querySelector('#assistantLiveButton').click()")
 await until("!document.querySelector('.vd').hidden")
 const submit=text=>js("document.querySelector('.vd input').value="+JSON.stringify(text)+";document.querySelector('.vd form').requestSubmit()")
 await submit('Что в очереди?')
 await until("document.querySelector('.vd-state').textContent.includes('сводка')")
 await submit('Открой профиль Почта')
 await until("!document.querySelector('.vd-pending').hidden")
 for(const width of [1280,390,360]){
  w.setContentSize(width,760)
  await new Promise(r=>setTimeout(r,300))
  await wc.capturePage();await new Promise(r=>setTimeout(r,140))
  assert.ok(await js("document.querySelector('.vd input').offsetWidth>=116 && document.querySelector('.vd form').scrollWidth<=document.querySelector('.vd form').clientWidth"),'usable command input '+width)
  fs.writeFileSync(path.join(root,'qa31','voice-'+width+'.png'),(await wc.capturePage()).toPNG())
  assert.ok(await js("(()=>{const n=document.querySelector('.vd-accept'),r=n.getBoundingClientRect();return r.width>0&&r.right<=innerWidth&&r.bottom<=innerHeight&&n.contains(document.elementFromPoint(r.x+5,r.y+8))})()"),'confirm hit '+width)
 }
 await js("document.querySelector('.vd-no').click()")
 await until("document.querySelector('.vd-pending').hidden")
 assert.equal(opened.length,1)
 await call('voice31:history',{action:'new'})
 assert.equal((await history()).rows.length,0)
 actor.stop()
 console.log('PASS broker, navigation, scheduler, late cancellation, SSE, DPAPI, transcript, isolated renderer IPC, widths')
 app.exit(0)
}).catch(e=>{console.error(e);app.exit(1)})
let quota,transport
async function fixture(){
 const cli=require(path.join(base,'codex')),original=cli.controller
 cli.controller=opts=>{
  const c=original(opts)
  return {...c,stale:()=>false,selection:(model,effort)=>({model,effort}),handle:async op=>{assert.equal(op,'codex:schedule-snapshot');return quota()}}
 }
 require(path.join(base,'route')).via=(...args)=>transport(...args)
 const preload=path.join(home,'ipc.cjs')
 fs.writeFileSync(preload,"const {contextBridge,ipcRenderer}=require('electron');contextBridge.exposeInMainWorld('bridge',{call:(op,v)=>ipcRenderer.invoke('test-call',op,v),event:f=>ipcRenderer.on('work:event',(_,e)=>f(e))})")
 const contents="import '../renderer/assistant-live.css';import '../renderer/orchestrator.css';import {mountAssistant} from '../renderer/assistant-live.mjs';window.test=mountAssistant({api:bridge,call:bridge.call,notify:m=>window.failure=m,allowed:()=>true,context:()=>({})})"
 require('esbuild').buildSync({stdin:{resolveDir:__dirname,contents},bundle:true,outfile:path.join(home,'ui.js')})
 fs.writeFileSync(path.join(home,'ui.html'),'<meta charset=utf-8><meta http-equiv="Content-Security-Policy" content="default-src \'self\';style-src \'self\' \'unsafe-inline\';font-src data: \'self\'"><link rel="stylesheet" href="ui.css"><body data-theme="dark" style="background:#082733"><button id="voiceButton">Микрофон</button><aside class="assistant-proposals"></aside><script src="ui.js"></script>')
 const w=new BrowserWindow({show:false,width:1280,height:760,useContentSize:true,webPreferences:{preload,sandbox:true,contextIsolation:true,backgroundThrottling:false,offscreen:true}})
 w.webContents.session.setPermissionRequestHandler((_w,_p,reply)=>reply(false))
 w.webContents.on('paint',()=>{})
 w.webContents.on('console-message',(_e,l,msg)=>{if(l>=2)console.warn(msg)})
 return w
}
