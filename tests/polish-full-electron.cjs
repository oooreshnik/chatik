'use strict'
// Full main/preload/compiled renderer polish smoke, synthetic userData/provider only.
const {app,session}=require('electron'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const repo=path.resolve(__dirname,'..'),manifest=require('../package.json')
const packed=process.env.CHECK_ASAR==='1',base=packed?path.join(repo,manifest.build.directories.output,'win-unpacked','resources','app.asar','main'):path.join(repo,'main')
const home=fs.mkdtempSync(path.join(fs.realpathSync.native(app.getPath('temp')),'chatik-polish-full-')),project=path.join(home,'NestDesk Projects')
fs.mkdirSync(project);fs.mkdirSync(path.join(home,'sessionData'));app.setPath('userData',home);app.setPath('documents',home);app.setPath('sessionData',path.join(home,'sessionData'))
app.commandLine.appendSwitch('disable-background-networking');app.commandLine.appendSwitch('disable-gpu')
fs.writeFileSync(path.join(project,'project.godot'),'[application]\n')
fs.writeFileSync(path.join(home,'settings.json'),JSON.stringify({licenseKey:'fixture-license',dolphinTokenEnc:'plain:fixture-token'}))
let providerCalls=0
const setupPath=require.resolve(path.join(base,'setup.js')),realSetup=require(setupPath)
const fixture={ok:true,license:{devices_used:1,devices_limit:2,plan:'pro',expires_at:'2030-01-01'},profile:{country_name:'Netherlands',timezone:'Europe/Amsterdam',locale:'nl_NL'},proxy:{host:'127.0.0.1',type:'http',port:1,login:'fixture',password:'only-test-secret'}}
require.cache[setupPath].exports=opts=>realSetup({...opts,validate:async key=>key==='fixture-license'?fixture:{ok:false},run:async()=>({out:'Dolphin Anty'}),fetchJson:async(_,x)=>({status:200,body:{success:JSON.parse(x.body).token==='fixture-token'}})})
require(path.join(base,'route.js')).via=async()=>({status:200,text:async()=>''})
const cli=require(path.join(base,'codex.js')),status={installed:true,managed:true,version:'0.180.0',signed:true}
cli.binary=()=> 'fixture';cli.status=async()=>status
cli.controller=()=>({stop(){},cancelLimits:async()=>{},selection:(model,effort)=>({model,effort}),busy:()=>false,async handle(op){if(op==='codex:limits')return [{kind:'primary',label:'5 часов',percent:84,until:0}];if(op==='codex:models')return [{name:'Demo',model:'demo',efforts:['low','medium','high','xhigh']}];return status}})
require(path.join(base,'agents.js')).codex=({emit})=>{++providerCalls;emit({kind:'session',value:'fixture-polish-'+providerCalls});emit({kind:'text',value:'Synthetic completed'});return {done:Promise.resolve(''),stop(){},respond(){}}}
const engine=require(path.join(base,'engine.js'));engine.executable=()=>{throw Error('Real CLI disabled')};engine.start=()=>{throw Error('Real provider disabled')}
const wait=ms=>new Promise(r=>setTimeout(r,ms));let win,done=false,checks=[]
const check=(v,label)=>{assert(v,label);checks.push(label);console.log('PASS '+label)}
function finish(code,error){if(done)return;done=true;if(error)console.error(error.stack||error);fs.writeFileSync(path.join(home,'result.json'),JSON.stringify({passed:!code,checks,error:error?.message||null},null,2));process.exit(code)}
async function run(){
 const q=s=>win.webContents.executeJavaScript(s),click=s=>q('document.querySelector('+JSON.stringify(s)+').click()'),ipc=(op,a={})=>q('window.nest.call('+JSON.stringify(op)+','+JSON.stringify(a)+')')
 const until=async(s,label,timeout=14000)=>{const end=Date.now()+timeout;while(Date.now()<end){if(await q(s))return;await wait(80)}throw Error('timeout '+label+' '+JSON.stringify(await q('({toast:document.querySelector("#toast")?.textContent,dialog:document.querySelector("dialog[open]")?.textContent?.slice(0,200)})')))}
 const send=async text=>{const before=providerCalls;await q('document.getElementById("prompt").value='+JSON.stringify(text)+';document.getElementById("composer").requestSubmit()');const end=Date.now()+12000;while(providerCalls===before&&Date.now()<end)await wait(80);assert.equal(providerCalls,before+1);await until('document.querySelector("#activity").hidden','task complete')}
 const rowMenu=title=>q('Array.from(document.querySelectorAll("#sessions .session>button:first-child")).find(b=>b.title==='+JSON.stringify(title)+').dispatchEvent(new MouseEvent("contextmenu",{bubbles:true,cancelable:true,clientX:40,clientY:120}))')
 const menuAction=label=>q('Array.from(document.querySelectorAll(".chat-context-menu button")).find(b=>b.textContent==='+JSON.stringify(label)+').click()')
 await until('!document.querySelector(".layout").hidden && document.querySelector("#startup").hidden && !document.querySelector(".layout").inert','fixture licensed',35000)
 const version=(await q('window.nest.appInfo()')).version
 check(await q('document.querySelector("#auth").textContent==='+JSON.stringify('Чатик '+version)),'actual footer runtime version')
 await click('#mainCodexAction');await wait(200);if(await q('!!document.querySelector("dialog[open] #decisionOK")'))await click('#decisionOK')
 await until('!document.querySelector("#assistantLiveButton").hidden','local Codex ready')
 await send('Alpha synthetic task');await click('#new');await send('Beta synthetic task')
 const chats=(await ipc('state')).chats.filter(c=>c.root===project)
 assert(chats.length>=2);const alpha=chats.find(c=>c.messages?.some(m=>m.text==='Alpha synthetic task')),beta=chats.find(c=>c.messages?.some(m=>m.text==='Beta synthetic task'));assert(alpha&&beta)
 await rowMenu(alpha.title);await menuAction('Переименовать')
 check(await q('document.querySelector("#renameTask").open&&document.querySelector("#taskName").value==='+JSON.stringify(alpha.title)),'rename nonactive exact target')
 await q('document.querySelector("#taskName").value="Renamed Alpha";document.querySelector("#renameTask form").requestSubmit()')
 await until('!document.querySelector("#renameTask").open','rename done')
 let db=await ipc('state');check(db.chats.find(c=>c.id===alpha.id).title==='Renamed Alpha'&&db.chats.find(c=>c.id===beta.id).title===beta.title,'main renamed only selected target')
 await rowMenu('Renamed Alpha');await menuAction('Удалить')
 check(await q('document.querySelector("#decision").open&&document.querySelector("#decisionBody").textContent.includes("Renamed Alpha")'),'destructive action exact confirmation')
 await click('#decisionCancel');db=await ipc('state');check(db.chats.some(c=>c.id===alpha.id),'cancel preserves chat')
 await rowMenu('Renamed Alpha');await menuAction('Удалить');await click('#decisionOK')
 await until('!Array.from(document.querySelectorAll("#sessions .session>button:first-child")).some(b=>b.title==="Renamed Alpha")','deleted')
 db=await ipc('state');check(!db.chats.some(c=>c.id===alpha.id)&&db.chats.some(c=>c.id===beta.id),'only authorized selected chat deleted')
 await until('Array.from(document.querySelector("#ndWorkMode").options).some(x=>x.value==="game")','game mode ready')
 await q('document.querySelector("#ndWorkMode").value="game";document.querySelector("#ndWorkMode").dispatchEvent(new Event("change",{bubbles:true}))')
 await until('!!document.querySelector("dialog[open] #decisionOK")','new game chat confirmation');await click('#decisionOK')
 await until('!document.querySelector("#gameStudioHost").hidden&&document.querySelector(".gs-status").textContent.includes("Godot")','actual Game Studio main state')
 const beforeCalls=providerCalls
 await q('document.querySelector("#prompt").value="Prior draft";const goal=document.querySelector(".gs-goal textarea");goal.value="Playable prototype";goal.dispatchEvent(new Event("input",{bubbles:true}));Array.from(document.querySelectorAll(".gs-studio button")).find(b=>b.textContent==="Сформировать план").click()')
 check(await q('document.querySelector(".gs-plan").value.includes("Godot")&&document.querySelector("#prompt").value==="Prior draft"'),'game plan no implicit draft changes')
 await q('Array.from(document.querySelectorAll(".gs-studio button")).find(b=>b.textContent==="Вставить в поле запроса").click()')
 check(await q('document.querySelector("#prompt").value.startsWith("Prior draft\\n\\nGame Studio")')&&providerCalls===beforeCalls,'explicit append and no provider send')
 win.setContentSize(760,640);await wait(180)
 check(await q('document.querySelector("#auth").textContent==='+JSON.stringify('Чатик '+version)),'footer runtime version preserved narrow')
}
app.on('browser-window-created',(_,w)=>{if(win)return;win=w;win.hide();win.webContents.setBackgroundThrottling(false);win.webContents.once('did-finish-load',()=>{run().then(()=>finish(0),e=>finish(1,e))})})
app.whenReady().then(()=>session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_d,cb)=>cb({cancel:true}))).catch(e=>finish(1,e))
setTimeout(()=>finish(2,Error('full polish fixture timeout')),95000).unref()
require(path.join(base,'main.js'))
