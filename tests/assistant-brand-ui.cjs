'use strict'
// Actual renderer mount + exact production brand control markup, genuine Electron
// pointer hit-testing, mocked request boundary. No mic permission or provider.
const {app,BrowserWindow}=require('electron'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const home=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'chatik-brand-voice-fixture-')),root=path.resolve(__dirname,'..'),sessionDir=path.join(home,'session')
fs.mkdirSync(sessionDir);app.setPath('userData',home);app.setPath('sessionData',sessionDir);app.commandLine.appendSwitch('disable-gpu');app.commandLine.appendSwitch('disable-background-networking')
let w,done=false,stage='startup'
function finish(error){if(done)return;done=true;console.log(JSON.stringify({passed:!error,stage,error:error?String(error.stack||error).slice(0,2000):null,home}));try{w?.destroy()}catch{}app.exit(error?1:0);setTimeout(()=>process.exit(error?1:0),1000).unref()}
setTimeout(()=>finish(Error('fixture timeout')),40000).unref()
app.whenReady().then(async()=>{
 const markup=fs.readFileSync(path.join(root,'renderer','index.html'),'utf8').match(/<button\b[^>]*\bid="brandVoiceOpen"[^>]*>[\s\S]*?<\/button>/)
 assert(markup,'exact production brand control missing')
 const script="import '../renderer/assistant-live.css'; import {mountAssistant} from '../renderer/assistant-live.mjs';\n"+[
  "window.calls=[];window.micRequests=0;let permit=false;let listeners=[];",
  "Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:async()=>{window.micRequests++;throw Error('Real microphone forbidden')}}});",
  "const call=async(op,args)=>{window.calls.push(op);if(op==='assistant:status')return {configured:true,voice:'Kore',seconds:180,completion:false,memory:false,search:false};return {ok:true}};",
  "window.assistant=mountAssistant({call,api:{event:fn=>listeners.push(fn)},notify:()=>{},allowed:()=>permit,context:()=>({root:'fixture-root',chat:'fixture-chat'})});",
  "window.setAllowed=v=>{permit=v;assistant.sync()};window.ready=true;"
 ].join('\n')
 const bundle=require('esbuild').buildSync({stdin:{resolveDir:__dirname,contents:script},write:false,bundle:true,loader:{'.woff2':'dataurl'},outfile:'view.js'})
 for(const x of bundle.outputFiles)fs.writeFileSync(path.join(home,path.basename(x.path)),x.contents)
 fs.writeFileSync(path.join(home,'voice.html'),'<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'self\';style-src \'self\' \'unsafe-inline\';font-src data: \'self\'"><link rel="stylesheet" href="view.css"><style>body{background:#082733}.brand{display:flex;align-items:center;gap:12px}.mark{width:44px;height:44px;display:inline-flex}</style><body data-theme="dark"><div class="brand">'+markup[0]+'<span>Chatik</span></div><button id="voiceButton">Dictation</button><script src="view.js"></script>')
 w=new BrowserWindow({show:false,width:1000,height:720,useContentSize:true,webPreferences:{contextIsolation:true,nodeIntegration:false,offscreen:true,backgroundThrottling:false}})
 await w.loadFile(path.join(home,'voice.html'))
 const js=s=>w.webContents.executeJavaScript(s,true),wait=ms=>new Promise(r=>setTimeout(r,ms))
 for(let i=0;i<60&&!await js('window.ready===true');i++)await wait(50);assert(await js('window.ready===true'))
 stage='disabled';assert.equal(await js("document.querySelector('#brandVoiceOpen').disabled"),true)
 await js("document.querySelector('#brandVoiceOpen').click()");assert.equal(await js("document.querySelector('#assistantLiveDialog').open"),false)
 await js('setAllowed(true)');assert.equal(await js("document.querySelector('#brandVoiceOpen').disabled"),false)
 stage='pointer';const hit=await js("(()=>{const n=document.querySelector('#brandVoiceOpen'),r=n.getBoundingClientRect(),x=Math.round(r.x+r.width/2),y=Math.round(r.y+r.height/2);return n.contains(document.elementFromPoint(x,y))?{x,y}:null})()");assert(hit)
 for(const type of ['mouseMove','mouseDown','mouseUp'])w.webContents.sendInputEvent({type,...hit,button:'left',clickCount:1})
 for(let i=0;i<60&&!await js("document.querySelector('#assistantLiveDialog').open&&calls.includes('assistant:status')");i++)await wait(50)
 stage='open-no-mic';assert.equal(await js("document.querySelector('#assistantLiveDialog').open"),true)
 const result=await js("({calls:[...calls],micRequests,active:assistant.active()})");assert(result.calls.includes('assistant:status'));assert(!result.calls.some(x=>['assistant:arm','assistant:start','assistant:audio','assistant:fallback:begin','assistant:auto-confirm-enable'].includes(x)));assert.equal(result.micRequests,0);assert.equal(result.active,false)
 stage='complete';finish()
}).catch(finish)
