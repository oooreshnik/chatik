'use strict'
// All actual Lottie clips and transitions: compare label alignment to visible teal body, not canvas.
const {app,BrowserWindow}=require('electron'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const repo=path.resolve(__dirname,'..'),home=fs.mkdtempSync(path.join(fs.realpathSync.native(app.getPath('temp')),'chatik-optical-20-'))
app.setPath('userData',home);app.commandLine.appendSwitch('disable-background-networking');app.commandLine.appendSwitch('disable-gpu')
const read=name=>fs.readFileSync(path.join(repo,name),'utf8')
const css=['renderer/work.css','renderer/finish.css','renderer/mode-visual.css','chatik-assets/avatar.css','renderer/activity-status.css','renderer/polish-193.css'].map(read).join('\n')
const fixture=path.join(home,'fixture.html')
fs.writeFileSync(fixture,`<meta charset=utf-8><style>body{margin:0;background:#171b20;color:#eef3f6;--ink:#eef3f6;--muted:#a9b5b7;--base:#171b20;--card:#252a30;--line:#555;--tint:#233f41;--soft:#263237;--green:#73d8a8;--accent:#65d5c7;font:14px system-ui}*{box-sizing:border-box}#messages{width:min(700px,94%);margin:20px auto}</style><style>${css}</style><div id="messages"><article class="assistant"><strong class="speaker mode-speaker"><span class="chatikActor" data-state="wait"><span id="art"></span><span role="status">Wait</span></span><svg width="16" height="16"></svg><span class="mode-agent-identity"><strong>Chatik</strong><span class="mode-agent-provider"> (Codex)</span></span><small class="accessTag">Write</small><small class="turnMeta">1 sec</small></strong><details class="runTrail" open><summary>Work</summary><p>Task</p></details></article></div>`)
const bundle=path.join(home,'fixture.js')
require('esbuild').buildSync({stdin:{contents:`import lottie from './chatik-assets/node_modules/lottie-web/build/player/lottie_light.js';import {clip,avatar} from './chatik-assets/avatar.mjs';let player,previous;window.renderFrame=(state,frame)=>new Promise(resolve=>{const box=document.querySelector('.chatikActor');box.dataset.state=state;box.lastElementChild.textContent=state;if(previous===state&&player){player.goToAndStop(frame,true);resolve(true);return}previous=state;player?.destroy();player=lottie.loadAnimation({container:document.getElementById('art'),renderer:'svg',animationData:clip(state==='wait'?'think':state),autoplay:false,loop:false});let done=false;const ready=()=>{if(done)return;done=true;player.goToAndStop(frame,true);resolve(true)};player.addEventListener('DOMLoaded',ready);setTimeout(ready,180)});window.startTransitions=()=>{player?.destroy();document.querySelector('.chatikActor')?.remove();const r=avatar(document.querySelector('.speaker'));window.transition=state=>r.show(state)};`,resolveDir:repo,sourcefile:'optical-20-fixture-entry.mjs'},bundle:true,format:'iife',platform:'browser',outfile:bundle,logLevel:'silent',loader:{'.css':'empty'}})
let win
const delay=ms=>new Promise(r=>setTimeout(r,ms))
function tealBody(img,rect,viewport){
 const size=img.getSize(),data=img.toBitmap(),sx=size.width/viewport.w,sy=size.height/viewport.h
 const x0=Math.max(0,Math.floor(rect.x*sx)),y0=Math.max(0,Math.floor(rect.y*sy)),W=Math.min(size.width-x0,Math.ceil(rect.w*sx)),H=Math.min(size.height-y0,Math.ceil(rect.h*sy))
 const mask=new Uint8Array(W*H)
 for(let y=0;y<H;y++)for(let x=0;x<W;x++){const i=((y+y0)*size.width+x+x0)*4,b=data[i],g=data[i+1],r=data[i+2];if(g>85&&g-r>28&&b-r>18&&b>55)mask[y*W+x]=1}
 const visited=new Uint8Array(W*H);let best=null
 for(let n=0;n<mask.length;n++)if(mask[n]&&!visited[n]){
  const queue=[n];visited[n]=1;let lo=H,hi=0,c=0
  for(let k=0;k<queue.length;k++){const a=queue[k],x=a%W,y=(a/W)|0;lo=Math.min(lo,y);hi=Math.max(hi,y);c++;for(const b of [x>0?a-1:-1,x+1<W?a+1:-1,y>0?a-W:-1,y+1<H?a+W:-1])if(b>=0&&mask[b]&&!visited[b]){visited[b]=1;queue.push(b)}}
  if(!best||c>best.count)best={count:c,lo,hi}
 }
 if(!best||best.count<20)throw Error('Visible robot body not found')
 return (y0+(best.lo+best.hi)/2)/sy
}
app.whenReady().then(async()=>{
 win=new BrowserWindow({show:false,width:1100,height:760,useContentSize:true,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});win.webContents.setBackgroundThrottling(false)
 await win.loadFile(fixture);await win.webContents.executeJavaScript(fs.readFileSync(bundle,'utf8')+'\nvoid 0')
 const q=s=>win.webContents.executeJavaScript(s)
 const geometry=()=>q('(()=>{const a=document.querySelector(".chatikActor>span:first-child").getBoundingClientRect(),n=document.querySelector(".mode-agent-identity").getBoundingClientRect(),l=document.querySelector(".chatikActor>span:last-child").getBoundingClientRect(),s=document.querySelector(".speaker").getBoundingClientRect(),r=document.querySelector(".runTrail").getBoundingClientRect();return{art:{x:a.x,y:a.y,w:a.width,h:a.height},label:(n.top+l.bottom)/2,viewport:{w:innerWidth,h:innerHeight},below:r.top>=s.bottom-.5}})()')
 const states=['wait','think','write','text','read','search','shell','ask','done','error','stop'],results=[]
 for(const width of [1100,700]){
  win.setContentSize(width,760);await delay(200)
  let baseline
  for(const state of states)for(const frame of [0,14,57]){
   await q('renderFrame('+JSON.stringify(state)+','+frame+')');await delay(state==='wait'&&frame===0?400:110)
   const g=await geometry();await win.webContents.capturePage();await delay(30);const img=await win.webContents.capturePage();assert(!img.isEmpty(),'actual clip capture')
   let body;try{body=tealBody(img,g.art,g.viewport)}catch(e){fs.writeFileSync(path.join(home,'failed-'+width+'-'+state+'-'+frame+'.png'),img.toPNG());throw Error(e.message+' '+JSON.stringify({width,state,frame,g}))};const err=Math.abs(body-g.label)
   baseline??=g.label
   assert(Math.abs(g.label-baseline)<=1.5,'status text must stay stable on '+state)
   assert(g.below,'work trail must remain below')
   if(frame===14)fs.writeFileSync(path.join(home,width+'-'+state+'.png'),img.toPNG())
   results.push({width,state,frame,error:err,label:g.label,body})
  }
 }
 // Actual state-change API, not simply changing CSS attributes.
 await q('startTransitions()');win.setContentSize(1100,760);await delay(100)
 let base
 for(const state of ['wait','read','write','search','shell','ask','think','text','done']){
  await q('transition('+JSON.stringify(state)+')');await delay(120)
  const g=await geometry();base??=g.label;assert(Math.abs(g.label-base)<=1.5,'actual status changed vertical position when '+state)
  fs.writeFileSync(path.join(home,'transition-'+state+'.png'),(await win.webContents.capturePage()).toPNG())
 }
 const worst=Math.max(...results.map(x=>x.error));console.log(JSON.stringify({pass:true,worst,results,evidence:home},null,2))
 assert(worst<=12,'Body optical deviation exceeds 12 CSS pixels: '+worst)
 fs.writeFileSync(path.join(home,'result.json'),JSON.stringify({results,worst},null,2));win.destroy();app.exit(0)
}).catch(e=>{console.error(e.stack||e);app.exit(1)})
setTimeout(()=>{console.error('timeout');app.exit(2)},90000).unref()
