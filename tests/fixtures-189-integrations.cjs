'use strict'
// Existing app HTML shell, real renderer modules and real Electron IPC,
// controlled main-side fake profile. No real service or global profile.
const {app,BrowserWindow,ipcMain}=require('electron')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict')
const root=path.resolve(__dirname,'..'),temp=fs.mkdtempSync(path.join(os.tmpdir(),'chatik-189-integrations-'))
app.setPath('userData',temp)
app.commandLine.appendSwitch('disable-background-networking')
app.commandLine.appendSwitch('disable-gpu')
const catalog=require('../main/integrations-catalog')
const ego=require('../main/ego-diagnostics')
const {SkillsLibrary}=require('../main/skills-library')
const settings=ego.preference({},true),profile=path.join(temp,'fake-profile')
const skillView=new SkillsLibrary(profile).view(root)
const fakeGitHub={eligible:true,bound:true}
const view=()=>catalog.catalog({skillsView:skillView,github:fakeGitHub,ego:ego.diagnostic({settings,home:temp,platform:'win32',stat:()=>({isFile:()=>true})})})
const invoked=[]
ipcMain.handle('fixture:work',(_,op,args={})=>{
 invoked.push(op)
 const v=view()
 if(op==='integrations:state')return v
 if(op==='integrations:export')return catalog.exportOutline(args.roles,v)
 if(op==='integrations:import')return catalog.validate(args.text,v)
 throw Error('Forbidden fixture operation')
})
fs.writeFileSync(path.join(temp,'fixture-preload.cjs'),"const {contextBridge,ipcRenderer}=require('electron');contextBridge.exposeInMainWorld('fixtureCall',(op,args)=>ipcRenderer.invoke('fixture:work',op,args))")
const jsSource=[
 "import {mountAmbience} from './renderer/ambience.mjs'",
 "import {mountIntegrationsPanel} from './renderer/integrations-panel.mjs'",
 "import './renderer/integrations-panel.css'",
 "const host=document.createElement('div');host.id='fixtureIntegrations';document.querySelector('#settingsModelsPane').append(host)",
 "const panel=mountIntegrationsPanel({host,call:window.fixtureCall})",
 "let dispatch;const amb=mountAmbience({api:{event:fn=>{dispatch=fn}}})",
 "document.querySelector('#startup').hidden=true;document.querySelector('#gate').hidden=true;document.querySelector('.layout').hidden=false;document.querySelector('.layout').inert=false",
 "window.fixture={refresh:()=>panel.refresh(),select:s=>amb.selectChat(s),state:()=>amb.state(),emit:e=>dispatch(e),destroy:()=>{panel.destroy();amb.dispose()}}"
].join('\n')
const built=require('esbuild').buildSync({stdin:{resolveDir:root,contents:jsSource},bundle:true,write:false,outfile:'fixture.js'})
for(const f of built.outputFiles)fs.writeFileSync(path.join(temp,path.basename(f.path)),f.contents)
for(const name of ['app.css','styles.css','work.css','finish.css','lab.css','chatik.css','bird.svg'])fs.copyFileSync(path.join(root,'renderer',name),path.join(temp,name))
const html=fs.readFileSync(path.join(root,'renderer/index.html'),'utf8').replace('<script src="app.js"></script>','<link rel="stylesheet" href="fixture.css"><script src="fixture.js"></script>')
assert(html.includes('fixture.js'))
fs.writeFileSync(path.join(temp,'index.html'),html)
const pause=ms=>new Promise(r=>setTimeout(r,ms))
app.whenReady().then(async()=>{
 const w=new BrowserWindow({show:false,width:1100,height:740,webPreferences:{preload:path.join(temp,'fixture-preload.cjs'),contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}})
 try{
  const js=(s)=>w.webContents.executeJavaScript(s,true)
  const until=async(s)=>{for(let i=0;i<80;i++){if(await js(s))return;await pause(40)}throw Error('timeout '+s)}
  await w.loadFile(path.join(temp,'index.html'))
  await until('!!window.fixture')
  await js('fixture.refresh()')
  const box="document.querySelector('#fixtureIntegrations')"
  assert.equal(await js(box+".querySelectorAll('option').length"),5)
  const rows=await js(box+".querySelector('.nd-integrations-list').innerText")
  assert(rows.includes('подключение отключено'));assert(rows.includes('Проект привязан'))
  assert(!rows.includes('активный сеанс.'+' активен'))
  assert.equal(view().integrations[1].enabled,false)
  assert.equal(ego.liveConfig(settings),null)
  await js(box+".querySelector('select').value='developer';"+box+".querySelector('.nd-integrations-actions button').click()")
  await until(box+".querySelector('textarea').value.includes('developer')")
  const json=await js(box+".querySelector('textarea').value")
  assert.deepEqual(catalog.validate(json,view()).steps,[{role:'developer'}])
  const bad=JSON.stringify({format:'chatik-workflow-outline',version:1,steps:[{role:'developer',command:'mock',secret:'mock-secret'}]})
  await js(box+".querySelector('textarea').value="+JSON.stringify(bad)+";"+box+".querySelector('textarea').dispatchEvent(new Event('input'));"+box+".querySelectorAll('button')[2].click()")
  await until(box+".querySelector('[role=status]').textContent.includes('Недопустимый')")
  const emit=(phase,turnId,chatId,root,status)=>js('fixture.emit('+JSON.stringify({kind:'agent-work',phase,turnId,chatId,root,status})+')')
  await js("fixture.select({root:'fixture-root',chatId:'one'})")
  await emit('start','t1','one','fixture-root','reading')
  await emit('start','t2','two','fixture-root','editing')
  await emit('start','t3','one','different-root','editing')
  assert.equal(await js('fixture.state().selected.state'),'reading')
  await emit('status','t2','two','fixture-root','approval')
  assert.equal(await js('fixture.state().selected.state'),'reading')
  await js("fixture.select({root:'fixture-root',chatId:'two'})")
  assert.equal(await js('fixture.state().selected.state'),'approval')
  await emit('end','t1','one','fixture-root','completed')
  assert.equal(await js('fixture.state().selected.state'),'approval')
  assert.equal(await js("getComputedStyle(document.querySelector('#code>.ambienceRaster')).pointerEvents"),'none')
  assert.deepEqual(invoked,['integrations:state','integrations:export','integrations:import'])
  assert(!fs.existsSync(profile),'fixture does not persist fake profile')
  await js('fixture.destroy()')
  console.log('fixtures-189-integrations: five actual built-in roles, renderer IPC, inert JSON rejection, scoped ambience, disabled Ego passed')
 }finally{w.destroy();app.quit()}
}).catch(e=>{console.error(e);app.exit(1)})
