'use strict'
// Narrow offline integrated fixture: production main/preload and bundled UI,
// synthetic license/proxy/provider, separate temp profile and project.
const {app,dialog}=require('electron')
const assert=require('node:assert/strict'),fs=require('fs'),path=require('path')
const root=path.resolve(__dirname,'..'),manifest=require('../package.json')
const packed=process.env.CHECK_ASAR==='1'
const base=packed?path.join(root,manifest.build.directories.output,'win-unpacked','resources','app.asar','main'):path.join(root,'main')
const home=fs.mkdtempSync(path.join(fs.realpathSync.native(app.getPath('temp')),'chatik-actual-189-'))
app.setPath('userData',home);app.setPath('documents',home)
const session=path.join(home,'sessionData');fs.mkdirSync(session);app.setPath('sessionData',session)
app.commandLine.appendSwitch('disable-background-networking');app.commandLine.appendSwitch('disable-gpu')
const project=path.join(home,'NestDesk Projects');fs.mkdirSync(project);fs.writeFileSync(path.join(project,'sample.txt'),'Synthetic project')
fs.writeFileSync(path.join(home,'settings.json'),JSON.stringify({licenseKey:'fixture-license',dolphinTokenEnc:'plain:fixture-token'}))
const fixture={ok:true,license:{devices_used:1,devices_limit:2,plan:'pro',expires_at:'2030-01-01'},profile:{country_name:'Fixture',timezone:'Europe/Amsterdam',locale:'nl_NL'},proxy:{host:'127.0.0.1',type:'http',port:1,login:'fixture',password:'only-test-secret'}}
const setupPath=require.resolve(path.join(base,'setup.js')),realSetup=require(setupPath)
require.cache[setupPath].exports=opts=>realSetup({...opts,validate:async key=>key==='fixture-license'?fixture:{ok:false},run:async()=>({out:'Dolphin Anty'}),fetchJson:async()=>({status:200,body:{success:true}})})
// Do not connect any service or executable. Route checks use fixed mock.
require(path.join(base,'route.js')).via=async()=>({status:200,ok:true,text:async()=>JSON.stringify({ip:'127.0.0.1',country:'NL',city:'Fixture'})})
const cli=require(path.join(base,'codex.js')),mockCli={installed:true,managed:true,version:'0.180.0',signed:true}
cli.binary=()=>'fixture';cli.status=async()=>mockCli
cli.controller=()=>({stop(){},cancelLimits:async()=>{},busy:()=>false,selection:(model,effort)=>({model,effort}),async handle(op){
 if(op==='codex:limits')return [{kind:'primary',label:'5 часов',percent:84,until:2000000000000}]
 if(op==='codex:models')return [{name:'Demo',model:'demo',efforts:['low','medium','high']}]
 return mockCli
}})
const turns=[]
require(path.join(base,'agents.js')).codex=({emit,cwd,writable})=>{
 let finish,done=false
 const promise=new Promise(r=>finish=r)
 const complete=message=>{if(done)return;done=true;finish(message)}
 turns.push({complete,cwd,writable})
 emit({kind:'session',value:'fixture-session'})
 const timer=setTimeout(()=>{if(!done){emit({kind:'tool',value:'Read sample.txt'});emit({kind:'text',value:'Synthetic selected progress'})}},150)
 return {done:promise,stop(){clearTimeout(timer);complete('Stopped fixture')},respond(){}}
}
const engine=require(path.join(base,'engine.js'))
engine.executable=()=>{throw Error('Real executable disabled')}
engine.start=()=>{throw Error('Unexpected nonmock agent')}
const wait=ms=>new Promise(r=>setTimeout(r,ms))
let count=0,finished=false
const check=(value,label)=>{assert.ok(value,label);count++}
function finish(code,e){if(finished)return;finished=true;if(e)console.error(e);else console.log('fixtures-189-actual: '+count+' integrated checks passed ('+(packed?'packed':'source')+')');app.exit(code)}
async function until(fn,label,timeout=14000){const limit=Date.now()+timeout;while(Date.now()<limit){if(await fn())return;await wait(80)}throw Error('Timeout: '+label)}
app.on('browser-window-created',(_,win)=>{
 win.hide();win.webContents.setBackgroundThrottling(false)
 win.webContents.once('did-finish-load',async()=>{
 const js=s=>win.webContents.executeJavaScript(s)
 const click=s=>js('document.querySelector('+JSON.stringify(s)+').click()')
 const change=(selector,value)=>js('(()=>{const n=document.querySelector('+JSON.stringify(selector)+');n.value='+JSON.stringify(value)+';n.dispatchEvent(new Event("change",{bubbles:true}));n.dispatchEvent(new Event("input",{bubbles:true}))})()')
 try{
  await until(()=>js("!document.querySelector('.layout').hidden&&document.querySelector('#startup').hidden&&!document.querySelector('.layout').inert"),'stored login',35000)
  check(await js("document.querySelector('#deck').dataset.ndActivity==='true'&&document.querySelector('#activity').parentElement.classList.contains('nd-activity-stack')&&document.querySelector('#quotaAlert').parentElement===document.querySelector('#activity').parentElement"),'actual status/alert nodes mounted')
  check(await js("document.querySelector('#folder').parentElement.classList.contains('nd-activity-controls')&&['activity','quotaAlert','folder','crew'].every(id=>document.querySelectorAll('#'+id).length===1)"),'original action controls moved without duplicate IDs')
  await click('#mainCodexAction');await wait(150)
  if(await js("!!document.querySelector('#decisionOK')"))await click('#decisionOK')
  await until(()=>js("!document.querySelector('#assistantLiveButton').hidden"),'local Codex ready')
  const view=await js("window.nest.call('integrations:state',{})")
  check(view.roles.length===5&&view.integrations.find(r=>r.id==='github').state==='not-connected'&&view.integrations.find(r=>r.id==='ego-browser').enabled===false,'real main catalog only actual roles/no live Ego or GitHub')
  const bad={format:'chatik-workflow-outline',version:1,steps:[{role:'developer',command:'mock',secret:'mock-secret'}]}
  check(await js("window.nest.call('integrations:import',{text:"+JSON.stringify(JSON.stringify(bad))+"}).then(()=>false,()=>true)"),'real IPC rejects unsafe outline')
  await click('#openSettings');await click('[data-settings-tab=models]')
  await until(()=>js("document.querySelector('.nd-integrations-actions select')?.options.length===5"),'settings catalog visible')
  check(await js("document.querySelector('.nd-integrations-list').innerText.includes('подключение отключено')"),'UI honest Ego status')
  await click('.nd-integrations-actions button')
  await until(()=>js("document.querySelector('.nd-integrations textarea').value.includes('developer')"),'portable outline export')
  check(await js("JSON.parse(document.querySelector('.nd-integrations textarea').value).steps[0].role==='developer'"),'actual UI export only role ID')
  await js("document.querySelector('#settings').close()")
  await change('#access','read');await change('#prompt','Fixture selected task')
  await js("document.querySelector('#composer').requestSubmit()")
  await until(()=>turns.length===1,'mock provider reached')
  await until(()=>js("!document.querySelector('#activity').hidden&&document.querySelector('.ambienceGlow').dataset.active==='true'&&!!document.querySelector('#activity').dataset.elapsed"),'running scoped indicator and ambience')
  check(turns[0].writable===false,'synthetic provider read-only')
  check(await js("document.querySelector('#activity').dataset.status!==undefined"),'actual selected status captured')
  const before=await js("document.querySelector('#activity').dataset.elapsed")
  await until(()=>js("!!document.querySelector('#activity').dataset.elapsed&&document.querySelector('#activity').dataset.elapsed!=="+JSON.stringify(before)),'selected real elapsed advances',5000)
  check(true,'selected real elapsed advances')
  await click('#new');await until(()=>js("!document.querySelector('#welcome').hidden&&document.querySelector('#activity').hidden&&document.querySelector('.ambienceGlow').dataset.active==='false'"),'idle landing does not inherit background work')
  check(await js("!document.querySelector('#activity').dataset.elapsed"),'idle selected clock cleared')
  await js("Array.from(document.querySelectorAll('.session>button:first-of-type')).find(x=>x.textContent.includes('Fixture selected task')).click()")
  await until(()=>js("!document.querySelector('#activity').hidden&&document.querySelector('.ambienceGlow').dataset.active==='true'"),'selected live chat restored')
  check(await js("!!document.querySelector('#activity').dataset.elapsed"),'selected clock restored')
  turns[0].complete('')
  await until(()=>js("document.querySelector('#activity').hidden&&document.querySelector('.ambienceGlow').dataset.active==='false'"),'completed activity clears')
  check(await js("!document.querySelector('#activity').dataset.elapsed"),'completed clock cleared')
  finish(0)
 }catch(e){for(const turn of turns)turn.complete('Fixture ended');await wait(250);finish(1,e)}
 })
})
setTimeout(()=>finish(2,Error('Integrated fixture timeout')),65000).unref()
require(path.join(base,'main.js'))
