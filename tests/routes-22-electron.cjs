'use strict'
// Two independent Electron processes, real gate and command center. No Internet.
// The test adapter carries only generated fixture messages to in-memory SQLite.
const {app,BrowserWindow,session,safeStorage,ipcMain}=require('electron')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict')
const {spawn}=require('node:child_process'),{createInterface}=require('node:readline')
const wp=require('../main/working-profiles'),route=require('../main/route')
const id=wp.parseProfile(process.argv),secondary=id!=='primary',root=path.resolve(__dirname,'..')
const temp=fs.realpathSync.native(os.tmpdir())
const phase=process.env.CHATIK_QA_ROUTE
const synthetic=['before','after','strict'].includes(phase)
const primary={ok:true,license:{plan:'pro',expires_at:'2035-01-01'},profile:{country_name:'Германия'},proxy:{type:'http',host:'proxy-1.invalid',port:1234}}
const slots=synthetic&&!secondary?require('./fixture-routes-22.cjs')(primary,'DE'):null
let assigned
const home=secondary?fs.realpathSync.native(process.env.CHATIK_ROUTE_FIXTURE):fs.mkdtempSync(path.join(temp,'chatik22-routes-'))
assert(path.dirname(home)===temp&&path.basename(home).startsWith('chatik22-routes-'))
const registry=wp.registry(home,{launch}),folder=registry.profileDir(id,{create:true})
const fixture=path.join(home,'ui'),sd=path.join(folder,'fixture-session')
fs.mkdirSync(sd,{recursive:true});app.setPath('userData',folder);app.setPath('sessionData',sd)
app.commandLine.appendSwitch('disable-background-networking');app.commandLine.appendSwitch('disable-gpu')
if(!app.requestSingleInstanceLock()){app.exit(3);return}
let release=registry.begin(id),bridge,child,childExit,window,done=false,badRegion=false,offerFailure=false
const waiting=[],wait=ms=>new Promise(r=>setTimeout(r,ms))
function finish(code,error){
 if(done)return
 done=true
 if(error)console.error(error)
 bridge?.stdin.end()
 if(child&&child.exitCode===null)child.kill()
 release()
 app.exit(code)
}
function launch(profile){
 assert(!secondary)
 child=spawn(process.execPath,[__filename,'--chatik-profile='+profile],{
  env:{...wp.launchEnv(process.env),CHATIK_ROUTE_FIXTURE:home,CHATIK_QA_ROUTE:phase||''},windowsHide:true,stdio:['ignore','inherit','inherit','ipc']})
 child.on('message',async msg=>child.send(await query(msg)))
 childExit=new Promise(resolve=>child.once('exit',resolve))
 return child
}
function query(payload){
 if(slots){
  if(payload.key!=='fixture-pro')return {ok:false,message:'Ключ не найден'}
  if(payload.route_action==='validate')return payload.profile_id==='primary'?primary:assigned
  return slots.routeRequest({action:payload.route_action,profileId:payload.profile_id,primaryId:payload.primary_id,routeId:payload.route_id}).then(r=>{
   const result={...r,proxy:{...r.proxy,host:'proxy-2.invalid'}}
   if(payload.route_action==='bind')assigned=result
   return result
  })
 }
 return new Promise(resolve=>{
  waiting.push(resolve)
  if(secondary)process.send(payload)
  else bridge.stdin.write(JSON.stringify(payload)+'\n')
 })
}
if(secondary){
 process.on('message',msg=>waiting.shift()(msg))
}else{
 if(!slots){
 bridge=spawn('python',['-B',path.join(root,'server-routes-22','test_routes.py'),'--bridge'],{windowsHide:true,stdio:['pipe','pipe','inherit']})
 createInterface({input:bridge.stdout}).on('line',line=>waiting.shift()(JSON.parse(line)))
 bridge.on('exit',code=>{if(code!==0)finish(1,Error('Backend fixture failed'))})
 }
 const source=String.raw`
 import {gate} from './gate.mjs'
 import {mountDispatcher} from './renderer/command-dispatcher.mjs'
 import {workingProfilesUI} from './renderer/working-profiles.mjs'
 import './renderer/command-dispatcher.css'
 import './renderer/command-timeline.css'
 gate(async state=>{
  window.sessionView=state
  const host=document.createElement('main');document.querySelector('.layout').replaceChildren(host)
  const {workingProfiles:call,proOnboarding:onboarding}=window.nest
  const notify=msg=>window.lastNotice=msg
  const panel=workingProfilesUI({call,onboarding,notify,error:String})
  const ctl=mountDispatcher({host,notify,allowed:()=>true,profileId:()=>window.nest.profileId,
    profiles:()=>call('list',{}),openProfile:id=>call('open',{id}),createProfile:panel.create,
    call:async op=>op==='command-center:control-targets'?[]:op==='command-center:control-config'?{enabled:false}:{rows:[]}})
  ctl.activate()
 })`
 fs.mkdirSync(fixture)
 const bundle=require('esbuild').buildSync({stdin:{contents:source,resolveDir:root,loader:'js'},bundle:true,write:false,outfile:path.join(fixture,'app.js'),target:'chrome128',loader:{'.woff2':'dataurl'}})
 for(const f of bundle.outputFiles)fs.writeFileSync(f.path,f.contents)
 for(const name of fs.readdirSync(path.join(root,'renderer')).filter(s=>s==='index.html'||s==='bird.svg'||s.endsWith('.css')&&s!=='app.css')){
  fs.copyFileSync(path.join(root,'renderer',name),path.join(fixture,name))
 }
}
const preload=path.join(folder,'preload.cjs')
fs.writeFileSync(preload,`const {contextBridge,ipcRenderer}=require('electron');contextBridge.exposeInMainWorld('nest',{
 profileId:${JSON.stringify(id)},appInfo:()=>Promise.resolve({hwid:'fixture',backendUrl:'fixture'}),getSettings:()=>ipcRenderer.invoke('fixture:settings'),
 validateLicense:key=>ipcRenderer.invoke('setup:license',key),proOnboarding:(op,args)=>ipcRenderer.invoke('setup:pro-onboarding',op,args),
 workingProfiles:(op,args)=>ipcRenderer.invoke('working-profiles:call',op,args),workspace:()=>ipcRenderer.invoke('setup:local')})`)
