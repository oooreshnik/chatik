'use strict'
const {app,BrowserWindow,session}=require('electron'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const root=path.resolve(__dirname,'..'),home=fs.mkdtempSync(path.join(os.tmpdir(),'chatik-mode-heroes-21-'))
app.setPath('userData',home);app.commandLine.appendSwitch('disable-gpu');app.commandLine.appendSwitch('disable-background-networking')
const delay=ms=>new Promise(r=>setTimeout(r,ms))
const source=String.raw`
import {mountModeCatalog} from './renderer/mode-catalog-ui.mjs'
import './renderer/mode-catalog-ui.css'
import mode from './main/mode-catalog.js'
import {HERO_IDS} from './renderer/mode-heroes.mjs'
let profile='primary',neuro=true,allowed=true,selected='code',calls=[],catalog
const button=document.querySelector('#modeCatalogOpen')
const mount=()=>mountModeCatalog({button,getCatalog:()=>mode.publicCatalog({neuroofficeEnabled:neuro}),getCurrent:()=>selected,profileId:()=>profile,allowed:()=>allowed,onSelect:id=>{calls.push(id);selected=id}})
catalog=mount()
window.fixture={calls:()=>calls.slice(),open:()=>catalog.open(),close:()=>catalog.close(),refresh:()=>catalog.refresh(),setNeuro(v){neuro=v;catalog.clear();catalog=mount()},switchProfile(v){profile=v;catalog.clear();catalog=mount()},ids:HERO_IDS,rebuild(){catalog.clear();catalog=mount()}}
`
app.whenReady().then(async()=>{
 session.defaultSession.setPermissionRequestHandler((_w,_p,cb)=>cb(false));let blocked=0;session.defaultSession.webRequest.onBeforeRequest((d,cb)=>{const ok=d.url.startsWith('file:')||d.url.startsWith('data:');if(!ok)blocked++;cb({cancel:!ok})})
 const bundle=require('esbuild').buildSync({stdin:{resolveDir:root,contents:source},bundle:true,write:false,outfile:'fixture.js',logLevel:'silent'})
 for(const x of bundle.outputFiles)fs.writeFileSync(path.join(home,path.basename(x.path)),x.contents)
 fs.mkdirSync(path.join(home,'mode-heroes'));for(const name of fs.readdirSync(path.join(root,'renderer/mode-heroes')).filter(x=>x.endsWith('-preview.png')))fs.copyFileSync(path.join(root,'renderer/mode-heroes',name),path.join(home,'mode-heroes',name))
 const html='<!doctype html><meta charset=utf-8><link rel=stylesheet href=fixture.css><body style="--base:#13242d;--card:#1b303a;--line:#45606b;--muted:#9bb3bb;--ink:#f6fafc;--accent:#58f3cd;--tint:#133c3a;color:var(--ink);background:var(--base);font:15px Segoe UI"><button id=modeCatalogOpen>Modes</button><script src=fixture.js></script>'
 fs.writeFileSync(path.join(home,'index.html'),html)
 const w=new BrowserWindow({show:false,width:1180,height:840,useContentSize:true,webPreferences:{backgroundThrottling:false,contextIsolation:true,nodeIntegration:false,offscreen:true}});w.webContents.on('paint',()=>{})
 await w.loadFile(path.join(home,'index.html'));const q=s=>w.webContents.executeJavaScript(s,true)
 const wait=async(s,label)=>{for(let i=0;i<80;i++){if(await q(s))return;await delay(35)}throw Error('timeout '+label)}
 await wait('!!window.fixture','mount')
 await q('fixture.open()');await wait("document.querySelectorAll('.mc-card').length===30",'30 catalog cards')
 assert.equal(await q("document.querySelectorAll('.mc-hero-poster').length"),30)
 assert.equal(await q("document.querySelectorAll('.mc-card[data-kind=integrated]').length"),4)
 await wait("document.querySelectorAll('.mc-hero-playing').length>0",'real Lottie')
 let max=0;const observed=[]
 const inspect=id=>q("(()=>{const e=document.querySelector('[data-hero-id='+JSON.stringify("+JSON.stringify(id)+")+']');return e&&{active:e.classList.contains('mc-hero-playing'),poster:e.querySelector('img')?.naturalWidth,markup:e.querySelector('.mc-hero-stage svg')?.innerHTML||''}})()")
 for(const id of await q('fixture.ids')){
  await q("document.querySelector('.mc-card[data-mode='+CSS.escape("+JSON.stringify(id)+")+']').scrollIntoView({block:'center',behavior:'instant'})")
  await wait("document.querySelector('[data-hero-id='+JSON.stringify("+JSON.stringify(id)+")+']').classList.contains('mc-hero-playing')",'visible '+id)
  let a;for(let attempt=0;attempt<80;attempt++){a=await inspect(id);if(a?.active&&a.poster===512&&a.markup.length>300)break;await delay(35)}assert(a?.active&&a.poster===512&&a.markup.length>300,JSON.stringify({id,active:a?.active,poster:a?.poster,markup:a?.markup.length}))
  await delay(65);const b=await inspect(id);assert(b.markup!==a.markup,'actual changing SVG '+id)
  max=Math.max(max,await q("document.querySelectorAll('.mc-hero-stage').length"));assert(max<=6);observed.push(id)
 }
 assert.equal(observed.length,30)
 // Planned card details remains inert, and detail itself plays its own loop.
 await q("document.querySelector('.mc-card[data-mode=travel] .mc-card-select').click()")
 await wait("!document.querySelector('.mc-detail').hidden&&document.querySelector('.mc-detail [data-hero-id=travel]').classList.contains('mc-hero-playing')",'planned detail')
 assert.equal(await q('fixture.calls().length'),0)
 assert.equal(await q("document.querySelectorAll('.mc-hero-stage').length"),1)
 await q('fixture.close()');await delay(60);assert.equal(await q("document.querySelectorAll('.mc-hero-stage').length"),0)
 await q('fixture.setNeuro(false);fixture.open()');await wait("document.querySelectorAll('.mc-card').length===29",'internal filtered');assert.equal(await q("document.querySelectorAll('[data-hero-id=neurooffice]').length"),0)
 await q('fixture.close()');await w.webContents.debugger.attach('1.3');await w.webContents.debugger.sendCommand('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]})
 await q('fixture.open()');await wait("document.querySelectorAll('.mc-card').length===29&&document.querySelector('.mc-hero-poster-ready')",'reduced static poster');await delay(180)
 assert.equal(await q("document.querySelectorAll('.mc-hero-stage').length"),0)
 await q("document.querySelector('.mc-card[data-mode=game] .mc-card-select').click()");await wait('fixture.calls().length===1','real integrated action');assert.deepEqual(await q('fixture.calls()'),['game'])
 await w.webContents.debugger.sendCommand('Emulation.setEmulatedMedia',{features:[]})
 w.setContentSize(390,640);await q('fixture.switchProfile("second");fixture.open()');await wait("document.querySelectorAll('.mc-card').length===29",'narrow profile');await wait("document.querySelectorAll('.mc-hero-playing').length>0",'narrow animations')
 const geo=await q("(()=>{const b=document.querySelector('.mc-body');return {width:b.clientWidth,scroll:b.scrollWidth}})()")
 assert(geo.scroll<=geo.width+1,JSON.stringify(geo));await q('fixture.close()');assert.equal(await q("document.querySelectorAll('.mc-hero-stage').length"),0)
 assert.equal(blocked,0,'no external resource calls')
 console.log(JSON.stringify({pass:true,allHeroLoops:observed.length,maxConcurrent:max,staticReducedMotion:true,plannedInert:true,internalHidden:true,narrow:geo,external:blocked}))
 w.destroy();app.exit(0)
}).catch(e=>{console.error(e.stack||e);app.exit(1)})
setTimeout(()=>{console.error('timeout');app.exit(2)},70000).unref()
