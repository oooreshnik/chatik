'use strict'
// Build tests/manual-routes-25-ui.mjs with esbuild --bundle --outfile=qa/routes25/wizard.js
// Run with electron tests/manual-routes-25-electron.cjs. Offline IPC + real per-profile registry.
const {app,session,ipcMain,BrowserWindow}=require('electron')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict')
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'chatik-manual25-')),out=path.resolve(__dirname,'../qa/routes25')
app.setPath('userData',temp)
app.commandLine.appendSwitch('disable-background-networking')
app.commandLine.appendSwitch('disable-gpu')
app.commandLine.appendSwitch('force-device-scale-factor','1')
// CHECK_ASAR=1 tests the packaged registry, route transport and wizard logic.
// The renderer remains the standalone bundle prepared above.
const packed=process.env.CHECK_ASAR==='1',pkg=require('../package.json')
const base=packed?path.resolve(__dirname,'..',pkg.build.directories.output,'win-unpacked/resources/app.asar'):path.resolve(__dirname,'..')
assert.equal(require(path.join(base,'package.json')).version,pkg.version)
const main=name=>require(path.join(base,'main',name))
const registry=main('working-profiles').registry(temp)
const f=require('./manual-routes-25-fixture.cjs')({registry,main}),ctl=f.wizard()
const preload=path.join(temp,'preload.cjs')
fs.writeFileSync(preload,"const {contextBridge,ipcRenderer}=require('electron');contextBridge.exposeInMainWorld('testWizard',(op,args)=>ipcRenderer.invoke('test:onboard',op,args))")
for(const name of ['wizard.js','wizard.css'])fs.copyFileSync(path.join(out,name),path.join(temp,name))
fs.writeFileSync(path.join(temp,'index.html'),'<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="wizard.css"><style>body{background:#121c20;color:#eee;font:14px system-ui;--ink:#eef;--line:#455;--card:#182427;--muted:#aab;--accent:#5cc}[hidden]{display:none!important}</style><script src="wizard.js" defer></script>')
ipcMain.handle('test:onboard',(_,op,args)=>ctl.handle(op,args))
app.whenReady().then(async()=>{
 session.defaultSession.webRequest.onBeforeRequest((d,cb)=>cb({cancel:!d.url.startsWith('file:')&&!d.url.startsWith('data:')}))
 const w=new BrowserWindow({show:false,width:1280,height:820,useContentSize:true,webPreferences:{preload,sandbox:true,nodeIntegration:false,contextIsolation:true,backgroundThrottling:false}})
 const q=s=>w.webContents.executeJavaScript(s,true),wait=ms=>new Promise(r=>setTimeout(r,ms))
 const until=async expr=>{for(let i=0;i<140;i++){if(await q(expr))return;await wait(30)}throw Error('Timeout '+expr)}
 const click=async selector=>{
  const s=JSON.stringify(selector)
  await until('!!document.querySelector('+s+')&&!document.querySelector('+s+').disabled')
  await q('document.querySelector('+s+').click()')
 }
 const snap=async label=>{
  for(const width of [1280,360]){
   w.setContentSize(width,820)
   await wait(250)
   assert(await q('document.querySelector(".pro-welcome").scrollWidth<=document.querySelector(".pro-welcome").clientWidth+1'))
   const image=await w.webContents.capturePage()
   assert(!image.isEmpty());fs.writeFileSync(path.join(out,(packed?'asar-':'')+label+'-'+width+'.png'),image.toPNG())
  }
  w.setContentSize(1280,820)
 }
 await w.loadFile(path.join(temp,'index.html'))
 await until('!!document.querySelector(".pro-welcome[open]")')
 await q('document.querySelector("#pw-name").value="Второй профиль"')
 await click('.po-provider-choice[data-provider=codex]')
 await click('#pw-next');await click('#pw-next')
 await until('document.querySelectorAll(".pw-choice").length===4')
 assert(await q('document.querySelector("#pw-next").disabled'))
 await click('.pw-choice:first-child input')
 await snap('list')
 f.busy=true;await click('#pw-next')
 await until('document.querySelector(".pw-message").textContent.includes("занят")')
 f.busy=false;await click('#pw-retry');await click('.pw-choice:first-child input')
 await click('#pw-next');await until('!document.querySelector("#pw-confirm").disabled')
 await click('#pw-back');await click('.pw-choice:nth-child(2) input')
 await click('#pw-next');await until('!document.querySelector("#pw-confirm").disabled')
 assert(await q('document.querySelector("#pw-summary").textContent.includes("Амстердам")&&document.querySelector(".pw-check").dataset.connection==="warning"'))
 await snap('warning')
 await click('#pw-confirm');await click('#pw-next');await until('window.completed===true')
 const profiles=registry.list('primary')
 assert.equal(profiles.length,2);assert.equal(registry.get(profiles[1].id).routeBinding.candidateId,f.rows[1].id)
 assert.equal(registry.get(profiles[1].id).desiredProvider,'codex')
 assert.equal(f.calls.filter(x=>x.route_action==='bind').length,1)
 console.log('PASS Electron real wizard, synthetic license, manual list, busy, retry, reselection, warning, commit and registry')
 w.destroy();app.exit(0)
}).catch(e=>{console.error(e.stack);app.exit(1)})
setTimeout(()=>app.exit(2),30000).unref()
