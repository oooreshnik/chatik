'use strict'
// Independent UI + engine fixture. Main workspace integration still must be
// exercised separately; no provider, real user profile or media are involved.
const {app,BrowserWindow,ipcMain}=require('electron'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {createWorkflow}=require('../main/workflow-engine')
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'workflow-ui-'))
app.setPath('userData',dir);app.commandLine.appendSwitch('disable-gpu')
const H=x=>x.repeat(64),profile='fixture',root='C:/fixture/project'
let store=null,win,turns=[],files=new Map()
const engine=createWorkflow({profile,read:()=>store,write:s=>store=structuredClone(s),now:()=>1,
 snapshot:async()=>({root,identity:H('a'),checkedAt:1}),scope:r=>({...r,root,projectActive:true,projectSelected:true,chatAvailable:true,authorized:true,busy:false,stamp:H('b')}),
 verifyArtifact:(r,p)=>files.get(p),dispatch:async r=>{
  turns.push(r);r.onStarted()
  if(r.chatId==='a')files.set('draft.txt',{path:'draft.txt',sha256:H('c'),bytes:3})
  return {profile,projectId:'prj',chatId:r.chatId,turnId:r.turnId,status:'completed',verified:true,summary:'Fixture result',artifacts:r.chatId==='a'?['draft.txt']:[]}
 },emit:e=>win?.webContents.send('workflow-fixture-event',e)})
ipcMain.handle('workflow-fixture',(_,op,v)=>engine.handle(op,v))
app.whenReady().then(async()=>{
 const script="import '../renderer/workflow-panel.css';import {mountWorkflow} from '../renderer/workflow-panel.mjs';window.approve=false;window.errors=[];mountWorkflow({container:document.querySelector('main'),call:(...a)=>window.bridge.call(...a),subscribe:fn=>{window.bridge.on(fn);return ()=>{}},context:()=>({profile:'fixture',profileName:'Fixture',projectId:'prj',projects:[{id:'prj',name:'Project'}],chats:[{id:'a',title:'Scenario',projectId:'prj',access:'write'},{id:'b',title:'Review',projectId:'prj',access:'read'}],agents:[{id:'codex',label:'Codex',models:[{id:'test',label:'Test',efforts:['low']}]}],agent:'codex',model:'test',effort:'low'}),notify:x=>errors.push(x),decide:async()=>approve});"
 const output=require('esbuild').buildSync({stdin:{resolveDir:__dirname,contents:script},bundle:true,write:false,outfile:'fixture.js'})
 for(const x of output.outputFiles)fs.writeFileSync(path.join(dir,path.basename(x.path)),x.contents)
 fs.writeFileSync(path.join(dir,'preload.cjs'),"const {contextBridge,ipcRenderer}=require('electron');contextBridge.exposeInMainWorld('bridge',{call:(...a)=>ipcRenderer.invoke('workflow-fixture',...a),on:f=>ipcRenderer.on('workflow-fixture-event',(_,e)=>f(e))});")
 fs.writeFileSync(path.join(dir,'fixture.html'),"<!doctype html><meta charset=utf-8><meta http-equiv='Content-Security-Policy' content=\"default-src 'self';style-src 'self' 'unsafe-inline'\"><link rel='stylesheet' href='fixture.css'><body style='background:#061f2b;color:#eff; font:15px system-ui'><main></main><script src='fixture.js'></script>")
 win=new BrowserWindow({show:false,width:1020,height:640,useContentSize:true,webPreferences:{contextIsolation:true,nodeIntegration:false,offscreen:true,backgroundThrottling:false,preload:path.join(dir,'preload.cjs')}})
 win.webContents.on('paint',()=>{})
 await win.loadFile(path.join(dir,'fixture.html'))
 const js=s=>win.webContents.executeJavaScript(s),wait=ms=>new Promise(r=>setTimeout(r,ms))
 const until=async s=>{for(let i=0;i<60;i++){if(await js(s))return;await wait(50)}throw Error('timeout '+s)}
 async function click(title){
  const hit=await js("(()=>{const n=[...document.querySelectorAll('button')].find(x=>x.textContent==="+JSON.stringify(title)+");if(!n||n.disabled)return null;n.scrollIntoView({block:'center'});const r=n.getBoundingClientRect(),x=Math.round(r.x+r.width/2),y=Math.round(r.y+r.height/2);return n.contains(document.elementFromPoint(x,y))?{x,y}:null})()")
  assert.ok(hit,'visible button '+title)
  for(const type of ['mouseMove','mouseDown','mouseUp'])win.webContents.sendInputEvent({type,...hit,button:'left',clickCount:1})
  await wait(100)
 }
 await until("document.body.innerText.includes('Нет цепочек')")
 await click('+ Новая цепочка')
 await js("document.querySelector('.wf-forms input').value='Fixture';const text=document.querySelectorAll('.wf-forms textarea');text[0].value='Scenario prompt';text[1].value='draft.txt';text[1].dispatchEvent(new Event('input',{bubbles:true}));text[2].value='Review prompt';const second=document.querySelectorAll('.wf-stage')[1];second.querySelector('select[multiple]').options[0].selected=true;true")
 await click('Сохранить неизменяемый план')
 await until("document.body.innerText.includes('Черновик')");assert.equal(turns.length,0)
 await click('Запустить цепочку');assert.equal(turns.length,0)
 await js('approve=true')
 await click('Запустить цепочку')
 await until("document.body.innerText.includes('Все этапы подтверждены')")
 assert.equal(turns.length,2);assert.match(turns[1].prompt,/draft\.txt/);assert.equal(await js('errors.length'),0)
 await wait(150);const image=await win.webContents.capturePage();fs.writeFileSync(path.join(__dirname,'..','qa','workflow-ui-mock.png'),image.toPNG())
 console.log('workflow-ui fixture: actual visible clicks, explicit consent denial/approval, two genuine mock results + artifact handoff passed')
 win.destroy();app.exit(0)
}).catch(e=>{console.error(e);app.exit(1)})
