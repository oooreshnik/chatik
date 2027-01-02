'use strict'
const {app,BrowserWindow,session}=require('electron'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict')
const temp=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'chatik-voice-harness-ui-')),stage=path.resolve(__dirname,'..'),baseline=path.resolve(stage,'../chatik-1.9.3.6')
app.setPath('userData',temp);app.on('window-all-closed',()=>{});app.commandLine.appendSwitch('disable-gpu');app.commandLine.appendSwitch('disable-background-networking')
const source=`
import {mountAssistant} from './renderer/assistant-live.mjs'
import './renderer/assistant-live.css'
import './renderer/orchestrator.css'
let callbacks=[],events=[],ctx={root:'fixture-root',chat:'chat-1'},verified='',liveChat='',grant=false,stream,sourceContext,beeps=0
const emit=e=>callbacks.forEach(f=>f(e))
const state=()=>({enabled:grant,eligible:!!verified&&verified===liveChat,profileId:'primary',chatId:liveChat,remaining:8,expiresAt:Date.now()+120000})
const call=async(op,v={})=>{
 events.push({op,v:op==='assistant:audio'?{}:v})
 if(op==='assistant:audio')return {ok:true,seq:v.seq}
 if(op==='assistant:status')return{configured:true,voice:'Kore',seconds:180,search:false,completion:false,memory:false}
 if(op==='assistant:start'){liveChat=v.chat;setTimeout(()=>{emit({type:'assistant-live',kind:'ready',id:'live-1'});emit({type:'assistant-live',kind:'context',id:'live-1',snapshot:{bound:true,profileId:'primary',chatId:liveChat,status:'editing',pending:1}})},40);return{id:'live-1',seconds:180}}
 if(op==='assistant:scope'){liveChat=v.chat;grant=false;emit({kind:'assistant:auto-confirm',state:state()});return{ok:true}}
 if(op==='assistant:auto-confirm-state')return state()
 if(op==='assistant:auto-confirm-enable'){grant=v.enabled&&verified===liveChat;return state()}
 if(op==='assistant:stop'){grant=false;return{ok:true}}
 return {ok:true}
}
const oldOsc=AudioContext.prototype.createOscillator;AudioContext.prototype.createOscillator=function(){beeps++;return oldOsc.call(this)}
Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:async()=>{sourceContext=new AudioContext();stream=sourceContext.createMediaStreamDestination().stream;return stream}}})
const assistant=mountAssistant({call,api:{event:fn=>callbacks.push(fn)},notify:()=>{},allowed:()=>true,context:()=>ctx,profileId:()=>'primary',prepareScope:async s=>{events.push({op:'prepareScope',v:s});await new Promise(r=>setTimeout(r,20));verified=s.chat;return true}})
assistant.sync()
window.fixture={events,beeps:()=>beeps,switchChat:id=>{ctx={root:'fixture-root',chat:id};assistant.sync()},stale:()=>emit({kind:'assistant:auto-confirm',state:{enabled:true,eligible:true,profileId:'primary',chatId:'chat-1',remaining:8,expiresAt:Date.now()+60000}}),user:text=>emit({type:'assistant-live',kind:'transcript',id:'live-1',role:'user',text,finished:true}),context:()=>emit({type:'assistant-live',kind:'context',id:'live-1',snapshot:{bound:true,profileId:'primary',chatId:liveChat,status:'responding',pending:0}}),stop:()=>assistant.stop()}
`
function bundle(root,name){
 const out=path.join(temp,name);fs.mkdirSync(out)
 if(root===stage)fs.copyFileSync(path.join(root,'renderer/voice31-worklet.js'),path.join(out,'voice31-worklet.js'))
 const result=require('esbuild').buildSync({stdin:{resolveDir:root,contents:source},bundle:true,write:false,outfile:'fixture.js',loader:{'.woff2':'dataurl'}})
 for(const x of result.outputFiles)fs.writeFileSync(path.join(out,path.basename(x.path)),x.contents)
 fs.writeFileSync(path.join(out,'index.html'),'<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="fixture.css"><style>body{margin:0;background:#082733;font:14px system-ui}#code{position:fixed;inset:30px 20px 20px}#inputArea{position:fixed;bottom:15px;left:20%;width:60%;height:70px}#brandVoiceOpen{position:relative;z-index:1}</style><button id="brandVoiceOpen">Brand</button><button id="voiceButton">Voice</button><div id="code"></div><div id="inputArea"></div><aside class="assistant-proposals"></aside><script src="fixture.js"></script>')
 return path.join(out,'index.html')
}
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
let checks=[]
function mark(n){checks.push(n);fs.writeFileSync(path.join(temp,'checks.json'),JSON.stringify({passed:false,checks,home:temp},null,2));console.log('PASS '+n)}
app.whenReady().then(async()=>{
 session.defaultSession.setPermissionRequestHandler((_w,_p,cb)=>cb(false));session.defaultSession.webRequest.onBeforeRequest((d,cb)=>cb({cancel:!d.url.startsWith('file:')&&!d.url.startsWith('data:')}))
 async function open(root,name){
  const w=new BrowserWindow({width:1020,height:640,useContentSize:true,show:false,webPreferences:{backgroundThrottling:false,contextIsolation:true,nodeIntegration:false,offscreen:true}})
  let errors=[];w.webContents.on('console-message',(_e,level,msg)=>{if(level>=2)errors.push(msg)});w.webContents.on('paint',()=>{});await w.loadFile(bundle(root,name));const q=s=>w.webContents.executeJavaScript(s,true)
  const wait=async s=>{for(let i=0;i<100;i++){if(await q(s))return;await sleep(30)}throw Error('fixture wait timeout '+s)}
  const point=async selector=>q("(()=>{const n=document.querySelector("+JSON.stringify(selector)+");if(!n||n.disabled)return null;const r=n.getBoundingClientRect(),x=Math.round(r.x+r.width/2),y=Math.round(r.y+r.height/2);return n.contains(document.elementFromPoint(x,y))?{x,y}:null})()")
  const click=async selector=>{let p=await point(selector);for(let i=0;i<30&&!p;i++){await sleep(50);p=await point(selector)}if(!p){const diagnostic=await q("(()=>{const n=document.querySelector("+JSON.stringify(selector)+"),r=n?.getBoundingClientRect();return {disabled:n?.disabled,hidden:n?.hidden,rect:r&&{x:r.x,y:r.y,w:r.width,h:r.height},hit:r&&document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.outerHTML?.slice(0,200),phase:document.querySelector('#assistantLiveDialog')?.dataset.phase,status:document.querySelector('.assistant-live-state')?.textContent,detail:document.querySelector('.al-detail')?.textContent,setup:document.querySelector('.al-setup')?.textContent,events:fixture.events.map(e=>e.op)}})()");fs.writeFileSync(path.join(temp,'diagnostic.json'),JSON.stringify({diagnostic,errors},null,2));throw Error('visible '+selector+' '+JSON.stringify(diagnostic)+' '+errors.join(';'))}for(const type of ['mouseMove','mouseDown','mouseUp'])w.webContents.sendInputEvent({type,...p,button:'left',clickCount:1});await sleep(60)}
  await wait('!!window.fixture');await click('#brandVoiceOpen');await wait("document.querySelector('#assistantLiveDialog').open");assert.equal(await q("fixture.events.filter(e=>['assistant:arm','assistant:start'].includes(e.op)).length"),0)
  await click('.al-start');await wait("document.querySelector('#assistantLiveDialog').dataset.phase==='ready'");return{w,q,wait,point,click}
 }
 if(!process.argv.includes('--stage-only')){let old=await open(baseline,'baseline')
 assert.equal(await old.q("document.querySelector('.al-auto-toggle').disabled"),true);assert.equal(await old.q("fixture.events.filter(e=>e.op==='prepareScope').length"),0);mark('actual baseline reproduces disabled selected-chat toggle without fresh binding')
 await old.q('fixture.stop()')}
 let {w,q,wait,point,click}=await open(stage,'stage')
 await wait("!document.querySelector('.al-auto-toggle').disabled");assert.equal(await q("document.querySelector('.al-auto-toggle').getAttribute('aria-checked')"),'false')
 assert.equal(await q("fixture.events.filter(e=>e.op==='prepareScope').length"),1);assert.equal(await q("fixture.beeps()"),1)
 await click('.al-auto-toggle');await wait("document.querySelector('.al-auto-toggle').getAttribute('aria-checked')==='true'");assert.equal(await q("fixture.events.filter(e=>e.op==='assistant:auto-confirm-enable').length"),1);mark('new authoritative binding enables switch, native-route opt-in only, one connection beep')
 await q("fixture.switchChat('chat-2')");await wait("fixture.events.some(e=>e.op==='assistant:scope'&&e.v.chat==='chat-2')");await wait("document.querySelector('.al-auto-toggle').getAttribute('aria-checked')==='false'&&!document.querySelector('.al-auto-toggle').disabled")
 await q('fixture.stale();fixture.context()');assert.equal(await q("document.querySelector('.al-auto-toggle').getAttribute('aria-checked')"),'false');await wait("document.querySelector('.al-task-context').textContent.includes('отвечает')");mark('scope change revokes grant, stale event ignored, current task status updated')
 await click('.al-mini');await wait("document.querySelector('#assistantLiveDialog').hasAttribute('data-mini')")
 const before=await q("(()=>{const n=document.querySelector('#assistantLiveDialog'),r=n.getBoundingClientRect(),h=n.querySelector('.al-hero').getBoundingClientRect();return{x:r.x,y:r.y,w:r.width,h:r.height,mascot:h.width}})()")
 assert(before.mascot>=110);assert.deepEqual(await q("Array.from(document.querySelectorAll('#assistantLiveDialog .al-scene .assistant-live-controls button:not([hidden])'),b=>b.classList[0])"),['al-mute','al-interrupt','al-stop'])
 const p=await point('.al-hero');assert(p)
 w.webContents.sendInputEvent({type:'mouseMove',...p});w.webContents.sendInputEvent({type:'mouseDown',...p,button:'left',clickCount:1});w.webContents.sendInputEvent({type:'mouseMove',x:p.x-100,y:p.y-20,button:'left',buttons:['left']});await sleep(120)
 await wait("document.querySelector('#assistantLiveDialog').hasAttribute('data-dragging')")
 const during=await q("document.querySelector('#assistantLiveDialog').getBoundingClientRect().x");assert(during<before.x-10)
 w.webContents.sendInputEvent({type:'mouseUp',x:p.x-100,y:p.y-20,button:'left',clickCount:1});await wait("!document.querySelector('#assistantLiveDialog').hasAttribute('data-dragging')")
 mark('mascot pointer drag moves actual mini window with enlarged mascot and three controls')
 await click('.al-stop');await wait("document.querySelector('#assistantLiveDialog').dataset.phase==='idle'");assert.equal(await q("document.querySelector('.al-auto-approval').hidden"),true);assert.equal(await q("document.querySelector('.assistant-proposals').querySelector('.al-auto-approval')"),null);mark('ended voice removes floating auto control')
 await click('.al-mini');await click('.al-start');await wait("document.querySelector('#assistantLiveDialog').dataset.phase==='ready'")
 await q("fixture.user('Я предпочитаю короткие ответы.');fixture.user('Запомни пароль: fixture-secret')");await click('.al-stop');await wait("!document.querySelector('.al-memory-review').hidden")
 assert.equal(await q("fixture.events.filter(e=>e.op==='memory:add').length"),0)
 await click('.al-memory-review-open');assert.equal(await q("document.querySelector('.al-memory-text').value"),'Я предпочитаю короткие ответы.')
 await q("document.querySelector('.al-memory-text').value='Короткие ответы, по делу.'");await click('.al-memory-review-save')
 await wait("fixture.events.some(e=>e.op==='memory:add'&&e.v.text==='Короткие ответы, по делу.')");assert.equal(await q("fixture.events.filter(e=>e.op==='memory:add').length"),1);mark('post-session explicit editable preference saves locally only after click; secret candidate ignored')

 fs.writeFileSync(path.join(temp,'checks.json'),JSON.stringify({passed:true,checks,home:temp},null,2));console.log(JSON.stringify({passed:true,checks,home:temp}));w.destroy();app.exit(0)
}).catch(e=>{fs.writeFileSync(path.join(temp,'checks.json'),JSON.stringify({passed:false,checks,error:e.stack,home:temp},null,2));console.error(e.stack);app.exit(1)})
setTimeout(()=>app.exit(2),50000).unref()
