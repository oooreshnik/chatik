'use strict'
const {app,BrowserWindow,session}=require('electron'),assert=require('node:assert/strict'),fs=require('fs'),path=require('path'),os=require('os')
const root=path.resolve(__dirname,'..'),home=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'chatik-mode-router-'))
app.setPath('userData',home);app.commandLine.appendSwitch('disable-gpu');app.commandLine.appendSwitch('disable-background-networking')
const src=`import {mountModeRouter} from './renderer/mode-router.mjs'
let mode='code',profile='p1',allowed=true,calls=[],catalog=0
window.router=mountModeRouter({prompt:document.querySelector('#prompt'),allowed:()=>allowed,getMode:()=>mode,getNeurooffice:()=>false,scope:()=>({profile}),select:async(id,args)=>{calls.push({id,args});mode=id;return true},openCatalog:()=>catalog++})
window.fixture={calls:()=>calls,catalog:()=>catalog,mode:v=>mode=v,lock:()=>{allowed=false;router.refresh()},switchProfile:()=>{profile='p2';router.clear()}}
`
const build=require('esbuild').buildSync({stdin:{resolveDir:root,contents:src},bundle:true,write:false,outfile:'fixture.js'})
for(const f of build.outputFiles)fs.writeFileSync(path.join(home,path.basename(f.path)),f.contents)
fs.writeFileSync(path.join(home,'index.html'),'<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="fixture.css"><textarea id="prompt"></textarea><script src="fixture.js"></script>')
let win
const delay=ms=>new Promise(r=>setTimeout(r,ms))
app.whenReady().then(async()=>{
 session.defaultSession.webRequest.onBeforeRequest((d,cb)=>cb({cancel:!d.url.startsWith('file:')&&!d.url.startsWith('data:')}))
 win=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false,contextIsolation:true,nodeIntegration:false}})
 await win.loadFile(path.join(home,'index.html'));const q=s=>win.webContents.executeJavaScript(s)
 const change=async text=>{await q('document.querySelector("#prompt").value='+JSON.stringify(text)+';document.querySelector("#prompt").dispatchEvent(new Event("input",{bubbles:true}))');await delay(200)}
 await change('Создай игру в Godot')
 assert.equal(await q('document.querySelector(".mode-router-hint").hidden'),false);assert.equal(await q('fixture.calls().length'),0)
 await q('document.querySelector(".mode-router-hint button:first-of-type").click()');await delay(100)
 const calls=await q('fixture.calls()');assert.equal(calls.length,1);assert.equal(calls[0].id,'game');assert.equal(calls[0].args.draft,'Создай игру в Godot')
 await change('Спланируй поездку на Байкал');assert.equal(await q('document.querySelector(".mode-router-hint").dataset.state'),'planned')
 await q('document.querySelector(".mode-router-hint button:first-of-type").click()');assert.equal(await q('fixture.catalog()'),1);assert.equal(await q('fixture.calls().length'),1)
 await q('fixture.mode("code")');await change('Создай игру и сделай презентацию');assert.equal(await q('document.querySelector(".mode-router-hint").hidden'),true)
 await change('Сделай презентацию');await q('fixture.switchProfile()');assert.equal(await q('document.querySelector(".mode-router-hint").hidden'),true)
 await q('fixture.lock()');await change('Создай игру');assert.equal(await q('document.querySelector(".mode-router-hint").hidden'),true)
 console.log('PASS actual mode router renderer: no auto-selection, exact user click, planned info, ambiguous/no-scope/locked guards');win.destroy();app.exit(0)
}).catch(e=>{console.error(e.stack);try{win?.destroy()}catch{}app.exit(1)})
setTimeout(()=>app.exit(2),30000).unref()