const settingsFile=path.join(folder,'fixture.bin')
const enc=s=>safeStorage.encryptString(s).toString('base64'),dec=s=>safeStorage.decryptString(Buffer.from(s,'base64'))
const load=()=>fs.existsSync(settingsFile)?JSON.parse(dec(fs.readFileSync(settingsFile,'utf8'))):{}
const save=settings=>fs.writeFileSync(settingsFile,enc(JSON.stringify(settings)))
let direct=0,via=0
async function adapter(url,opts){
 assert.equal(url,'https://license.invalid/v1/license/validate')
 const msg=JSON.parse(opts.body)
 if(offerFailure&&msg.route_action==='offer')return {text:async()=>JSON.stringify({ok:false,error:'NO_SECOND'})}
 const result=await query(msg)
 return {text:async()=>JSON.stringify(result)}
}
const endpoint='https://license.invalid/v1/license/validate'
const validate=route.licensing({endpoint,load,save,enc,dec,deferSave:true,profileId:id,binding:registry.get(id).routeBinding,
 direct:(...args)=>{direct++;return adapter(...args)},
 request:(proxy,...args)=>{via++;assert.equal(proxy.host,secondary?'proxy-2.invalid':'proxy-1.invalid');return adapter(...args)}})
const verify=async proxy=>require('../main/proxy-connection-check').probeProxy(proxy,{includeAddress:true,request:async p=>{
 const second=p.host==='proxy-2.invalid'
 return {status:200,text:async()=>JSON.stringify({ip:second?'192.0.2.2':'192.0.2.1',country:(second||phase==='after')&&badRegion?'NL':'DE'})}
}})
const setup=require('../main/setup')({validate:key=>validate(key,'desktop'),loadSettings:load,saveSettings:save,secondaryProfile:secondary,
 profileActive:()=>registry.secondaryActive(id),authorize:e=>e.sender===window.webContents&&e.senderFrame===window.webContents.mainFrame,
 proOnboarding:{regionAdvisory:phase==='after',profileId:id,verify,getName:()=>registry.get(id).name,inspectEnvironment:()=>({version:1,providers:[{id:'codex',integration:'supported',checks:[{id:'codex',state:'detected'}]}]}),
  rename:(name,identity)=>registry.handle('identity:update',{id,name,identity},id,()=>!secondary),
  routeRequest:cmd=>validate(load().licenseKey,'desktop',undefined,cmd),
  createProfile:data=>registry.handle('create',data,id,setup.isPro)}})
