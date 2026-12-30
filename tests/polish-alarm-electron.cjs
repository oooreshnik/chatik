'use strict'
const {app,BrowserWindow}=require('electron'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const home=fs.mkdtempSync(path.join(fs.realpathSync.native(app.getPath('temp')),'chatik-polish-qa-'))
app.setPath('userData',home)
app.commandLine.appendSwitch('disable-background-networking')
const renderer=path.resolve(__dirname,'../renderer')
const read=name=>fs.readFileSync(path.join(renderer,name),'utf8')
const source=read('alarm-tone.mjs').replaceAll('export ','')+'\n'+read('alarm-view.mjs').replace(/^import [^\n]+\n/,'').replace('export {nextTime}','').replace('export function mountAlarm','function mountAlarm')+'\n'+read('chat-context-menu.mjs').replace('export function','function')
const fixture=path.join(home,'fixture.html')
fs.writeFileSync(fixture,'<meta charset=utf-8><style>body{margin:12px;--base:#171b20;--card:#252a30;--line:#555;--ink:#fff;--muted:#aaa;--accent:#48dec4;background:var(--base);color:var(--ink);font:14px system-ui}*{box-sizing:border-box}[hidden]{display:none!important}.session{width:180px;padding:8px}'+read('chat-context-menu.css')+read('alarm-view.css')+'</style><button id="alarmOpen"><span></span></button><div id="rows"><div class="session"><button id="a">Alpha</button></div><div class="session"><button id="b">Beta</button></div></div><button id="outside">Outside</button>')
const wait=ms=>new Promise(r=>setTimeout(r,ms))
let win
app.whenReady().then(async()=>{
 win=new BrowserWindow({show:false,width:800,height:620,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}})
 // Mute only this synthetic QA window, never user's system or existing app.
 win.webContents.setAudioMuted(true);win.webContents.setBackgroundThrottling(false)
 win.webContents.on('console-message',(_e,...args)=>console.log('RENDERER',...args));await win.loadFile(fixture)
 await win.webContents.executeJavaScript(source+`
 const clicks=[],targetA={id:'a',root:'demo',profileId:'one'},targetB={id:'b',root:'demo',profileId:'one'}
 let allowed=true,scope='one'
 const menu=mountChatContextMenu({onRename:t=>clicks.push(['rename',t]),onDelete:t=>clicks.push(['proposal',t]),canAct:t=>allowed&&t.profileId===scope})
 for(const t of [targetA,targetB]){const n=document.getElementById(t.id);menu.bind(n.parentElement,n,t)}
 let clock=Date.now(),state={status:'idle',dueAt:null},notices=[],analyser=null,ctx=null,starts=0
 const audio=createAlarmTone({now:()=>clock,onSignal:e=>{starts++;ctx=e.ctx;analyser=ctx.createAnalyser();analyser.fftSize=2048;e.output.connect(analyser)}})
 const alarm=mountAlarm({button:document.getElementById('alarmOpen'),call:async(op)=>{if(op==='alarm:dismiss')state={...state,status:'dismissed'};return state},audio,now:()=>clock,notify:n=>notices.push(n)})
 window.fixture={clicks,menu,alarm,audio,notices,scope:x=>scope=x,allow:x=>allowed=x,fire:()=>{state={status:'ringing',dueAt:clock,firedAt:clock}},duplicate:()=>alarm.event(state),stale:()=>{state={status:'ringing',dueAt:clock-180000,firedAt:clock-180000};alarm.event(state)},stats:()=>{const buf=new Float32Array(2048);analyser?.getFloatTimeDomainData(buf);return{peak:Math.max(...Array.from(buf,Math.abs)),state:ctx?.state,starts}},right:(id)=>document.getElementById(id).dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:innerWidth-1,clientY:innerHeight-1})),key:(id,key,shiftKey=false)=>document.getElementById(id).dispatchEvent(new KeyboardEvent('keydown',{key,shiftKey,bubbles:true,cancelable:true}))};void 0
 `)
 const q=(s,gesture=false)=>win.webContents.executeJavaScript(s,gesture)
 const check=(v,label)=>{assert(v,label);console.log('PASS '+label)}
 await q('fixture.right("b")')
 check(await q('document.querySelector(".chat-context-menu")?.getAttribute("role")==="menu"&&document.activeElement?.textContent==="Переименовать"'),'right click menu and focus')
 check(await q('(()=>{const r=document.querySelector(".chat-context-menu").getBoundingClientRect();return r.right<=innerWidth&&r.bottom<=innerHeight})()'),'viewport clamped')
 await q('document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowDown",bubbles:true}));document.activeElement.click()')
 check(await q('fixture.clicks[0][0]==="proposal"&&fixture.clicks[0][1].id==="b"&&!document.querySelector(".chat-context-menu")'),'correct nonactive delete proposal, no automatic deletion')
 await q('fixture.key("a","F10",true)')
 check(await q('document.querySelector(".chat-context-menu")!==null'),'keyboard opens')
 await q('document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}));')
 check(await q('!document.querySelector(".chat-context-menu")&&document.activeElement.id==="a"'),'Escape returns focus')
 await q('fixture.right("a");document.querySelector("#outside").dispatchEvent(new PointerEvent("pointerdown",{bubbles:true}))')
 check(await q('!document.querySelector(".chat-context-menu")'),'outside click closes')
 await q('fixture.right("b");fixture.scope("other");document.activeElement.click()')
 check(await q('fixture.clicks.length===1'),'changed profile blocks action')
 await q('fixture.scope("one");fixture.right("a");document.activeElement.click()')
 check(await q('fixture.clicks[1][0]==="rename"&&fixture.clicks[1][1].id==="a"'),'correct rename target')
 win.setContentSize(320,480);await q('fixture.right("a")')
 check(await q('document.querySelector(".chat-context-menu").getBoundingClientRect().right<=innerWidth'),'narrow layout')
 await q('fixture.menu.close();fixture.audio.prime()',true)
 await q('fixture.fire();fixture.alarm.sync()')
 let first=0,second=0,actualState
 const start=Date.now()
 while(Date.now()-start<2250){const v=await q('fixture.stats()');actualState=v.state;if(Date.now()-start<800)first=Math.max(first,v.peak);if(Date.now()-start>1450)second=Math.max(second,v.peak);await wait(30)}
 check(actualState==='running'&&first>.03&&second>.03,'real WebAudio output signal repeats (muted QA window)')
 await q('fixture.duplicate();fixture.duplicate()')
 check(await q('fixture.stats().starts===1&&fixture.notices.length===1'),'deduplicated sync and live events')
 await q('document.querySelector("#alarmOpen").click();Array.from(fixture.alarm.dialog.querySelectorAll("button")).find(x=>x.textContent==="Выключить сигнал").click()')
 await wait(180)
 check(await q('fixture.stats().peak<.0001&&document.querySelector("#alarmOpen").dataset.alarmState==="dismissed"'),'dismiss stops physical graph')
 await q('fixture.stale()')
 check(await q('fixture.stats().starts===1&&document.querySelector("#alarmOpen").dataset.alarmState==="ringing"'),'stale ringing visible but no replay')
 await q('fixture.alarm.clear()')
 console.log('ALL POLISH UI CHECKS PASSED',home);process.exit(0)
}).catch(err=>{console.error(err.stack||err);process.exit(1)})
setTimeout(()=>{console.error('timeout');process.exit(2)},22000).unref()
