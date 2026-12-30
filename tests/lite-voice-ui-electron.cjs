'use strict'
const {app,BrowserWindow,session}=require('electron'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict')
const temp=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'chatik-lite-voice-ui-')),stage=path.resolve(__dirname,'..'),baseline=path.resolve(stage,'../chatik-1.9.3.6')
app.setPath('userData',temp);app.on('window-all-closed',()=>{});app.commandLine.appendSwitch('disable-gpu');app.commandLine.appendSwitch('disable-background-networking')
const source=`
import {mountAssistant} from './renderer/assistant-live.mjs'
import './renderer/assistant-live.css'
import './renderer/orchestrator.css'
let callbacks=[],events=[],ctx={root:'fixture-root',chat:'chat-1'},verified='',liveChat='',grant=false,stream,sourceContext,beeps=0
const emit=e=>callbacks.forEach(f=>f(e))
const state=()=>({enabled:false,eligible:false,profileId:'primary',chatId:liveChat})
const call=async(op,v={})=>{
 events.push({op,v:op==='assistant:audio'?{}:v})
 if(op==='assistant:status')return{configured:true,lite:true,voice:'Kore',seconds:180,search:false,completion:false,memory:false}
 if(op==='assistant:start'){liveChat=v.chat;setTimeout(()=>{emit({type:'assistant-live',kind:'ready',id:'live-1'});emit({type:'assistant-live',kind:'context',id:'live-1',snapshot:{bound:true,profileId:'primary',chatId:liveChat,status:'editing',pending:1}})},40);return{id:'live-1',seconds:180}}
 if(op==='assistant:scope'){liveChat=v.chat;grant=false;emit({kind:'assistant:auto-confirm',state:state()});return{ok:true}}
 if(op==='assistant:auto-confirm-state')return state()
 if(op==='assistant:auto-confirm-enable'){grant=v.enabled&&verified===liveChat;return state()}
 if(op==='assistant:stop'){grant=false;return{ok:true}}
 return {ok:true}
}
const oldOsc=AudioContext.prototype.createOscillator;AudioContext.prototype.createOscillator=function(){beeps++;return oldOsc.call(this)}
Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:async()=>{sourceContext=new AudioContext();stream=sourceContext.createMediaStreamDestination().stream;return stream}}})
const assistant=mountAssistant({call,api:{event:fn=>callbacks.push(fn)},notify:()=>{},allowed:()=>true,lite:()=>true,context:()=>ctx,profileId:()=>'primary',prepareScope:async s=>{events.push({op:'prepareScope',v:s});await new Promise(r=>setTimeout(r,20));verified=s.chat;return true}})
assistant.sync()
window.fixture={events,beeps:()=>beeps,switchChat:id=>{ctx={root:'fixture-root',chat:id};assistant.sync()},stale:()=>emit({kind:'assistant:auto-confirm',state:{enabled:true,eligible:true,profileId:'primary',chatId:'chat-1',remaining:8,expiresAt:Date.now()+60000}}),user:text=>emit({type:'assistant-live',kind:'transcript',id:'live-1',role:'user',text,finished:true}),context:()=>emit({type:'assistant-live',kind:'context',id:'live-1',snapshot:{bound:true,profileId:'primary',chatId:liveChat,status:'responding',pending:0}}),stop:()=>assistant.stop()}
`
function bundle(root,name){
 const out=path.join(temp,name);fs.mkdirSync(out)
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
 let {w,q,wait,point,click}=await open(stage,'stage')
 assert.equal(await q("document.querySelector('#assistantLiveDialog').hasAttribute('data-lite')"),true)
 assert.equal(await q("fixture.events.filter(e=>e.op==='prepareScope').length"),1)
 assert.equal(await q("fixture.events.filter(e=>e.op.startsWith('assistant:auto-confirm')).length"),0)
 assert.equal(await q("fixture.beeps()"),1)
 await wait("!document.querySelector('.al-task-context').hidden")
 assert.equal(await q("document.querySelector('.al-auto-approval').hidden"),true)
 await click('.al-mini');await wait("document.querySelector('#assistantLiveDialog').hasAttribute('data-mini')")
 assert(await point('.al-mute'));assert(await point('.al-stop'));await click('.al-mute')
 await wait("fixture.events.some(e=>e.op==='assistant:mute'&&e.v.muted===true)")
 await click('.al-stop');await wait("document.querySelector('#assistantLiveDialog').dataset.phase==='idle'")
 mark('Lite real voice UI brand/open/start; scoped status; connection beep; compact mute and stop; no Pro auto authority')
 await click('.al-mini');await click('.al-start');await wait("document.querySelector('#assistantLiveDialog').dataset.phase==='ready'")
 await q("fixture.user('Я предпочитаю короткие ответы.')");await click('.al-stop');await wait("!document.querySelector('.al-memory-review').hidden")
 await click('.al-memory-review-open');assert.equal(await q("document.querySelector('.al-memory-text').value"),'Я предпочитаю короткие ответы.')
 await click('.al-memory-review-save');await wait("fixture.events.some(e=>e.op==='memory:add')")
 mark('Lite post-session memory editable and saved only by explicit click')
 fs.writeFileSync(path.join(temp,'checks.json'),JSON.stringify({passed:true,checks,home:temp},null,2));console.log(JSON.stringify({passed:true,checks,home:temp}));w.destroy();app.exit(0)
}).catch(e=>{fs.writeFileSync(path.join(temp,'checks.json'),JSON.stringify({passed:false,checks,error:e.stack,home:temp},null,2));console.error(e.stack);app.exit(1)})
setTimeout(()=>app.exit(2),50000).unref()
