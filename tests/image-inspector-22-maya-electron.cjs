'use strict'
// Actual isolated Chromium + exact source, no product compile/provider.
const {app,BrowserWindow}=require('electron'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const root=path.resolve(__dirname,'..'),home=fs.mkdtempSync(path.join(fs.realpathSync.native(app.getPath('temp')),'chatik22-image-actual-'))
app.setPath('userData',home);app.commandLine.appendSwitch('disable-background-networking');app.commandLine.appendSwitch('disable-gpu')
const source=fs.readFileSync(path.join(root,'renderer','image-inspector.mjs'),'utf8').replace('export function imageInspector','function imageInspector'),css=fs.readFileSync(path.join(root,'renderer','workshops.css'),'utf8')
const file=path.join(home,'fixture.html');fs.writeFileSync(file,'<!doctype html><meta charset="utf-8"><style>:root{--base:#132228;--card:#1b3039;--side:#102329;--ink:#eefffa;--line:#386962;--accent:#70e8d0}body{margin:0;background:var(--base);color:var(--ink);font:14px system-ui}*{box-sizing:border-box}dialog{border:1px solid var(--line);background:var(--card);color:var(--ink);max-height:95vh}button{color:inherit;font:inherit}'+css+'</style><dialog id="d"><img id="attachmentImageFull"></dialog>')
let win,done=false,checks=[];const wait=ms=>new Promise(r=>setTimeout(r,ms))
function finish(code,error){if(done)return;done=true;fs.writeFileSync(path.join(home,'result.json'),JSON.stringify({passed:!code,checks,error:error?.stack},null,2));if(error)console.error(error);console.log(home);app.exit(code)}
const ok=(v,label)=>{assert(v,label);checks.push(label);console.log('PASS '+label)}
app.whenReady().then(async()=>{
 win=new BrowserWindow({show:false,width:1000,height:760,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});win.webContents.setBackgroundThrottling(false)
 await win.loadFile(file)
 const q=s=>win.webContents.executeJavaScript(s),until=async s=>{for(let i=0;i<80;i++){if(await q(s))return;await wait(30)}throw Error('timeout '+s)},state=()=>q("(()=>{const s=document.querySelector('.inspect-stage'),i=document.querySelector('#attachmentImageFull'),m=new DOMMatrix(getComputedStyle(i).transform),r=s.getBoundingClientRect();return {x:m.e,y:m.f,scale:m.a,width:r.width,height:r.height,left:r.left,top:r.top,nw:i.naturalWidth,nh:i.naturalHeight,label:document.querySelector('output').textContent}})()")
 await q(source+"\nwindow.openFixture=(w,h)=>{const d=document.querySelector('#d'),i=document.querySelector('#attachmentImageFull'),c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d');x.fillStyle='#14665c';x.fillRect(0,0,w,h);for(let n=0;n<16;n++){x.fillStyle=n%2?'#e7d0ac':'#34a9ad';x.fillRect(n*w/16,h*.25,w/24,h*.5)}imageInspector(d,i);i.src=c.toDataURL();d.showModal()};openFixture(2048,1536)")
 await until("document.querySelector('output').textContent.endsWith('%')")
 const base=await state();ok(base.scale>0&&base.scale<1&&Math.abs(base.scale-Math.min(base.width/base.nw,base.height/base.nh))<.002,'actual fitted large image at correct scale')
 await q("(()=>{const s=document.querySelector('.inspect-stage'),r=s.getBoundingClientRect();s.dispatchEvent(new WheelEvent('wheel',{deltaY:-150,clientX:r.left+r.width*.8,clientY:r.top+r.height*.7,cancelable:true}))})()");await wait(120)
 let zoom=await state();const ox=Math.max(0,(zoom.nw*zoom.scale-zoom.width)/2),oy=Math.max(0,(zoom.nh*zoom.scale-zoom.height)/2),ratio=zoom.scale/base.scale,ex=Math.max(-ox,Math.min(ox,base.width*.3*(1-ratio))),ey=Math.max(-oy,Math.min(oy,base.height*.2*(1-ratio)));ok(zoom.scale>base.scale&&Math.abs(zoom.x-ex)<1.5&&Math.abs(zoom.y-ey)<1.5,'wheel focal geometry with clamped axes: '+JSON.stringify({scale:zoom.scale,x:zoom.x,y:zoom.y,ex,ey}))
 await q("document.querySelector('[aria-label=\"Исходный размер\"]').click()");await until("document.querySelector('output').textContent==='100 %'")
 let before=await state();const cx=Math.round(before.left+before.width/2),cy=Math.round(before.top+before.height/2)
 win.webContents.sendInputEvent({type:'mouseMove',x:cx,y:cy});win.webContents.sendInputEvent({type:'mouseDown',button:'left',clickCount:1,x:cx,y:cy});win.webContents.sendInputEvent({type:'mouseMove',x:cx-52,y:cy+36});win.webContents.sendInputEvent({type:'mouseUp',button:'left',clickCount:1,x:cx-52,y:cy+36});await wait(150)
 let after=await state();ok(Math.abs(after.x-before.x)>20||Math.abs(after.y-before.y)>20,'actual pointer capture pan')
 await q("document.querySelector('.inspect-stage').focus();document.querySelector('.inspect-stage').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true}))");await wait(100)
 const keyboard=await state();ok(keyboard.x<after.x,'keyboard pan')
 win.setContentSize(880,650);await wait(200);const resized=await state();ok(resized.scale===1,'resize preserves chosen 100% zoom')
 // Real touch injection through Chromium, not a synthetic mouse event.
 win.webContents.debugger.attach('1.3');try{await win.webContents.debugger.sendCommand('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:2});const x=Math.round(resized.left+resized.width/2),y=Math.round(resized.top+resized.height/2),touch=(type,points)=>win.webContents.debugger.sendCommand('Input.dispatchTouchEvent',{type,touchPoints:points});await touch('touchStart',[{x:x-40,y,id:1},{x:x+40,y,id:2}]);await touch('touchMove',[{x:x-100,y,id:1},{x:x+100,y,id:2}]);await touch('touchEnd',[]);await wait(150);const pinch=await state();ok(pinch.scale>1,'real two-finger pinch increases scale')}finally{win.webContents.debugger.detach()}
 await q("document.querySelector('[aria-label=\"Сбросить масштаб\"]').click()");await until("document.querySelector('output').textContent!=='100 %'");await wait(100)
 const fit=await state();ok(Math.abs(fit.x)<.01&&Math.abs(fit.y)<.01&&fit.scale<1,'fit resets pan')
 await q("(()=>{const s=document.querySelector('.inspect-stage'),r=s.getBoundingClientRect();s.dispatchEvent(new MouseEvent('dblclick',{clientX:r.left+r.width/2,clientY:r.top+r.height/2,bubbles:true}))})()");await until("document.querySelector('output').textContent==='100 %'");ok(true,'double click exact 100% on large image')
 await wait(250);const im=await win.webContents.capturePage();if(!im.isEmpty())fs.writeFileSync(path.join(home,'zoom.png'),im.toPNG())
 await q("document.querySelector('#d').close()");await until("!document.querySelector('#attachmentImageFull').hasAttribute('src')");ok(true,'close releases image source')
 await q("openFixture(64,64)");await until("document.querySelector('output').textContent==='100 %'");const small=await state();ok(small.nw===64&&small.scale===1&&small.x===0&&small.y===0,'new small image resets original dimensions')
 finish(0)
}).catch(e=>finish(1,e));setTimeout(()=>finish(2,Error('timeout')),40000).unref()
