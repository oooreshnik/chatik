'use strict'
const {app,BrowserWindow,ipcMain,session}=require('electron'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const root=path.resolve(__dirname,'..'),home=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'chatik21-command-profile-'))
app.setPath('userData',home);app.commandLine.appendSwitch('disable-background-networking');app.commandLine.appendSwitch('disable-gpu')
const appFixture = String.raw`
import {mountDispatcher} from './renderer/command-dispatcher.mjs'
import {commandProfileMark} from './renderer/command-center.mjs'
import {runNewProfileOnboarding} from './renderer/pro-onboarding.mjs'
import './renderer/command-dispatcher.css'
import './renderer/command-timeline.css'
const now=Date.now(),events=[]
const row=(p,c,t,n,s='working')=>({projectId:p,projectName:'Project '+p,chatId:c,chatTitle:n,turnId:t,status:s,provider:'codex',providerStarted:s!=='preparing',startedAt:now-6000})
let stateOverride=null,mainRows=[row('a','c1','t1','Active Alpha'),row('b','c2','t2','Active Beta','preparing')],peerRows=[row('d','c4','t4','Peer Delta'),row('e','c5','t5','Peer Epsilon')]
let roster=[{id:'primary',name:'Current',status:'active',current:true,running:true,identity:{version:1,mascot:'orbit',accent:'mint',theme:'dark'}},{id:'peer',name:'Peer',status:'active',running:true,identity:{version:1,mascot:'forge',accent:'amber',theme:'dark'}},{id:'empty',name:'Idle',status:'active',running:true},{id:'other',name:'Not permitted',status:'active',running:true}]
const targets=()=>[{profileId:'peer',epoch:'ep',busy:!!peerRows.length,asOf:Date.now(),projects:[],tasksKnown:true,activeTasks:peerRows},{profileId:'empty',epoch:'ee',busy:false,asOf:Date.now(),projects:[],tasksKnown:true,activeTasks:[]}]
const call=async(op,a)=>{events.push([op,a]);if(op==='command-center:control-targets')return targets();if(op==='command-center:control-config')return {enabled:true,available:true,senders:[]};if(op==='command-center:schedule-list')return {profileId:'primary',rows:[],available:true};throw Error(op)}
const ctl=mountDispatcher({host:document.querySelector('#host'),call,notify:t=>events.push(['notice',t]),allowed:()=>true,profileId:()=> 'primary',profiles:async()=>({manage:true,limit:5,profiles:roster.map(p=>p.current?{...p,live:{authorized:true,state:stateOverride||(mainRows.length?'working':'idle'),tasksKnown:true,activeTasks:mainRows,lastSeen:Date.now()}}:p)}),profileMark:commandProfileMark,openTask:r=>events.push(['task',r]),createProfile:()=>runNewProfileOnboarding(window.fixtureAPI.pro),voiceAvailable:()=>false})
window.fixture={events,override(v){stateOverride=v;return ctl.refresh(true)},states(){mainRows=[row('a','c1','t1','Await confirmation','approval')];peerRows=[row('d','c4','t4','Preparing','preparing')];return ctl.refresh(true)},done(){mainRows=[];peerRows=[];return ctl.refresh(true)},ctl};ctl.activate()
`
const fixture=path.join(home,'fixture');fs.mkdirSync(fixture)
const bundle=require('esbuild').buildSync({stdin:{contents:appFixture,resolveDir:root,loader:'js'},bundle:true,write:false,outfile:path.join(fixture,'app.js'),target:'chrome128',loader:{'.json':'json','.woff2':'dataurl'}})
for(const f of bundle.outputFiles)fs.writeFileSync(f.path,f.contents)
fs.writeFileSync(path.join(fixture,'index.html'),'<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="app.css"><style>:root{--base:#171b20;--card:#20252c;--soft:#29313a;--tint:#183d3b;--accent:#44d9c6;--ink:#f1f5f7;--muted:#a0a9b5;--line:#37414b}body{margin:12px;background:var(--base);color:var(--ink);font:14px system-ui}*{box-sizing:border-box}[hidden]{display:none!important}</style><main id="host"></main><script src="app.js"></script>')
fs.writeFileSync(path.join(fixture,'preload.cjs'),"const {contextBridge,ipcRenderer}=require('electron');contextBridge.exposeInMainWorld('fixtureAPI',{pro:(op,a)=>ipcRenderer.invoke('setup:pro-onboarding',op,a),start:async()=>{await ipcRenderer.invoke('setup:license',null);return ipcRenderer.invoke('setup:local')}})")
const {registry}=require('../main/working-profiles'),records=registry(home,{alive:()=>false}),profiles=()=>records.handle('list',{},'primary',()=>true).profiles
const key='fixture-pro',proxy={type:'http',host:'fixture.example',port:1234,login:'never renderer',password:'never renderer'},license={ok:true,license:{plan:'pro',country:'DE',expires_at:'2030-01-01'},profile:{country_name:'Germany'},proxy}
let settings={licenseKey:key,lastVerifiedPlan:'pro'},w,checks=[],finished=false
const wait=ms=>new Promise(r=>setTimeout(r,ms))
function finish(code,error){if(finished)return;finished=true;fs.writeFileSync(path.join(home,'result.json'),JSON.stringify({pass:code===0,checks,error:error?.stack},null,2));if(error)console.error(error);console.log(home);app.exit(code)}
app.whenReady().then(async()=>{
 session.defaultSession.webRequest.onBeforeRequest((d,cb)=>cb({cancel:!d.url.startsWith('file:')&&!d.url.startsWith('data:')}))
 w=new BrowserWindow({show:false,width:1280,height:850,webPreferences:{preload:path.join(fixture,'preload.cjs'),sandbox:true,contextIsolation:true,nodeIntegration:false}})
 require('../main/setup')({validate:async()=>license,fetchJson:async()=>{throw Error('network prohibited')},saveSettings:s=>settings=s,loadSettings:()=>settings,run:async()=>{},authorize:e=>e.sender===w.webContents&&e.senderFrame===w.webContents.mainFrame,
  proOnboarding:{profileId:'primary',getName:()=>profiles()[0].name,getIdentity:()=>null,inspectEnvironment:()=>({version:1,providers:[{id:'codex',integration:'supported',checks:[{id:'codex',state:'detected'}]},{id:'claude',integration:'protected-environment',checks:[]},{id:'antigravity',integration:'planned',checks:[]}]}),rename:()=>{throw Error('Primary rename prohibited in creation fixture')},...require('./fixture-routes-22.cjs')(license,'DE'),createProfile:a=>records.handle('create',a,'primary',()=>true)}})
 // Establish a real authorized legacy primary via existing setup handlers, not a bypass.
 // Pass the same fixture IPC from the renderer in isolated preload.
 await w.loadFile(path.join(fixture,'index.html'))
 const q=s=>w.webContents.executeJavaScript(s),until=async s=>{for(let i=0;i<80;i++){if(await q(s))return;await wait(50)}throw Error('Timeout '+s)},ok=(value,label)=>{assert(value,label);checks.push(label);console.log('PASS '+label)},click=async s=>q('document.querySelector('+JSON.stringify(s)+').click()')
 await until('document.querySelectorAll(".ccd-profile-card").length===4')
 ok(await q('document.querySelector("[data-profile-id=primary] .pi-mascot").dataset.mascot==="orbit"&&document.querySelector("[data-profile-id=peer] .pi-mascot").dataset.mascot==="forge"&&!document.querySelector("[data-profile-id=other] .pi-mascot")'),'exact existing profile mascots with neutral fallback')
 ok(await q('document.querySelector("[data-profile-id=primary] .ccd-active-tasks").textContent.includes("Active Alpha")&&document.querySelector("[data-profile-id=primary] .ccd-active-tasks").textContent.includes("Active Beta")'),'two actual local task names and projects')
 ok(await q('document.querySelector("[data-profile-id=peer] .ccd-active-tasks").textContent.includes("Peer Delta")&&document.querySelector("[data-profile-id=peer] .ccd-active-tasks").textContent.includes("Peer Epsilon")'),'permitted peer multiple actual tasks')
 ok(await q('document.querySelector("[data-profile-id=empty] .ccd-active-tasks").textContent.includes("Нет активных")&&document.querySelector("[data-profile-id=other] .ccd-active-tasks").textContent.includes("нет данных")'),'known zero vs unavailable')
 await click('[data-profile-id=primary] [data-turn-id=t2] button')
 ok(await q('fixture.events.some(x=>x[0]==="task"&&x[1].projectId==="b"&&x[1].chatId==="c2"&&x[1].turnId==="t2")'),'exact active task opens scoped project/chat')
 let image=await w.webContents.capturePage();if(!image.isEmpty())fs.writeFileSync(path.join(home,'cards.png'),image.toPNG())
 await q('fixture.states()');await until('document.querySelector("[data-profile-id=primary]").dataset.status==="approval"&&document.querySelector("[data-profile-id=peer]").dataset.status==="preparing"')
 ok(await q('document.querySelector("[data-profile-id=primary] .ccd-state").textContent.includes("подтверждения")&&document.querySelector("[data-profile-id=peer] .ccd-state").textContent.includes("Подготовка")&&getComputedStyle(document.querySelector("[data-profile-id=primary]")).getPropertyValue("--ccd-indicator")!==getComputedStyle(document.querySelector("[data-profile-id=peer]")).getPropertyValue("--ccd-indicator")&&getComputedStyle(document.querySelector("[data-profile-id=empty]")).getPropertyValue("--ccd-indicator")!==getComputedStyle(document.querySelector("[data-profile-id=other]")).getPropertyValue("--ccd-indicator")'),'actual state labels and distinct color indicators')
 await q('fixture.done()');await until('document.querySelectorAll(".ccd-active-task").length===0');ok(true,'completed/cancelled tasks removed on refresh')
 for(const state of ['queued','waiting-quota','completed','cancelled','error']){await q('fixture.override('+JSON.stringify(state)+')');await until('document.querySelector("[data-profile-id=primary]").dataset.status==='+JSON.stringify(state))}
 ok(true,'authoritative queue, quota, completed, cancelled and error state labels')
 await q('fixture.override(null)')

 await q('window.fixtureAPI.start()')
 const createClick=()=>q('[...document.querySelectorAll(".ccd button")].find(x=>x.textContent.includes("Создать профиль")).click()')
 await createClick();await until('document.querySelector(".pro-welcome")?.open');ok(profiles().length===1,'same wizard opens from command center without creating')
 await click('.pw-close');await until('!document.querySelector(".pro-welcome")');ok(profiles().length===1,'cancel no registry change')
 await createClick();await until('document.querySelector(".pro-welcome")?.open')
 await q('document.querySelector("#pw-name").value="Fixture secondary";document.querySelector("#pw-name").dispatchEvent(new Event("input",{bubbles:true}))')
 await click('.po-provider-choice[data-provider=codex]');await click('.pa-choice[data-kind=mascot][data-value=spark]');await click('.pa-choice[data-kind=theme][data-value=rose]')
 await click('#pw-next');await click('#pw-next');await until('!!document.querySelector("#pw-routes input:checked")&&!document.querySelector("#pw-next").disabled','separate second route');await click('#pw-next');await click('#pw-verify')
 await until('!document.querySelector("#pw-confirm").disabled');ok(profiles().length===1,'connection proof does not create')
 await click('#pw-confirm');await click('#pw-next');await until('!document.querySelector(".pro-welcome")')
 ok(profiles().length===2&&profiles()[1].name==='Fixture secondary'&&profiles()[1].identity.mascot==='spark'&&profiles()[1].identity.theme==='rose'&&profiles()[1].desiredProvider==='codex'&&profiles()[0].name==='Основной','exact one new profile and unchanged primary')
 w.setContentSize(390,844);await wait(200);ok(await q('document.documentElement.scrollWidth<=innerWidth'),'390 px no overflow');image=await w.webContents.capturePage();if(!image.isEmpty())fs.writeFileSync(path.join(home,'narrow.png'),image.toPNG())
 finish(0)
}).catch(e=>finish(1,e))
setTimeout(()=>finish(2,Error('timeout')),40000).unref()
