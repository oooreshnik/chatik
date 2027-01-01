'use strict'
// Real isolated Electron renderer, synthetic provider events. No production
// installation, profile, account, network or credentials.
const {app,BrowserWindow}=require('electron'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict')
const root=path.resolve(__dirname,'..'),temp=fs.mkdtempSync(path.join(os.tmpdir(),'chatik-ambience-fixture-'))
app.setPath('userData',temp)
app.commandLine.appendSwitch('disable-gpu');app.commandLine.appendSwitch('disable-background-networking')
const result=require(process.env.CHATIK_ESBUILD||'esbuild').buildSync({stdin:{resolveDir:root,contents:`
import {mountAmbience,sampleRasterAlpha} from './renderer/ambience.mjs'
let dispatch,hidden=false
Object.defineProperty(document,'hidden',{configurable:true,get:()=>hidden})
const amb=mountAmbience({api:{event:fn=>{dispatch=fn}}})
const $=id=>document.getElementById(id)
window.fixture={state:()=>amb.state(),noise:sampleRasterAlpha,
 emit:e=>dispatch(e),select:v=>amb.selectChat(v),hide:value=>{hidden=value;document.dispatchEvent(new Event('visibilitychange'))},
 screen:s=>{$('startup').hidden=s!=='startup';$('gate').hidden=s!=='gate';const layout=document.querySelector('.layout');layout.hidden=s!=='work';layout.inert=false;$('gate').inert=false;if(s==='gate')$('greetSlot').append($('helloRobot'))},
 theme:s=>document.body.dataset.theme=s,
 alpha:id=>{const c=document.querySelector('#'+id+' > .ambienceRaster'),data=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let nonzero=0,max=0;for(let i=3;i<data.length;i+=4){if(data[i])nonzero++;max=Math.max(max,data[i])}return {width:c.width,height:c.height,nonzero,max}},
 glow:()=>{const e=document.querySelector('.ambienceGlow');return {active:e.dataset.active,waiting:e.dataset.waiting,opacity:Number(getComputedStyle(e).opacity),motion:getComputedStyle(e,'::before').animationName}},
 dispose:()=>amb.dispose()}
`},write:false,bundle:true,loader:{'.woff2':'dataurl'},outfile:'ambience-fixture.js'})
for(const x of result.outputFiles)fs.writeFileSync(path.join(temp,path.basename(x.path)),x.contents)
const renderer=process.env.CHATIK_AMBIENCE_FIXTURE_SOURCE||path.join(root,'renderer')
for(const name of ['app.css','styles.css','work.css','finish.css','lab.css','chatik.css','bird.svg'])fs.copyFileSync(path.join(renderer,name),path.join(temp,name))
let html=fs.readFileSync(path.join(renderer,'index.html'),'utf8').replace('<script src="app.js"></script>','<link rel="stylesheet" href="ambience-fixture.css"><script src="ambience-fixture.js"></script>')
assert.ok(html.includes('ambience-fixture.js'))
fs.writeFileSync(path.join(temp,'index.html'),html)
const delay=ms=>new Promise(r=>setTimeout(r,ms))
let count=0
app.whenReady().then(async()=>{
 const w=new BrowserWindow({show:false,width:1280,height:720,useContentSize:true,webPreferences:{contextIsolation:true,nodeIntegration:false,backgroundThrottling:false,offscreen:true}})
 w.webContents.on('paint',()=>{})
 w.webContents.setFrameRate(60)
 const js=(s)=>w.webContents.executeJavaScript(s,true)
 const until=async(s,ms=5500)=>{const end=Date.now()+ms;while(Date.now()<end){if(await js(s))return;await delay(35)}throw Error('timed out '+s+' '+JSON.stringify(await js('fixture.state()')))}
 const shot=async n=>{await delay(200);await w.webContents.capturePage();await delay(90);const im=await w.webContents.capturePage();fs.writeFileSync(path.join(root,'fixture-ambience-'+n+'.png'),im.toPNG())}
 const state=()=>js('fixture.state()')
 const emit=(phase,turnId,status)=>js('fixture.emit('+JSON.stringify({kind:'agent-work',phase,turnId,status})+')')
 await w.loadFile(path.join(temp,'index.html'))
 await until('!!window.fixture && fixture.state().screenCount>0')
 assert.equal(await js("document.querySelector('#launchPoster svg')!==null"),true)
 assert.equal(await js("document.querySelectorAll('.ambienceRaster').length"),4)
 const alpha=await js("fixture.alpha('startup')")
 assert.ok(alpha.nonzero>alpha.width*alpha.height*.003&&alpha.nonzero<alpha.width*alpha.height*.14)
 assert.ok(alpha.max>140,JSON.stringify(alpha))
 assert.ok(Math.abs((await state()).pitch-8)<=1)
 assert.equal(await js("getComputedStyle(document.querySelector('#startup>.ambienceRaster')).pointerEvents"),'none');count++
 await shot('startup-1280x720')
 await js("fixture.screen('gate')");await until("!document.querySelector('#gate>.ambienceRaster').hidden")
 assert.equal(await js("document.querySelector('#greetSlot #launchPoster svg')!==null"),true)
 const gateAlpha=await js("fixture.alpha('gate')");assert.ok(gateAlpha.nonzero>gateAlpha.width*gateAlpha.height*.003,JSON.stringify(gateAlpha))
 await shot('gate-1280x720');count++
 w.setContentSize(1020,640);await js("fixture.theme('light');fixture.screen('work')")
 await until("!document.querySelector('#code>.ambienceRaster').hidden&&fixture.state().screenCount===2")
 assert.ok((await js("fixture.alpha('code')")).nonzero>0)
 assert.equal((await js('fixture.glow()')).active,'false')
 await js("document.querySelector('#prompt').value='Проверка выделения текста';document.querySelector('#prompt').setSelectionRange(0,8)")
 assert.equal(await js("document.querySelector('#prompt').selectionEnd"),8)
 assert.equal(await js("(()=>{const e=document.querySelector('#prompt'),r=e.getBoundingClientRect();return !document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)?.classList.contains('ambienceRaster')})()"),true)
 await shot('idle-light-1020x640');count++
 w.setContentSize(1380,860);await js("fixture.theme('dark')");await until("document.querySelector('#code>.ambienceRaster').width>800")
 await emit('start','turn-A','running');await emit('start','turn-B','running')
 assert.equal((await state()).active,2)
 await js("document.querySelector('#messages').textContent='Тест: переход в другой чат при выполнении двух задач';document.querySelector('#welcome').hidden=true")
 assert.equal((await state()).active,2)
 await emit('status','turn-A','waiting');assert.equal((await js('fixture.glow()')).waiting,'false')
 await emit('status','turn-B','waiting');assert.equal((await js('fixture.glow()')).waiting,'true')
 await emit('status','turn-B','running');assert.equal((await js('fixture.glow()')).waiting,'false')
 await emit('end','turn-A','done');assert.equal((await state()).active,1);assert.equal((await js('fixture.glow()')).active,'true')
 // Offscreen windows can freeze CSS animation clocks. Capture the settled
 // active opacity explicitly without changing app production CSS.
 await js("document.querySelector('.ambienceGlow').style.transition='none'")
 await shot('active-dark-1380x860')
 await emit('end','turn-B','error');assert.equal((await state()).active,0);assert.equal((await js('fixture.glow()')).active,'false');count++
 // The selected chat follows actual provider statuses rather than unrelated work.
 await js("fixture.select({root:'project',chatId:'selected'})")
 const scoped=(phase,turnId,chatId,status)=>js('fixture.emit('+JSON.stringify({kind:'agent-work',phase,turnId,chatId,root:'project',status})+')')
 await scoped('start','selected-turn','selected','reading')
 await scoped('start','background-turn','other','editing')
 assert.equal((await state()).selected.state,'reading')
 await until('fixture.state().rate>2.3')
 assert.equal(await js("document.querySelector('.layout').dataset.ambience"),'working')
 assert.equal(await js("document.querySelector('.ambienceGlow').offsetHeight"),252)
 assert.ok((await js('fixture.glow()')).opacity>.85)
 await until("Number(getComputedStyle(document.querySelector('#code>.ambienceRaster')).opacity)>.14")
 await scoped('status','selected-turn','selected','approval')
 assert.equal((await state()).selected.state,'approval');assert.equal((await js('fixture.glow()')).waiting,'true')
 await until('fixture.state().rate<1.15')
 assert.equal(await js("document.querySelector('.layout').dataset.ambience"),'waiting')
 assert.ok((await js('fixture.glow()')).opacity<.5)
 await js("fixture.select({root:'project',chatId:'other'})")
 assert.equal((await state()).selected.state,'editing')
 await scoped('end','selected-turn','selected','completed')
 assert.equal((await state()).selected.state,'editing')
 await scoped('end','background-turn','other','completed')
 assert.equal((await state()).selected.state,'completed');assert.equal((await js('fixture.glow()')).active,'false');count++
 await scoped('start','turn-C','other','running');assert.equal((await state()).active,1)
 await scoped('end','turn-C','other','cancelled');await scoped('end','turn-C','other','cancelled');assert.equal((await state()).active,0);count++
 assert.equal(await js("document.querySelector('.layout').dataset.ambience"),'idle')
 const moving=await state()
 await delay(240);const t2=await state();const motionAdvanced=t2.frames>moving.frames
 // Validate deterministic motion directly even if a hidden test window
 // does not advance Chromium's requestAnimationFrame.
 assert.notEqual(await js('fixture.noise(412,178,0)'),await js('fixture.noise(412,178,3)'))
 assert.equal(await js('fixture.noise(412,178,3)'),await js('fixture.noise(412,178,3)'))
 await js('fixture.hide(true)');const stopped=await state();await delay(150);assert.equal((await state()).frames,stopped.frames);assert.equal((await state()).running,false)
 await js('fixture.hide(false)');assert.ok((await state()).frames>=stopped.frames+1);count++
 w.webContents.debugger.attach('1.3');await w.webContents.debugger.sendCommand('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]})
 await until("matchMedia('(prefers-reduced-motion: reduce)').matches&&!fixture.state().running")
 let rm=await state();await delay(150);assert.equal((await state()).frames,rm.frames)
 await scoped('start','turn-D','other','running');assert.equal((await js('fixture.glow()')).motion,'none')
 await js("fixture.emit({kind:'locked'})");await emit('start','late-event','running');assert.equal((await state()).active,0)
 w.webContents.debugger.detach();count++
 await js('fixture.dispose()');assert.equal(await js("document.querySelectorAll('.ambienceRaster,.ambienceGlow').length"),0);count++
 const report={ok:true,checks:count,alpha,gateAlpha,motionAdvanced,hiddenMotionVerified:true,reducedMotion:true,reference:'8 CSS px dots, compared against decoded 1.05s frame'}
 fs.writeFileSync(path.join(root,'fixture-ambience.json'),JSON.stringify(report,null,2))
 console.log('ambience: '+count+' actual Electron state and rendering checks passed');w.destroy();app.exit(0)
}).catch(e=>{console.error(e);fs.writeFileSync(path.join(root,'fixture-ambience.json'),JSON.stringify({ok:false,error:String(e.stack||e)}));app.exit(1)})
