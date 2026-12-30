'use strict'
const {app,BrowserWindow}=require('electron'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const root=fs.mkdtempSync(path.join(os.tmpdir(),'chatik-voice-approval-visual-'))
app.setPath('userData',root);app.commandLine.appendSwitch('disable-gpu')
const delay=ms=>new Promise(r=>setTimeout(r,ms))
app.whenReady().then(async()=>{
 const w=new BrowserWindow({show:false,width:1280,height:800,useContentSize:true,webPreferences:{contextIsolation:true,nodeIntegration:false,offscreen:true,backgroundThrottling:false}})
 w.webContents.on('paint',()=>{})
 const source=`import '../renderer/assistant-live.css'; import '../renderer/orchestrator.css'; import {assistantView} from '../renderer/assistant-view.mjs';window.view=assistantView(document.querySelector('#launch'));view.open();view.collapse(true);window.addProposal=()=>{const p=document.createElement('section');p.className='assistant-proposal';p.innerHTML='<strong>Send task to agent</strong><p>Project: Synthetic\\nChat: Test chat\\nPrompt: Write a short summary.</p><footer><button>Reject</button><button class="primary">Confirm</button></footer>';document.querySelector('.assistant-proposals').append(p);p.querySelector('.primary').onclick=()=>{window.accepted=true;p.remove()};};window.ready=true;`
 const out=require('esbuild').buildSync({stdin:{resolveDir:__dirname,contents:source},write:false,bundle:true,outfile:'view.js'})
 for(const x of out.outputFiles)fs.writeFileSync(path.join(root,path.basename(x.path)),x.contents)
 fs.writeFileSync(path.join(root,'view.html'),`<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="view.css"><body data-theme="dark" style="background:#082733;margin:0"><button id="launch">Voice</button><div id="workbench" style="position:fixed;inset:30px 0 0"></div><aside class="assistant-proposals"></aside><script src="view.js"></script>`)
 const js=s=>w.webContents.executeJavaScript(s,true),check=(v,m)=>assert.ok(v,m)
 await w.loadFile(path.join(root,'view.html'));for(let i=0;i<30&&!await js('window.ready===true');i++)await delay(60)
 check(await js('window.ready===true'),'ready')
 const geo=()=>js(`(()=>{const a=document.querySelector('.assistant-proposals'),d=document.querySelector('#assistantLiveDialog'),p=a.querySelector('.assistant-proposal');const r=n=>{const x=n.getBoundingClientRect();return {left:x.left,top:x.top,right:x.right,bottom:x.bottom,width:x.width,height:x.height}};return {a:r(a),d:r(d),p:p?r(p):null,anchored:a.hasAttribute('data-al-mini'),w:innerWidth,h:innerHeight}})()`)
 const verify=async label=>{await delay(220);let g=await geo();check(g.anchored,label+' stack anchored');check(g.a.left>=-1&&g.a.right<=g.w+1&&g.a.top>=-1&&g.a.bottom<=g.h+1,label+' viewport clamp '+JSON.stringify(g));check(g.a.bottom<=g.d.top+2,label+' stack above widget '+JSON.stringify(g));check(g.a.width>180,label+' useful card width');await w.webContents.capturePage();await delay(100);fs.writeFileSync(path.join(root,label+'.png'),(await w.webContents.capturePage()).toPNG());return g}
 await js('addProposal()');const wide=await verify('wide')
 await js(`document.querySelector('.al-drag').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true}));true`);const moved=await verify('moved');check(moved.d.left<wide.d.left,'keyboard moved mini')
 w.setContentSize(390,640);const narrow=await verify('narrow');check(narrow.a.right<=390.5,'narrow viewport')
 check(await js(`(()=>{const n=document.querySelector('.assistant-proposal .primary');const r=n.getBoundingClientRect();return n.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))})()`),'confirm actual hit')
 await js(`document.querySelector('.assistant-proposal .primary').click();true`);check(await js('window.accepted===true'),'confirm test callback')
 console.log(JSON.stringify({pass:true,wide,moved,narrow,screenshots:root},null,2));w.destroy();app.exit(0)
}).catch(e=>{console.error(e);app.exit(1)})
