'use strict'
// Real isolated Electron renderer, synthetic entitlement only. The same HTML
// plus gate/Lottie modules as the app, no production data, no network.
const {app,BrowserWindow}=require('electron'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict')
const root=path.resolve(__dirname,'..'),temp=fs.mkdtempSync(path.join(os.tmpdir(),'chatik-startup-fixture-'))
app.setPath('userData',temp)
app.commandLine.appendSwitch('disable-gpu');app.commandLine.appendSwitch('disable-background-networking')
const template=fs.readFileSync(path.join(root,'renderer','index.html'),'utf8'),markup=template.slice(template.indexOf('<section id="startup"'),template.indexOf('<div class="layout noright"'))
const result=require('esbuild').buildSync({stdin:{resolveDir:root,contents:`
import './chatik-assets/node_modules/@fontsource-variable/nunito/wght.css'
import './renderer/styles.css'
import {gate} from './gate.mjs'
let calls=0,boot=0,validate,bootDone
const state=()=>({calls,boot})
window.fixture={state,resolve:(ok=true)=>validate?.resolve(ok?{ok:true}:{ok:false,message:'Подписка истекла'}),reject:()=>validate?.reject(Error('Проверка недоступна')),boot:()=>bootDone?.()}
window.nest={
 appInfo:async()=>({hwid:'fixture',backendUrl:'fixture'}),getSettings:async()=>({hasLicenseKey:!location.search.includes('missing'),backendUrl:'fixture'}),
 validateLicense:()=>{calls++;return new Promise((resolve,reject)=>validate={resolve,reject})},
 workspace:async()=>({license:{plan:'pro'}})
}
if(location.search.includes('poster'))window.requestAnimationFrame=()=>0
gate(async()=>{boot++;await new Promise(r=>bootDone=r)})
`},write:false,bundle:true,loader:{'.woff2':'dataurl'},outfile:'startup.js'})
for(const x of result.outputFiles)fs.writeFileSync(path.join(temp,path.basename(x.path)),x.contents)
fs.copyFileSync(path.join(root,'renderer','bird.svg'),path.join(temp,'bird.svg'))
fs.writeFileSync(path.join(temp,'index.html'),`<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'self'; style-src 'self' 'unsafe-inline';font-src data: 'self';img-src data: 'self'"><link rel="stylesheet" href="startup.css"><style>body{margin:0}.layout[hidden]{display:none!important}.layout{height:100vh;background:#f3f5f2}</style><body>${markup}<div class="layout noright" hidden inert><p id="hwidLabel"></p><h1>Workspace fixture</h1></div><script src="startup.js"></script></body>`)
const delay=ms=>new Promise(r=>setTimeout(r,ms))
let count=0
app.whenReady().then(async()=>{
 const w=new BrowserWindow({show:false,width:1380,height:860,useContentSize:true,webPreferences:{contextIsolation:true,nodeIntegration:false,backgroundThrottling:false,offscreen:true}})
 w.webContents.on('paint',()=>{})
 w.webContents.setFrameRate(60)
 const errors=[]
 w.webContents.on('console-message',(_event,level,message)=>{if(level>=2){errors.push(message);console.warn(message)}})
 const shot=async label=>{await w.webContents.capturePage();await delay(115);fs.writeFileSync(path.join(root,'launch-'+label+'.png'),(await w.webContents.capturePage()).toPNG())}
 const js=(s)=>w.webContents.executeJavaScript(s,true)
 const until=async(s,ms=4000)=>{const end=Date.now()+ms;while(Date.now()<end){if(await js(s))return;await delay(35)}throw Error('timed out '+s)}
 const cover=async()=>{await until('!!window.fixture');assert.equal(await js("!document.querySelector('#startup').hidden"),true);assert.equal(await js("document.querySelector('#gate').inert"),true);assert.equal(await js("document.querySelector('.layout').inert"),true);assert.equal(await js("document.querySelector('.layout').hidden"),true);count++}
 const done=()=>until("document.querySelector('#startup').hidden")
 const load=async(q='')=>{await w.loadFile(path.join(temp,'index.html'),{query:q?{[q]:'1'}:{}});await cover()}
 // Run electron tests/startup.cjs --poster after changing the illustration.
 // Inline the frame, so no additional read or image decode races the first title.
 if(process.argv.includes('--poster')){
  await load('poster')
  const svg=await js(`(()=>{
   const el=document.querySelector('#giftArt svg').cloneNode(true)
   for(const node of el.querySelectorAll('[class]'))node.removeAttribute('class')
   for(const node of el.querySelectorAll('[opacity="0"]'))node.remove()
   const names=new Map([...el.querySelectorAll('[id]')].map((node,i)=>[node.id,'poster-'+i]))
   for(const [old,id] of names)el.querySelector('#'+old).id=id
   for(const node of el.querySelectorAll('*'))for(const attr of [...node.attributes]){
    const v=attr.value
    if(v.startsWith('url('))attr.value=v.replace(/#([^)]*)/,(_,k)=>'#'+names.get(k))
   }
   return el.outerHTML
  })()`)
  assert.ok(svg.length>10000&&!svg.includes('undefined')&&!svg.includes('<script'))
  const from=template.indexOf('>',template.indexOf('<span id="launchPoster"'))+1
  const to=template.indexOf('</span>',from)
  assert.ok(from>0&&to>=from)
  fs.writeFileSync(path.join(root,'renderer','index.html'),template.slice(0,from)+svg+template.slice(to))
  console.log('Exported initial frame:',svg.length)
  w.destroy();app.exit(0);return
 }
 const raw=fs.readFileSync(path.join(temp,'index.html'),'utf8').replace('<script src="startup.js"></script>','')
 fs.writeFileSync(path.join(temp,'cold.html'),raw)
 await w.loadFile(path.join(temp,'cold.html'))
 assert.ok(await js("!window.fixture && document.querySelectorAll('#launchPoster svg path').length>140 && document.querySelector('#launchPoster').getBoundingClientRect().width>0"))
 await shot('cold');count++
 // Fresh unauthorized first paint, no network validation.
 await load('missing');assert.equal(await js('fixture.state().calls'),0);await done();assert.equal(await js("document.querySelector('#gate').hidden"),false);assert.equal(await js("document.querySelector('#gate').inert"),false);count++
 await delay(790);await shot('login')
 await js("const key=document.getElementById('activation');key.focus();key.value='demo';key.dispatchEvent(new Event('input'))")
 await until("getComputedStyle(document.querySelector('.ch-frontLeft')).opacity==='1'")
 await delay(460);await shot('hide')
 assert.ok(await js("document.querySelector('#gate').dataset.gift==='hide' && getComputedStyle(document.querySelector('.ch-frontLeft')).opacity==='1'"))
 count++
 await js("document.getElementById('showKey').click()")
 await delay(450);await shot('reveal')
 // Pending stored license, real result plus completed boot required before workspace reveal.
 await load();await until("fixture.state().calls===1");await until("document.querySelector('#startupRobot svg')!==null")
 
 await js("window.space=document.querySelector('#startupRobot svg');true")
 assert.ok(await js("!document.getElementById('launchPoster') && !!space.querySelector('.ch-hero') && space.querySelectorAll('path').length>140"))
 await delay(910);await shot('start')
 await js("document.getElementById('helloRobot').click()")
 await delay(305);await shot('toss')
 assert.ok(await js("getComputedStyle(space.querySelector('.ch-joy')).opacity==='1'"))
 count++
 await until("document.querySelector('#startup').dataset.phase==='slow'",7000);assert.equal(await js("!document.querySelector('#startup').hidden&&document.querySelector('#gate').inert&&fixture.state().calls===1"),true);count++
 await js('fixture.resolve(true)');await until('fixture.state().boot===1');assert.equal(await js("!document.querySelector('#startup').hidden && document.querySelector('.layout').hidden"),true);await js('fixture.boot()');await done();assert.equal(await js("!document.querySelector('.layout').hidden && !document.querySelector('.layout').inert && document.querySelector('#gate').hidden"),true);count++
 // Explicit invalid entitlement never boots, retains activation form and error.
 await load();await until('fixture.state().calls===1');await js('fixture.resolve(false)');await done();assert.equal(await js("fixture.state().boot===0 && !document.querySelector('#gate').hidden && document.querySelector('#notice').textContent.includes('Подписка истекла')"),true);count++
 assert.ok(await js("!!document.querySelector('#greetSlot #giftArt svg')"))
 await delay(680);await shot('expired')
 // Failed network keeps auth locked; explicit retry only, no double request.
 await load();await until('fixture.state().calls===1');await js('fixture.reject()');await done();assert.equal(await js("fixture.state().boot===0 && !document.querySelector('#retryStartup').hidden && document.querySelector('#notice').textContent.includes('Проверка недоступна')"),true);await js("document.querySelector('#retryStartup').click()");await until('fixture.state().calls===2');assert.equal(await js("!document.querySelector('#startup').hidden && document.querySelector('.layout').hidden"),true);await js('fixture.resolve(false)');await done();count++
 assert.deepEqual(errors,[])
 console.log('startup: '+count+' actual Electron checks passed; no production entitlement request'); if(process.env.STARTUP_RESULT)fs.writeFileSync(process.env.STARTUP_RESULT,JSON.stringify({ok:true,checks:count}))
 w.destroy();app.exit(0)
}).catch(e=>{console.error(e);if(process.env.STARTUP_RESULT)fs.writeFileSync(process.env.STARTUP_RESULT,JSON.stringify({ok:false,error:String(e.stack||e)}));app.exit(1)})
