'use strict'
// Optical alignment: real Lottie wait clip at deterministic keyframe, measure visible teal body pixels.
const {app,BrowserWindow}=require('electron'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const repo=path.resolve(__dirname,'..'),home=fs.mkdtempSync(path.join(fs.realpathSync.native(app.getPath('temp')),'chatik-optical-1936-'))
app.setPath('userData',home)
app.commandLine.appendSwitch('disable-background-networking');app.commandLine.appendSwitch('disable-gpu')
const read=name=>fs.readFileSync(path.join(repo,name),'utf8')
const css=['renderer/work.css','renderer/finish.css','renderer/mode-visual.css','chatik-assets/avatar.css','renderer/activity-status.css','renderer/polish-193.css'].map(read).join('\n')
const fixture=path.join(home,'fixture.html')
fs.writeFileSync(fixture,'<meta charset=utf-8><style>body{margin:0;background:#171b20;color:#eef3f6;--ink:#eef3f6;--muted:#a9b5b7;--base:#171b20;--card:#252a30;--line:#555;--tint:#233f41;--soft:#263237;--green:#73d8a8;--accent:#65d5c7;font:14px system-ui}*{box-sizing:border-box}#messages{width:min(700px,94%);margin:20px auto}.fixture-before #messages .speaker.mode-speaker:has(>.chatikActor[data-state=wait])>.mode-agent-identity,.fixture-before #messages .speaker.mode-speaker:has(>.chatikActor[data-state=wait])>.chatikActor>span:last-child{transform:none!important}*{animation:none!important}</style><style>'+css+'</style><div id="messages"><article class="assistant"><strong class="speaker mode-speaker"><span class="chatikActor" data-state="wait"><span id="art"></span><span role="status">Жду ответ</span></span><svg width="16" height="16"></svg><span class="mode-agent-identity"><strong>Чатик</strong><span class="mode-agent-provider"> (Codex)</span></span><small class="accessTag">Правки</small><small class="turnMeta">1 мин</small></strong><details class="runTrail" open><summary>Ход работы</summary><p>Событие задачи</p></details></article></div>')
const bundle=path.join(home,'fixture.js')
require('esbuild').buildSync({stdin:{contents:`import lottie from './chatik-assets/node_modules/lottie-web/build/player/lottie_light.js';import {clip} from './chatik-assets/avatar.mjs';window.renderOpticalFixture=()=>new Promise(resolve=>{const p=lottie.loadAnimation({container:document.getElementById('art'),renderer:'svg',animationData:clip('think'),autoplay:false,loop:false});p.addEventListener('DOMLoaded',()=>{p.goToAndStop(16,true);resolve(true)});setTimeout(()=>{p.goToAndStop(16,true);resolve(true)},500)});`,resolveDir:repo,sourcefile:'optical-fixture-entry.mjs'},bundle:true,format:'iife',platform:'browser',outfile:bundle,logLevel:'silent'})
let win
const delay=ms=>new Promise(r=>setTimeout(r,ms))
function tealBody(img,rect,viewport){
 const size=img.getSize(),data=img.toBitmap(),sx=size.width/viewport.w,sy=size.height/viewport.h
 const x0=Math.max(0,Math.floor(rect.x*sx)),y0=Math.max(0,Math.floor(rect.y*sy)),W=Math.min(size.width-x0,Math.ceil(rect.w*sx)),H=Math.min(size.height-y0,Math.ceil(rect.h*sy))
 const mask=new Uint8Array(W*H)
 // BGRA nativeImage bitmap: saturated green/cyan visible pixels (dots separated).
 for(let y=0;y<H;y++)for(let x=0;x<W;x++){const i=((y+y0)*size.width+x+x0)*4,b=data[i],g=data[i+1],r=data[i+2];if(g>85&&g-r>28&&b-r>18&&b>55)mask[y*W+x]=1}
 const visited=new Uint8Array(W*H);let best=null
 for(let n=0;n<mask.length;n++)if(mask[n]&&!visited[n]){
  const queue=[n];visited[n]=1;let lo=H,hi=0,c=0,sum=0
  for(let k=0;k<queue.length;k++){const a=queue[k],x=a%W,y=(a/W)|0;lo=Math.min(lo,y);hi=Math.max(hi,y);sum+=y;c++;for(const b of [x>0?a-1:-1,x+1<W?a+1:-1,y>0?a-W:-1,y+1<H?a+W:-1])if(b>=0&&mask[b]&&!visited[b]){visited[b]=1;queue.push(b)}}
  if(!best||c>best.count)best={count:c,lo,hi,sum}
 }
 if(!best||best.count<30)throw Error('Visible robot body not found in screenshot')
 return {center:(y0+(best.lo+best.hi)/2)/sy,count:best.count,box:[(y0+best.lo)/sy,(y0+best.hi)/sy]}
}
app.whenReady().then(async()=>{
 win=new BrowserWindow({show:false,width:1100,height:760,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});win.webContents.setBackgroundThrottling(false)
 await win.loadFile(fixture);await win.webContents.executeJavaScript(fs.readFileSync(bundle,'utf8')+'\nvoid 0')
 const q=s=>win.webContents.executeJavaScript(s)
 await q('window.renderOpticalFixture()');await delay(200)
 const geometry=()=>q('(()=>{const a=document.querySelector("#art").getBoundingClientRect(),n=document.querySelector(".mode-agent-identity").getBoundingClientRect(),l=document.querySelector(".chatikActor>span:last-child").getBoundingClientRect(),s=document.querySelector(".speaker").getBoundingClientRect(),r=document.querySelector(".runTrail").getBoundingClientRect();return{art:{x:a.x,y:a.y,w:a.width,h:a.height},label:(n.top+l.bottom)/2,viewport:{w:innerWidth,h:innerHeight},below:r.top>=s.bottom-.5}})()')
 async function capture(label){const g=await geometry(),img=await win.webContents.capturePage();assert(!img.isEmpty(),'capture actual keyframe');fs.writeFileSync(path.join(home,label+'.png'),img.toPNG());return {...g,body:tealBody(img,g.art,g.viewport)}}
 await q('document.body.classList.add("fixture-before")');const before=await capture('before')
 await q('document.body.classList.remove("fixture-before")');const after=await capture('after')
 const errBefore=Math.abs(before.label-before.body.center),errAfter=Math.abs(after.label-after.body.center)
 console.log('optical before/after',JSON.stringify({before,after,errBefore,errAfter}))
 assert(after.below&&after.art.h===92,'92px real actor, work trail below')
 assert(after.label-before.label>=15&&after.label-before.label<=20,'targeted wait optical offset')
 assert(errAfter<errBefore,'visible-body center alignment improves')
 await q('document.querySelector(".chatikActor").dataset.state="shell"')
 assert(await q('getComputedStyle(document.querySelector(".mode-agent-identity")).transform==="none"'),'other animation state unchanged')
 console.log('PASS real wait keyframe improved optical alignment; other state unchanged; evidence',home);process.exit(0)
}).catch(e=>{console.error(e.stack||e);process.exit(1)})
setTimeout(()=>{console.error('timeout');process.exit(2)},25000).unref()
