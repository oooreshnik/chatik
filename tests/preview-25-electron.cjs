'use strict'
// QA25=preview electron tests/workshops-22-maya-electron.cjs
// Generate two five-second local fixtures in qa/preview25 with ffmpeg:
// ffmpeg -f lavfi -i testsrc2=s=480x270:r=20:d=5 -f lavfi -i anullsrc=r=44100:cl=stereo -shortest -c:v libx264 -movflags +faststart -c:a aac test.mp4
// ffmpeg -i test.mp4 -vf hue=h=90 -c:v libvpx -speed 8 -c:a libopus test.webm
const fs=require('node:fs'),path=require('node:path')
module.exports=async({win,q,click,until,wait,ok,repo,project,packed})=>{
 const out=path.join(repo,'qa','preview25'),before=!!process.env.PREVIEW24_ASAR
 const shot=async label=>{await wait(300);win.webContents.invalidate();const pic=await win.webContents.capturePage();ok(!pic.isEmpty(),'capture '+label);fs.writeFileSync(path.join(out,(before?'before-':packed?'asar-':'after-')+label+'.png'),pic.toPNG())}
 for(const ext of ['mp4','webm'])fs.copyFileSync(path.join(out,'test.'+ext),path.join(project,'Клип 1.'+ext))
 fs.writeFileSync(path.join(project,'player.mjs'),'export const title="Медиатека"')
 fs.writeFileSync(path.join(project,'index.html'),`<!doctype html><meta charset="utf-8"><style>
 *{box-sizing:border-box}body{margin:0;padding:5%;background:#102332;color:white;font:16px/1.5 system-ui}
 h1{font-size:clamp(24px,4vw,36px);margin:0 0 1em}section{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(290px,100%),1fr));gap:20px}
 video{width:100%;aspect-ratio:16/9;display:block;margin-top:8px;background:#000;border-radius:10px}label{color:#87e8d0}
 </style><h1>Плееры</h1><section><label>01 · MP4<video controls playsinline><source src="Клип 1.mp4" type="video/mp4"></video></label><label id="dynamic">02 · WebM</label></section>
 <script>const v=document.createElement("video");v.src="Клип 1.webm";v.controls=true;document.querySelector("#dynamic").append(v)</script>
 <script type="module">import {title} from './player.mjs'; document.querySelector('h1').textContent=title</script>`)
 win.setMinimumSize(360,580);win.setContentSize(1280,820)
 await click('#site')
 await until("!!document.querySelector('dialog[open] #decisionOK')",'site permission',4000)
 await click('#decisionOK')
 await wait(1250)
 const frame=win.webContents.mainFrame.frames.find(f=>f.url.includes(before?'preview-shell':'chatik-site:'))
 console.log('status',await q("document.querySelector('#previewStatus').textContent"),'frame',!!frame)
 ok(!!frame,'preview iframe')
 const run=expr=>frame.executeJavaScript(expr,true)
 const state=()=>run("({heading:document.querySelector('h1')?.textContent,video:[...document.querySelectorAll('video')].map(v=>({width:v.videoWidth,error:v.error?.code}))})")
 console.log(await state())
 await shot('wide')
 if(before){ok((await state()).video.length<2,'2.4 stripped static video');return}
 for(let i=0;i<100;i++){
  const data=await state()
  if(data.heading==='Медиатека'&&data.video.length===2&&data.video.every(v=>v.width===480))break
  await wait(60)
 }
 const data=await state()
 ok(data.heading==='Медиатека','module import changed heading')
 ok(data.video.length===2&&data.video.every(v=>v.width===480&&!v.error),'static MP4 and dynamically inserted WebM')
 ok(await run("typeof require==='undefined'&&typeof process==='undefined'&&typeof window.nest==='undefined'&&globalThis.origin==='null'"),'no Node, bridge or shared origin')
 ok(await run("(()=>{try{void parent.document;return false}catch{return true}})()"),'parent DOM is inaccessible')
 ok(await run("fetch('settings.json').then(r=>!r.ok).catch(()=>true)"),'private types not served')
 ok(await run("fetch('https://invalid.test/blocked').then(()=>false,()=>true)"),'no network')
 ok(await run("fetch('Клип 1.webm',{headers:{Range:'bytes=10-29'}}).then(async r=>r.status===206&&(await r.arrayBuffer()).byteLength===20)"),'range fetch in sandbox')
 await run("Promise.all(Array.from(document.querySelectorAll('video'),v=>v.play())).then(()=>true)")
 await wait(500)
 ok(await run("[...document.querySelectorAll('video')].every(v=>v.currentTime>0&&!v.paused&&v.controls)"),'both players advance')
 await run("document.querySelectorAll('video').forEach(v=>{v.pause();v.volume=.25;v.currentTime=2.4})")
 await wait(500)
 ok(await run("[...document.querySelectorAll('video')].every(v=>v.paused&&Math.abs(v.currentTime-2.4)<.05&&!v.seeking&&v.volume===.25)"),'pause, seek and volume')
 await shot('seek')
 win.setContentSize(360,800)
 await wait(420)
 await shot('compact')
 ok(await q("innerWidth===360&&document.querySelector('#previewMeta').scrollWidth<=document.querySelector('#previewMeta').clientWidth+1"),'controls fit narrow preview')
 win.setContentSize(1280,820)
 await run("document.querySelector('video').play().then(()=>true)")
 await click('#previewClose')
 await until("document.querySelector('#previewBox').hidden",'closed')
 await wait(260)
 ok(!win.webContents.mainFrame.frames.some(f=>f.url.startsWith('chatik-site:'))&&!win.webContents.isCurrentlyAudible(),'no player left on close')
 await click('#previewMode')
 await until("document.querySelector('#preview').src.startsWith('chatik-site:')",'reopen')
 await wait(500)
 const reopened=win.webContents.mainFrame.frames.find(f=>f.url.startsWith('chatik-site:'))
 ok(reopened&&await reopened.executeJavaScript("document.querySelectorAll('video').length===2"),'reopened with both players')
 await click('#previewSite')
 await until("document.querySelector('#preview').getAttribute('sandbox')===''&&!document.querySelector('#preview').getAttribute('src')",'compatibility mode off')
 ok(!win.webContents.mainFrame.frames.some(f=>f.url.startsWith('chatik-site:')),'manual stop revokes current site')
 await q("(()=>{const a=document.querySelector('#previewAddress');a.value='Клип 1.webm';a.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))})()")
 await until("document.querySelector('#previewVideo').videoWidth===480",'direct WebM')
 await win.webContents.executeJavaScript("document.querySelector('#previewVideo').play().then(()=>true)",true)
 await click('#previewClose')
 await until("!document.querySelector('#previewVideo').getAttribute('src')&&document.querySelector('#previewVideo').paused",'direct video closed')
 await click('#previewSite')
 await until("!!document.querySelector('dialog[open] #decisionOK')",'explicit re-consent')
 await click('#decisionOK')
 await until("document.querySelector('#preview').src.startsWith('chatik-site:')",'site active before switch')
 await click('#project')
 await until("!document.querySelector('#preview').getAttribute('src')&&document.querySelector('#previewBox').hidden",'project changed')
 ok(!win.webContents.mainFrame.frames.some(f=>f.url.startsWith('chatik-site:')),'project switch destroys player frame')
}
