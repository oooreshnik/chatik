'use strict'
const {app,BrowserWindow,session}=require('electron'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict')
const temp=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'chatik-mode-catalog-')),root=path.resolve(__dirname,'..')
app.setPath('userData',temp)
app.commandLine.appendSwitch('disable-gpu');app.commandLine.appendSwitch('disable-background-networking')
const source=`
import {mountModeCatalog} from './renderer/mode-catalog-ui.mjs'
import './renderer/mode-catalog-ui.css'
import data from './main/mode-catalog.js'
let profile='primary',neuroofficeEnabled=false,allowed=true,current='code',calls=[],changes=[]
const select=document.querySelector('#ndWorkMode')
function mount(){return mountModeCatalog({button:document.querySelector('#modeCatalogOpen'),getCatalog:()=>data.publicCatalog({neuroofficeEnabled}),getCurrent:()=>current,profileId:()=>profile,allowed:()=>allowed,notify:()=>{},onSelect:(id,descriptor)=>{
 calls.push(id)
 if(!['code','game','slides','neurooffice'].includes(id)||descriptor?.kind!=='integrated'||descriptor?.selectable!==true||id==='neurooffice'&&!neuroofficeEnabled||!allowed||select.disabled||![...select.options].some(o=>o.value===id&&!o.disabled))return false
 if(select.value===id)return true
 select.value=id;select.dispatchEvent(new Event('change',{bubbles:true}));return true
}})}
let catalog=mount()
select.addEventListener('change',()=>{changes.push(select.value);current=select.value})
window.fixture={calls:()=>calls,changes:()=>changes,neuro(v){neuroofficeEnabled=v;catalog.clear();catalog=mount()},lock(){allowed=false;catalog.clear();catalog=mount()},switchProfile(v){profile=v;catalog.clear();catalog=mount()},open:()=>catalog.open(),close:()=>catalog.close(),disabled(v){select.disabled=v}}
`
const build=require('esbuild').buildSync({stdin:{resolveDir:root,contents:source},bundle:true,write:false,outfile:'fixture.js'})
for(const f of build.outputFiles)fs.writeFileSync(path.join(temp,path.basename(f.path)),f.contents)
fs.writeFileSync(path.join(temp,'index.html'),'<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="fixture.css"><button id="modeCatalogOpen">Modes</button><select id="ndWorkMode"><option value="code">Code</option><option value="game">Games</option><option value="slides">Slides</option><option value="neurooffice">NeuroOffice</option></select><script src="fixture.js"></script>')
app.whenReady().then(async()=>{
 session.defaultSession.setPermissionRequestHandler((_w,_p,cb)=>cb(false));session.defaultSession.webRequest.onBeforeRequest((d,cb)=>cb({cancel:!d.url.startsWith('file:')&&!d.url.startsWith('data:')}))
 const w=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false,contextIsolation:true,nodeIntegration:false}})
 await w.loadFile(path.join(temp,'index.html'));const q=async s=>{try{return await w.webContents.executeJavaScript(s,true)}catch(e){throw Error(s+' · '+e.message)}}
 const wait=async s=>{for(let i=0;i<80;i++){if(await q(s))return;await new Promise(r=>setTimeout(r,25))}throw Error('fixture wait timeout: '+s)}
 await wait('!!window.fixture')
 await q("document.querySelector('#modeCatalogOpen').click()")
 await wait("document.querySelectorAll('.mc-card').length===29")
 assert.equal(await q("document.querySelectorAll('.mc-card[data-kind=integrated]').length"),3)
 const planned=await q("[...document.querySelectorAll('.mc-card[data-kind=planned]')].map(e=>e.dataset.mode)")
 assert.equal(planned.length,26)
 for(const id of planned){
  await q("document.querySelector('.mc-card[data-mode='+CSS.escape("+JSON.stringify(id)+")+'] .mc-card-select').click()")
  await wait("!document.querySelector('.mc-detail').hidden")
  assert.equal(await q("fixture.calls().length"),0)
  await q("document.querySelector('.mc-detail .mc-back').click()")
  await wait("document.querySelectorAll('.mc-card').length===29")
 }
 await q("document.querySelector('.mc-card[data-mode=game] .mc-card-select').click()")
 await wait("fixture.changes().length===1")
 assert.deepEqual(await q("fixture.changes()"),['game']);assert.equal(await q("document.querySelector('.mc-page').open"),false)
 await q("fixture.neuro(true);fixture.open()")
 await wait("document.querySelectorAll('.mc-card').length===30")
 assert.equal(await q("document.querySelectorAll('.mc-card[data-kind=integrated]').length"),4)
 await q("document.querySelector('.mc-card[data-mode=neurooffice] .mc-card-select').click()")
 await wait("fixture.changes().length===2")
 assert.deepEqual(await q("fixture.changes()"),['game','neurooffice'])
 await q("fixture.disabled(true);fixture.open()")
 await wait("document.querySelectorAll('.mc-card').length===30")
 await q("document.querySelector('.mc-card[data-mode=slides] .mc-card-select').click()")
 await wait("fixture.calls().length===3")
 assert.equal(await q("fixture.changes().length"),2)
 await q("fixture.lock();fixture.open()")
 assert.equal(await q("document.querySelector('.mc-page').open"),false)
 console.log('PASS mode catalog: all 26 future cards inert, actual integrated selector, internal flag, disabled guard, lock');w.destroy();app.exit(0)
}).catch(e=>{console.error(e.stack);app.exit(1)})
setTimeout(()=>app.exit(2),30000).unref()
