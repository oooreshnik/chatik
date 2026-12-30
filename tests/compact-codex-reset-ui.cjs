'use strict'
// Actual compact badge renderer mounted to the production rail control markup.
// Synthetic authoritative tracker/time only; no provider, account or network.
const {app,BrowserWindow}=require('electron'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const home=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'chatik-compact-badge-fixture-')),root=path.resolve(__dirname,'..'),sessionDir=path.join(home,'session')
fs.mkdirSync(sessionDir);app.setPath('userData',home);app.setPath('sessionData',sessionDir);app.commandLine.appendSwitch('disable-gpu');app.commandLine.appendSwitch('disable-background-networking')
let w,done=false,stage='startup'
function finish(error){if(done)return;done=true;console.log(JSON.stringify({passed:!error,stage,error:error?String(error.stack||error).slice(0,2000):null,home}));try{w?.destroy()}catch{}app.exit(error?1:0);setTimeout(()=>process.exit(error?1:0),1000).unref()}
setTimeout(()=>finish(Error('fixture timeout')),35000).unref()
app.whenReady().then(async()=>{
 const markup=fs.readFileSync(path.join(root,'renderer','index.html'),'utf8').match(/<button\b[^>]*\bid="meters"[^>]*>[\s\S]*?<\/button>/)
 assert(markup,'exact production meter markup missing')
 const script="import '../renderer/compact-codex-reset.css'; import {mountCompactCodexReset} from '../renderer/compact-codex-reset.mjs'; import {createLimitTracker} from '../renderer/codex-limits.mjs';\n"+[
  "const T=Date.UTC(2026,1,1,12),M=60000;let now=T,tickFn=null;window.clicks=0;",
  "const button=document.querySelector('#meters'),host=document.querySelector('#meterShort');button.addEventListener('click',()=>window.clicks++);window.original={title:button.title,aria:button.getAttribute('aria-label')};",
  "const tracker=createLimitTracker();tracker.accept([{windowMins:300,percent:52,until:T+2*M},{windowMins:10080,percent:100,until:T+100*M}],T,tracker.token());",
  "const controller=mountCompactCodexReset({host,button,now:()=>now,setTimer:fn=>(tickFn=fn,1),clearTimer:()=>{tickFn=null}});",
  "window.update=()=>controller.update({signed:true,view:tracker.view(T)});window.advance=v=>{now=T+v;tickFn?.()};window.clear=()=>controller.clear();window.signedOff=()=>controller.update({signed:false,view:tracker.view(now)});",
  "window.state=()=>({text:host.textContent,percent:host.querySelector('.codex-compact-percent')?.textContent,reset:host.querySelector('.codex-reset-time')?.textContent,period:host.dataset.codexWindow,critical:host.dataset.codexCritical,title:button.title,aria:button.getAttribute('aria-label'),display:getComputedStyle(host).display,timer:!!tickFn,clicks:window.clicks});window.update();window.ready=true;"
 ].join('\n')
 const bundle=require('esbuild').buildSync({stdin:{resolveDir:__dirname,contents:script},write:false,bundle:true,outfile:'view.js'})
 for(const x of bundle.outputFiles)fs.writeFileSync(path.join(home,path.basename(x.path)),x.contents)
 fs.writeFileSync(path.join(home,'badge.html'),'<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="view.css"><style>#rail{width:230px;color:white;background:#202020;padding:12px}#meters{display:flex;align-items:center;width:100%;gap:8px;min-height:44px}#meterShort{margin-left:auto}</style><div id="rail">'+markup[0]+'</div><script src="view.js"></script>')
 w=new BrowserWindow({show:false,width:360,height:200,useContentSize:true,webPreferences:{contextIsolation:true,nodeIntegration:false,offscreen:true,backgroundThrottling:false}})
 await w.loadFile(path.join(home,'badge.html'));const js=s=>w.webContents.executeJavaScript(s,true),wait=ms=>new Promise(r=>setTimeout(r,ms))
 for(let i=0;i<60&&!await js('window.ready===true');i++)await wait(30);assert(await js('window.ready===true'))
 stage='five-week-zero';let s=await js('state()');assert.equal(s.percent,'48%');assert.equal(s.period,'five');assert.equal(s.critical,'true');assert(s.reset.includes('2'));assert(['flex','inline-flex'].includes(s.display));assert.equal(s.timer,true);assert(s.aria.includes('48%'))
 stage='button';const hit=await js("(()=>{const n=document.querySelector('#meterShort'),r=n.getBoundingClientRect(),x=Math.round(r.x+r.width/2),y=Math.round(r.y+r.height/2);return n.contains(document.elementFromPoint(x,y))?{x,y}:null})()");assert(hit)
 for(const type of ['mouseMove','mouseDown','mouseUp'])w.webContents.sendInputEvent({type,...hit,button:'left',clickCount:1});await wait(60)
 assert.equal((await js('state()')).clicks,1)
 stage='expiry';await js('advance(120000)');s=await js('state()');assert.equal(s.period,'week');assert.equal(s.percent,'0%');assert.equal(s.reset,undefined);assert.equal(s.critical,'true')
 stage='stale';await js('advance(610000)');s=await js('state()');assert.equal(s.period,'unknown');assert(['-',String.fromCharCode(8212)].includes(s.percent));assert.equal(s.reset,undefined);assert.equal(s.timer,false)
 await js('clear()');s=await js('state()');const original=await js('original');assert.equal(s.title,original.title);assert.equal(s.aria,original.aria);assert.equal(s.text,'')
 stage='signed-off';await js('signedOff()');s=await js('state()');assert(['-',String.fromCharCode(8212)].includes(s.percent));assert.equal(s.timer,false);stage='complete';finish()
}).catch(finish)
