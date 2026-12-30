'use strict'
const {app,BrowserWindow,nativeImage}=require('electron'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto')
const home=fs.mkdtempSync(path.join(os.tmpdir(),'chatik-visual-feedback-20-')),root=fs.realpathSync.native(home)
app.setPath('userData',path.join(home,'electron'));app.commandLine.appendSwitch('disable-gpu');app.commandLine.appendSwitch('disable-background-networking')
const delay=ms=>new Promise(r=>setTimeout(r,ms))
app.whenReady().then(async()=>{
 const w=new BrowserWindow({show:false,width:1050,height:760,useContentSize:true,webPreferences:{contextIsolation:true,nodeIntegration:false,offscreen:true,backgroundThrottling:false}});w.webContents.on('paint',()=>{})
 const source=`import '../renderer/visual-feedback.css';import {mountVisualFeedback} from '../renderer/visual-feedback.mjs';
 const cvs=document.createElement('canvas');cvs.width=640;cvs.height=400;const c=cvs.getContext('2d');c.fillStyle='#17535e';c.fillRect(0,0,640,400);c.fillStyle='#fff';c.fillRect(80,40,450,50);c.fillStyle='#ffae52';c.fillRect(120,150,260,150);window.raster=cvs.toDataURL();window.fresh=raster;c.fillStyle='#ff0000';c.fillRect(0,0,10,10);window.changedRaster=cvs.toDataURL();window.scope={profileId:'a',projectId:'p',chatId:'c',epoch:'e',root:'R'};window.calls=0;
 window.ui=mountVisualFeedback({port:document.querySelector('#previewStage'),toolbar:document.querySelector('#previewMeta'),scope:()=>scope,canDraft:()=>true,readRaster:async()=>fresh,commit:async a=>{calls++;window.result={...a,bytes:Array.from(new Uint8Array(a.bytes))};return true}});window.ready=ui.setSource({rel:'test.png',data:raster}).then(()=>true);`
 const bundle=require('esbuild').buildSync({stdin:{resolveDir:__dirname,contents:source},write:false,bundle:true,outfile:'view.js'})
 for(const x of bundle.outputFiles)fs.writeFileSync(path.join(home,path.basename(x.path)),x.contents)
 fs.writeFileSync(path.join(home,'fixture.html'),`<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="view.css"><style>body{background:#15202a;color:#fff;margin:0}#previewBox{position:fixed;inset:10px;display:flex;flex-direction:column}#previewStage{position:relative;flex:1;min-height:0}#previewMeta{height:42px;display:flex;align-items:center}</style><section id="previewBox"><div id="previewStage"></div><div id="previewMeta"></div></section><script src="view.js"></script>`)
 await w.loadFile(path.join(home,'fixture.html'));const js=s=>w.webContents.executeJavaScript(s,true);for(let i=0;i<30&&!await js('window.ready?ready:false');i++)await delay(60)
 const click=async selector=>{const hit=await js(`(()=>{const n=document.querySelector(${JSON.stringify(selector)});if(!n||n.disabled)return null;n.scrollIntoView({block:'nearest'});const r=n.getBoundingClientRect(),x=Math.round(r.x+r.width/2),y=Math.round(r.y+r.height/2);return n.contains(document.elementFromPoint(x,y))?{x,y}:null})()`);assert(hit,'hit '+selector);for(const type of ['mouseMove','mouseDown','mouseUp'])w.webContents.sendInputEvent({type,...hit,button:'left',clickCount:1});await delay(45)}
 const surface=()=>js(`(()=>{const r=document.querySelector('.vf-surface').getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})()`)
 await click('.vf-launch');await delay(120)
 let r=await surface();assert(r.w>100&&r.h>70)
 const pos=(x,y)=>({x:Math.round(r.x+x*r.w),y:Math.round(r.y+y*r.h)})
 for(const [type,p] of [['mouseMove',pos(.2,.25)],['mouseDown',pos(.2,.25)],['mouseMove',pos(.62,.65)],['mouseUp',pos(.62,.65)]])w.webContents.sendInputEvent({type,...p,button:'left',clickCount:1})
 await delay(80);assert.equal(await js("document.querySelectorAll('.vf-mark-list button').length"),1)
 await js("document.querySelector('.vf-note').value='Move this panel';document.querySelector('.vf-note').dispatchEvent(new Event('input',{bubbles:true}))")
 await click('.vf-tools button:nth-child(2)');await js(`for(const key of ['Enter','ArrowRight','ArrowRight','ArrowDown','Enter'])document.querySelector('.vf-surface').dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true}));true`);assert.equal(await js("document.querySelectorAll('.vf-mark-list button').length"),2)
 assert.equal(await js('calls'),0,'no attachment before explicit action')
 await w.webContents.capturePage();await delay(80);fs.writeFileSync(path.join(home,'wide.png'),(await w.webContents.capturePage()).toPNG())
 w.setContentSize(390,640);await delay(200);r=await surface();assert(r.w>80&&r.h>30);assert(r.x>=0&&r.x+r.w<=390)
 await w.webContents.capturePage();await delay(80);fs.writeFileSync(path.join(home,'narrow.png'),(await w.webContents.capturePage()).toPNG())
 await js("fresh=changedRaster");await click('.vf-commit');await delay(120);assert.equal(await js('calls'),0,'stale source not attached')
 await js('fresh=raster');await click('.vf-commit');for(let i=0;i<60&&!await js('calls===1');i++)await delay(50);assert.equal(await js('calls'),1)
 const result=await js('result');assert(result.draft.includes('Move this panel'));assert.equal(result.scope.chatId,'c');assert.match(result.hash,/^[a-f0-9]{64}$/)
 const raster=await js('raster'),raw=Buffer.from(raster.split(',')[1],'base64'),crop=Buffer.from(result.bytes);const png=nativeImage.createFromBuffer(crop);assert(!png.isEmpty());const size=png.getSize();assert(size.width<=1600&&size.height<=1200)
 const original=path.join(root,'test.png');fs.writeFileSync(original,raw);const attach=require('../main/visual-feedback').attachVisualFeedback
 const args={root,rel:'test.png',hash:result.hash,bytes:crop,allowed:()=>true,resolve:()=>original,nativeImage}
 assert.equal(crypto.createHash('sha256').update(raw).digest('hex'),result.hash);assert.throws(()=>attach({...args,allowed:()=>false}));assert.throws(()=>attach({...args,hash:'0'.repeat(64)}));const out=attach(args);assert(fs.existsSync(path.join(root,out)));assert(fs.readdirSync(path.join(root,'.chatik-attachments')).length===1)
 // scope switch actively clears the previous annotation controls
 await js("ui.setSource({rel:'test.png',data:raster})");await click('.vf-launch');await js("scope={...scope,chatId:'other'};ui.sync()");assert(await js("document.querySelector('.vf-panel').hidden&&document.querySelector('.vf-launch').hidden"));assert.equal(await js('calls'),1)
 console.log(JSON.stringify({pass:true,screenshots:home,crop:size,assertions:'pointer rect, keyboard arrow, narrow clamp, stale refusal, explicit draft, main hash/scope refusal, native attachment, scope switch'}));w.destroy();app.exit(0)
}).catch(e=>{console.error(e.stack||e);app.exit(1)})
setTimeout(()=>{console.error('timeout');app.exit(2)},60000).unref()