ipcMain.handle('fixture:settings',()=>({hasLicenseKey:!!load().licenseKey,backendUrl:'fixture'}))
setup.guard('working-profiles:call',(_,op,args)=>{assert(['list','open'].includes(op));return registry.handle(op,args,id,setup.isPro)})
app.whenReady().then(async()=>{
 session.defaultSession.webRequest.onBeforeRequest((d,cb)=>cb({cancel:!d.url.startsWith('file:')&&!d.url.startsWith('data:')}))
 window=new BrowserWindow({show:false,width:1050,height:800,webPreferences:{preload,sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}})
 const js=s=>window.webContents.executeJavaScript(s)
 const snapshot=async stage=>{
  const dir=path.join(root,'qa','routes24',stage)
  fs.mkdirSync(dir,{recursive:true})
  const sizes=window.getContentSize()
  for(const w of [1280,360]){
   window.setContentSize(w,800)
   await wait(300)
   fs.writeFileSync(path.join(dir,w+'.png'),(await window.webContents.capturePage()).toPNG())
  }
  window.setContentSize(...sizes)
 }
 const until=async expression=>{
  for(let n=0;n<240;n++){if(await js(expression))return;await wait(60)}
  throw Error('Timed out '+expression+' '+await js('JSON.stringify([window.lastNotice,document.querySelector("#notice").textContent,document.querySelector(".pw-message")?.textContent])'))
 }
 const click=s=>js('document.querySelector('+JSON.stringify(s)+').click()')
 const press=text=>js('[...document.querySelectorAll(".ccd button")].find(x=>x.textContent.includes('+JSON.stringify(text)+')&&!x.disabled).click()')
 const input=(s,v)=>js('(()=>{const e=document.querySelector('+JSON.stringify(s)+');e.value='+JSON.stringify(v)+';e.dispatchEvent(new Event("input",{bubbles:true}))})()')
 const activate=async key=>{
  await until('!document.querySelector("#gate").inert&&!document.querySelector("#activateKey").disabled')
  await input('#activation',key);await click('#activateKey')
 }
 const ready='!!window.sessionView&&!document.querySelector(".layout").hidden&&!document.querySelector(".layout").inert'
 const boot=()=>window.loadFile(path.join(fixture,'index.html'))
 await boot()
 if(secondary){
  assert.deepEqual(load(),{})
  await activate('wrong-key');await until('document.querySelector("#notice").textContent.includes("Ключ не найден")')
  assert.deepEqual(load(),{})
  badRegion=true;await activate('fixture-pro')
  if(phase!=='after'){
   await until('document.querySelector("#notice").textContent.includes("DE, проверка показала NL")')
   assert.deepEqual(load(),{});assert.equal(setup.isAuthorized(),false)
   badRegion=false;await activate('fixture-pro')
  }
  await until(ready)
  assert(setup.isAuthorized())
  const expected=registry.get(id).routeBinding
  assert.deepEqual(load().assignedRoute,expected);assert.equal(setup.proxy().host,'proxy-2.invalid')
  await boot();await until(ready);assert.equal(via,1)
  await js('window.nest.validateLicense("fixture-pro").then(r=>r.ok&&window.nest.workspace())')
  assert.equal(via,2);assert.equal(direct,phase==='after'?2:3);assert.deepEqual(load().assignedRoute,expected)
  assert.equal(setup.proxy().host,'proxy-2.invalid');assert.equal(registry.list(id).filter(x=>x.running).length,2)
  assert(!/internal-secret|proxy-[12]/.test(await js('JSON.stringify(window.sessionView)')))
  console.log('PASS independent Electron child, wrong key, region mismatch, same key, reload and explicit reactivation on slot 2')
  return finish(0)
 }
 await activate('fixture-pro')
 const wizard='!!document.querySelector(".pro-welcome[open]")'
 async function steps(name){
  await until(wizard);await input('#pw-name',name)
  await click('.po-provider-choice[data-provider=codex]');await click('.pa-choice[data-kind=mascot][data-value=spark]')
  await click('#pw-next');await click('#pw-next')
 }
 async function confirm(number){
  await until('!!document.querySelector("#pw-routes input:checked")')
  assert((await js('document.querySelector("#pw-routes").textContent')).includes('Маршрут '+number))
  if(phase==='after')badRegion=true
  await click('#pw-next')
  if(phase==='after'){
   await until('document.querySelector(".pw-check").dataset.connection==="warning"')
   assert(await js('document.querySelector("#pw-check-info").textContent.includes("Нидерланды")&&!document.querySelector("#pw-confirm").disabled'))
   await snapshot(number===2?'after':'primary')
  }else if(number===2){
   badRegion=true;await click('#pw-verify')
   await until('document.querySelector(".pw-check").dataset.connection==="error"')
   assert(await js('document.querySelector("#pw-check-info").textContent.includes("Нидерланды")&&document.querySelector("#pw-confirm").disabled'))
   if(process.env.CHATIK_QA_ROUTE==='before')await snapshot('before')
   badRegion=false
  }
  if(phase!=='after')await click('#pw-verify')
  await until('!document.querySelector("#pw-confirm").disabled')
  await click('#pw-confirm');await click('#pw-next');await until('!document.querySelector(".pro-welcome")')
 }
 await steps('Primary fixture');await confirm(1);await until(ready)
 const initial=load()
 assert.equal(setup.proxy().host,'proxy-1.invalid')
 await until('[...document.querySelectorAll(".ccd button")].some(b=>!b.disabled&&b.textContent.includes("Создать профиль"))')
 await press('Создать профиль');await steps('Canceled')
 await until('!!document.querySelector("#pw-routes input:checked")')
 await click('.pw-close');await until('!document.querySelector(".pro-welcome")')
 assert.equal(registry.list(id).length,1);assert.deepEqual(load(),initial)
 offerFailure=true
 await press('Создать профиль');await steps('Second fixture')
 await until('!document.querySelector("#pw-retry").hidden')
 assert(await js('!document.querySelector("#pw-routes input")&&document.querySelector("#pw-next").disabled'))
 offerFailure=false;await click('#pw-retry');await confirm(2)
 assert.equal(registry.list(id).length,2);assert.deepEqual(load(),initial)
 const second=registry.get(registry.list(id)[1].id)
 assert(!JSON.stringify(registry.list(id)).includes(second.routeBinding.id))
 assert.equal(second.name,'Second fixture');assert.equal(second.desiredProvider,'codex')
 assert.notEqual(second.routeBinding.id,initial.assignedRoute.id)
 assert(!/fixture-pro|internal-secret|proxy-[12]/i.test(fs.readFileSync(path.join(home,'working-profiles-v1.json'),'utf8')))
 await until('document.querySelectorAll(".ccd-profile-card").length===2')
 await press('Открыть профиль')
 for(let n=0;n<50&&!childExit;n++)await wait(50)
 assert(childExit);assert.equal(await childExit,0)
 assert.equal(setup.proxy().host,'proxy-1.invalid');assert.deepEqual(load(),initial);assert.equal(direct,1)
 assert.equal(registry.get('primary').name,'Primary fixture');assert(setup.isAuthorized())
 console.log('PASS first wizard, cancel, unavailable and retry, independent bind, two windows and unchanged primary, country handling:',phase==='after'?'automatic, advisory':'strict, retry')
 finish(0)
}).catch(e=>finish(1,e))
setTimeout(()=>finish(2,Error('Fixture timed out')),90000).unref()
