'use strict';
// Actual application entry point, synthetic license/provider; exact authorized gallery copied read-only.
process.env.CHATIK_INTERNAL_NEUROOFFICE='0';
const {app,session,dialog}=require('electron'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const repo=path.resolve(__dirname,'..'),manifest=require('../package.json'),packed=process.env.CHECK_ASAR==='1';
const base=packed?path.join(repo,manifest.build.directories.output,'win-unpacked','resources','app.asar','main'):path.join(repo,'main');
const temp=fs.realpathSync.native(app.getPath('temp'))
const restart=process.env.QA24==='office-reopen'
const home=restart?fs.realpathSync.native(process.env.OFFICE_TEST_HOME):fs.mkdtempSync(path.join(temp,'chatik22-maya-workshop-full-'))
assert(path.dirname(home)===temp&&path.basename(home).startsWith('chatik22-maya-workshop-full-'))
const project=path.join(home,'NestDesk Projects'),other=path.join(home,'Fixture Second Project')
if(restart){
 assert(fs.readFileSync(path.join(home,'office-test-marker'),'utf8')===process.env.OFFICE_TEST_MARKER)
 assert(fs.existsSync(path.join(home,'workspace-v1.bin')))
}else{
 fs.mkdirSync(project);fs.mkdirSync(other);fs.mkdirSync(path.join(home,'sessionData'))
}
let chooseFolder=other;dialog.showOpenDialog=async()=>({canceled:false,filePaths:[chooseFolder]});app.setPath('userData',home);app.setPath('documents',home);app.setPath('sessionData',path.join(home,'sessionData'));
app.commandLine.appendSwitch('disable-background-networking')
if(process.env.QA_NATIVE_GPU==='1')app.once('gpu-info-update',()=>console.log('GPU compositing',app.getGPUFeatureStatus().gpu_compositing))
else app.commandLine.appendSwitch('disable-gpu')
if(process.env.QA24){
 if(process.env.QA24.startsWith('wind')||process.env.QA24==='team')app.commandLine.appendSwitch('force-prefers-reduced-motion')
 const {ipcMain}=require('electron'),handle=ipcMain.handle.bind(ipcMain)
 ipcMain.handle=(channel,fn)=>handle(channel,channel!=='work:call'?fn:async(e,op,...args)=>{
  if(process.env.QA24==='team'&&op.startsWith('voice:')){
   if(op==='voice:status')return {ready:true}
   if(op==='voice:transcribe')return {text:'Создай сайт, подключи трёх субагентов'}
   if(['voice:arm','voice:cancel','voice:revoke'].includes(op))return true
   throw Error('Unsupported test voice operation')
  }
  try{return await fn(e,op,...args)}catch(error){console.log('Rejected operation',op);throw error}
 })
 app.commandLine.appendSwitch('force-device-scale-factor','1')
 app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND')
 const offline=()=>{throw Error('Network disabled for UI tests')}
 require('node:net').Socket.prototype.connect=offline
 require('node:tls').connect=offline
 globalThis.fetch=offline
}else if(process.env.QA23){
 app.commandLine.appendSwitch('force-prefers-reduced-motion')
 app.commandLine.appendSwitch('force-device-scale-factor','1')
}
const gallery=process.env.CHECK_GALLERY==='1',galleryPath=process.env.CHATIK_GALLERY_FIXTURE||'';
if(gallery&&!galleryPath)throw Error('Set CHATIK_GALLERY_FIXTURE to an authorized local gallery HTML fixture.');
if(gallery)fs.copyFileSync(galleryPath,path.join(project,'gallery.html'));else fs.writeFileSync(path.join(project,'gallery.html'),'<html><body><h1>Local preview fixture</h1></body></html>');
fs.writeFileSync(path.join(home,'settings.json'),JSON.stringify({licenseKey:'fixture-license',dolphinTokenEnc:'plain:fixture-token',...(['profile28','regions'].includes(process.env.QA24)?{proOnboarding:{version:1,profileId:'primary',status:'pending'}}:{})}));
const setupPath=require.resolve(path.join(base,'setup.js')),realSetup=require(setupPath);
const fixture={ok:true,license:{devices_used:1,devices_limit:2,plan:'pro',expires_at:'2030-01-01'},profile:{country_name:'Netherlands',timezone:'Europe/Amsterdam',locale:'nl_NL'},proxy:{host:'127.0.0.1',type:'http',port:1,login:'fixture',password:'only-test-secret'}};
const routesFixture=require('./fixture-routes-22.cjs')(fixture,process.env.QA24==='regions'?'DE':'NL');
if(process.env.QA24==='regions'){
 fixture.route.health='region_mismatch';fixture.route.healthCheckedAt=Date.now()
 const verify=routesFixture.verify,request=routesFixture.routeRequest
 routesFixture.verify=async(p,{flexible}={})=>{assert.equal(flexible,true,'dev GeoIP requires dual proof');const same=await verify(p);return require(path.join(base,'proxy-connection-check.js')).probeFlexible(p,{includeAddress:true,request:async()=>({status:200,text:async()=>JSON.stringify({success:true,country:'NL',country_code:'NL',ip:same.address.endsWith('.2')?'9.9.9.9':'8.8.8.8'})})})}
 routesFixture.routeRequest=async cmd=>{const r=await request(cmd);if(r?.route){r.route.health='region_mismatch';r.route.healthCheckedAt=Date.now()}return r}
}
// Hold only the synthetic license response to inspect the real splash and login.
let showLogin
const splashCheck=process.env.QA24==='launch281'?new Promise(resolve=>{showLogin=()=>resolve({ok:false})}):null
require.cache[setupPath].exports=opts=>realSetup({...opts,proOnboarding:{...opts.proOnboarding,...routesFixture},validate:async key=>splashCheck||(key==='fixture-license'?fixture:{ok:false}),run:async()=>({out:'Dolphin Anty'}),fetchJson:async(_,x)=>({status:200,body:{success:JSON.parse(x.body).token==='fixture-token'}})});
require(path.join(base,'proxy-connection-check.js')).probeProxy=async()=>({ok:true,country:'NL'});
require(path.join(base,'route.js')).via=async()=>({status:200,text:async()=>''});
const cli=require(path.join(base,'codex.js')),status={installed:true,managed:true,version:'0.180.0',signed:process.env.QA23!=='cli'};
cli.binary=()=> 'fixture';cli.status=async()=>status;
if(['panels28','team'].includes(process.env.QA24)){const auth=cli.environment(home,{}).CODEX_HOME;fs.writeFileSync(path.join(auth,'auth.json'),'synthetic-team-auth-metadata')}
cli.controller=()=>({stop(){},cancelLimits:async()=>{},selection:(model,effort)=>({model,effort}),busy:()=>false,async handle(op){if(op==='codex:login'&&process.env.QA23==='cli'){status.signed=true;return status}if(op==='codex:limits')return [{kind:'primary',label:'5 часов',percent:84,until:Date.now()+122*60000}];if(op==='codex:models')return [{name:'Demo',model:'demo',efforts:['low','medium','high','xhigh']}];return status}});
let providerCalls=0;require(path.join(base,'agents.js')).codex=({emit,cwd,prompt,writable})=>{++providerCalls;const turn='fixture-turn-'+providerCalls,thread='fixture-thread';emit({kind:'session',value:thread});emit({kind:'provider-turn',threadId:thread,turnId:turn});
 if(process.env.CHECK_PRIMARY_RESULT==='1'&&prompt.includes('Create website fixture')){assert.equal(path.resolve(cwd),path.resolve(project));assert(writable,'fixture requires explicit write');fs.writeFileSync(path.join(cwd,'primary-result.html'),'<html><body><h1>Primary result fixture</h1></body></html>');emit({kind:'text',value:'Synthetic complete.\nCHATIK_PRIMARY_RESULT: {"kind":"website","path":"primary-result.html"}'});emit({kind:'provider-terminal',threadId:thread,turnId:turn,status:'completed',terminal:true})}else if(process.env.CHECK_PRIMARY_RESULT==='1'&&prompt.includes('Render video fixture')){assert.equal(path.resolve(cwd),path.resolve(project));assert(writable);fs.writeFileSync(path.join(cwd,'primary-result.mp4'),Buffer.from('AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAAN1bW9vdgAAAGxtdmhkAAAAAAAAAAAAAAAAAAAD6AAAAfQAAQAAAQAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAqB0cmFrAAAAXHRraGQAAAADAAAAAAAAAAAAAAABAAAAAAAAAfQAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAEAAAABAAAAAAAAkZWR0cwAAABxlbHN0AAAAAAAAAAEAAAH0AAAIAAABAAAAAAIYbWRpYQAAACBtZGhkAAAAAAAAAAAAAAAAAAAoAAAAFABVxAAAAAAALWhkbHIAAAAAAAAAAHZpZGUAAAAAAAAAAAAAAABWaWRlb0hhbmRsZXIAAAABw21pbmYAAAAUdm1oZAAAAAEAAAAAAAAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwgAAAAAQAAAYNzdGJsAAAAv3N0c2QAAAAAAAAAAQAAAK9hdmMxAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAEAAQABIAAAASAAAAAAAAAABFExhdmM2My4xLjEwMiBsaWJ4MjY0AAAAAAAAAAAAAAAAGP//AAAANWF2Y0MBZAAK/+EAGGdkAAqs2UQmwEQAAAMABAAAAwBQPEiWWAEABmjr48siwP34+AAAAAAQcGFzcAAAAAEAAAABAAAAFGJ0cnQAAAAAAAAw8AAAAAAAAAAYc3R0cwAAAAAAAAABAAAABQAABAAAAAAUc3RzcwAAAAAAAAABAAAAAQAAADhjdHRzAAAAAAAAAAUAAAABAAAIAAAAAAEAABQAAAAAAQAACAAAAAABAAAAAAAAAAEAAAQAAAAAHHN0c2MAAAAAAAAAAQAAAAEAAAAFAAAAAQAAAChzdHN6AAAAAAAAAAAAAAAFAAAC3QAAAA4AAAAMAAAADAAAAAwAAAAUc3RjbwAAAAAAAAABAAADpQAAAGF1ZHRhAAAAWW1ldGEAAAAAAAAAIWhkbHIAAAAAAAAAAG1kaXJhcHBsAAAAAAAAAAAAAAAALGlsc3QAAAAkqXRvbwAAABxkYXRhAAAAAQAAAABMYXZmNjMuMS4xMDIAAAAIZnJlZQAAAxdtZGF0AAACrgYF//+q3EXpvebZSLeWLNgg2SPu73gyNjQgLSBjb3JlIDE2NSByMzIyMyAwNDgwY2IwIC0gSC4yNjQvTVBFRy00IEFWQyBjb2RlYyAtIENvcHlsZWZ0IDIwMDMtMjAyNSAtIGh0dHA6Ly93d3cudmlkZW9sYW4ub3JnL3gyNjQuaHRtbCAtIG9wdGlvbnM6IGNhYmFjPTEgcmVmPTMgZGVibG9jaz0xOjA6MCBhbmFseXNlPTB4MzoweDExMyBtZT1oZXggc3VibWU9NyBwc3k9MSBwc3lfcmQ9MS4wMDowLjAwIG1peGVkX3JlZj0xIG1lX3JhbmdlPTE2IGNocm9tYV9tZT0xIHRyZWxsaXM9MSA4eDhkY3Q9MSBjcW09MCBkZWFkem9uZT0yMSwxMSBmYXN0X3Bza2lwPTEgY2hyb21hX3FwX29mZnNldD0tMiB0aHJlYWRzPTIgbG9va2FoZWFkX3RocmVhZHM9MSBzbGljZWRfdGhyZWFkcz0wIG5yPTAgZGVjaW1hdGU9MSBpbnRlcmxhY2VkPTAgYmx1cmF5X2NvbXBhdD0wIGNvbnN0cmFpbmVkX2ludHJhPTAgYmZyYW1lcz0zIGJfcHlyYW1pZD0yIGJfYWRhcHQ9MSBiX2JpYXM9MCBkaXJlY3Q9MSB3ZWlnaHRiPTEgb3Blbl9nb3A9MCB3ZWlnaHRwPTIga2V5aW50PTI1MCBrZXlpbnRfbWluPTEwIHNjZW5lY3V0PTQwIGludHJhX3JlZnJlc2g9MCByY19sb29rYWhlYWQ9NDAgcmM9Y3JmIG1idHJlZT0xIGNyZj0yMy4wIHFjb21wPTAuNjAgcXBtaW49MCBxcG1heD02OSBxcHN0ZXA9NCBpcF9yYXRpbz0xLjQwIGFxPTE6MS4wMACAAAAAJ2WIhAAQ//7mwPmWVQ1Xf/1pPSv4zSLlJeKSOrCiJeV3ezaG+F4beQAAAApBmiRsQ3/+p4+IAAAACEGeQniHfwW9AAAACAGeYXRDfwd8AAAACAGeY2pDfwd9','base64'));emit({kind:'text',value:'Synthetic complete.\nCHATIK_PRIMARY_RESULT: {"kind":"video","path":"primary-result.mp4"}'});emit({kind:'provider-terminal',threadId:thread,turnId:turn,status:'completed',terminal:true})}else emit({kind:'text',value:'Synthetic reply '+providerCalls+' [Gallery](gallery.html)'});
 return {done:Promise.resolve(''),stop(){},respond(){}}};
let finishTask
const steers=[]
if(process.env.QA24)require(path.join(base,'agents.js')).codex=({emit})=>{
 ++providerCalls
 emit({kind:'session',value:'offline-thread'})
 emit({kind:'live-work',event:{itemId:'fixture-read',type:'file',action:'read',phase:'started'}})
 emit({kind:'tool',value:'Read README.md'})
 const done=new Promise(resolve=>{finishTask=()=>{
  emit({kind:'live-work',event:{itemId:'fixture-read',type:'file',action:'read',phase:'completed'}})
  emit({kind:'text',value:process.env.QA24==='catalog'?'[Пример](gallery.html)':'Проверка завершена. Рабочие файлы не изменены.'})
  emit({kind:'provider-terminal',terminal:true,status:'completed'})
  resolve('')
 }})
 return {done,stop:finishTask,respond(){},async steer(value,images){
  steers.push({value,images})
  emit({kind:'steered',value})
 }}
}
const team=process.env.QA24==='team'?require('./team-24-electron.cjs')({dialog,project,agents:require(path.join(base,'agents.js'))}):null
const engine=require(path.join(base,'engine.js'));engine.executable=()=>{throw Error('Real CLI disabled')};engine.start=()=>{throw Error('Real provider disabled')};
let win,done=false,checks=[];const wait=ms=>new Promise(r=>setTimeout(r,ms));
function finish(code,error){if(done)return;done=true;fs.writeFileSync(path.join(home,'result.json'),JSON.stringify({passed:!code,checks,error:error?.stack},null,2));if(error)console.error(error);console.log(home);process.exit(code)}
const ok=(cond,label)=>{assert(cond,label);checks.push(label);console.log('PASS '+label)}
async function run(){
 if(process.env.QA23)console.log('renderer loaded')
 const q=s=>win.webContents.executeJavaScript(s),click=s=>q('document.querySelector('+JSON.stringify(s)+').click()')
 const until=async(s,label,time=20000)=>{const end=Date.now()+time*3;while(Date.now()<end){if(await q(s))return;await wait(80)}throw Error('timeout '+label+' '+JSON.stringify(await q('({text:document.querySelector("#toast")?.textContent,dialog:document.querySelector("dialog[open]")?.textContent?.slice(0,200)})')))}
 const sendPrompt=async text=>{
  await until('!document.querySelector("#loadUsage").disabled&&!document.querySelector("dialog[open]")','composer ready')
  const count=providerCalls
  await q('document.querySelector("#prompt").value='+JSON.stringify(text)+';document.querySelector("#prompt").dispatchEvent(new Event("input",{bubbles:true}));document.querySelector("#composer").requestSubmit()')
  const deadline=Date.now()+(process.env.QA24?60000:14000)
  while(providerCalls===count&&Date.now()<deadline)await wait(100)
  if(providerCalls!==count+1)throw Error('Composer launch unconfirmed '+JSON.stringify(await q('({toast:document.querySelector("#toast")?.textContent,prompt:document.querySelector("#prompt")?.value,agent:document.querySelector("#agent")?.value,access:document.querySelector("#access")?.value,sendDisabled:document.querySelector("#send")?.disabled,limitsDisabled:document.querySelector("#loadUsage")?.disabled,dialog:document.querySelector("dialog[open]")?.textContent?.slice(0,500)})')))
 }
 const create=()=>q('[...document.querySelectorAll(".ccd button")].find(x=>x.textContent.includes("Создать профиль")).click()')
 const profileList=()=>q('window.nest.workingProfiles("list",{}).then(x=>x.profiles)')
 if(splashCheck)return require('./launch-281-electron.cjs')({win,q,click,until,wait,ok,repo,packed,showLogin})
 if(process.env.QA24==='profile28')return require('./profile-28-electron.cjs')({win,q,click,until,wait,ok,repo,packed})
 if(process.env.QA24==='regions'){
  await until('!!document.querySelector(".pro-welcome[open]")','primary pending wizard')
  await q('document.querySelector("#pw-name").value="Primary dev advisory";document.querySelector("#pw-name").dispatchEvent(new Event("input",{bubbles:true}))')
  await click('.po-provider-choice[data-provider=codex]')
  await click('#pw-next');await click('#pw-next');await click('#pw-next')
  await until('document.querySelector(".pw-check").dataset.connection==="warning"','primary DE to NL automatic warning')
  ok(await q('!document.querySelector("#pw-confirm").disabled&&document.querySelector("#pw-next").disabled'),'primary with provider mismatch permits only explicit confirmation after dual proof')
  await click('#pw-confirm');await click('#pw-next')
  await until('!document.querySelector(".pro-welcome")','primary saved')
  ok(JSON.parse(fs.readFileSync(path.join(home,'settings.json'),'utf8')).proOnboarding.observedCountry==='NL','primary records observed NL without replacing assigned DE')
 }
 await until('!document.querySelector(".layout").hidden&&document.querySelector("#startup").hidden&&!document.querySelector(".layout").inert','fixture licensed',35000)
 if(process.env.QA23)console.log('fixture ready')
 await until('!document.querySelector("#mainCodexAction").hidden','local entry');await click('#mainCodexAction');await wait(180);if(await q('!!document.querySelector("dialog[open] #decisionOK")'))await click('#decisionOK');if(process.env.QA23==='cli'){
  await until("document.querySelector('#mainCodexStatus').textContent.includes('Войдите в Codex CLI')",'already installed but unsigned')
  ok(await q("!document.querySelector('#mainCodexBanner').hidden&&document.querySelector('#mainCodexAction').textContent.includes('Войти')"),'large login card visible')
  ok(await q("!document.querySelector('#mainCodexDevice').hidden"),'device code entry visible')
  await click('#mainCodexAction')
  await until("document.querySelector('#mainCodexBanner').hidden",'signed state after mocked login')
  ok(await q("!document.querySelector('#codexCompact').hidden"),'verified login switches to compact card')
  return
 }
 await until('!document.querySelector("#assistantLiveButton").hidden','local Codex ready')
 if(restart){
  await until("!!document.querySelector('#sessions .session button')",'restored chat')
  await click('#sessions .session button')
  await until("!!document.querySelector('#sessions .session.selected')",'selected')
  await click('#openOffice')
  await until("document.querySelector('#officeSheet:not([hidden]) [data-ref=C5]')?.textContent==='52800'",'restored formula',5000)
  ok(await q("document.querySelectorAll('.of-tabs button').length===3"),'cold restart restores two sheets and edited formula')
  return
 }
 if(process.env.QA24==='regions'){
  await click('#commandCenter')
  await until('[...document.querySelectorAll(".ccd button")].some(x=>!x.hidden&&!x.disabled&&x.textContent.includes("Создать профиль"))','create button visible')
  await create()
  await until('!!document.querySelector(".pro-welcome[open]")','profile wizard')
  await q('document.querySelector("#pw-name").value="Тест маршрута";document.querySelector("#pw-name").dispatchEvent(new Event("input",{bubbles:true}))')
  await click('.po-provider-choice[data-provider=codex]')
  await click('#pw-next');await click('#pw-next')
  await until('!!document.querySelector("#pw-routes input:checked")','route offered')
  await click('#pw-next')
  await until('document.querySelector(".pw-check").dataset.connection==="warning"','automatic mismatch warning',3500)
  ok(await q('!document.querySelector("#pw-confirm").disabled&&document.querySelector("#pw-next").disabled'),'only user confirmation pending')
  await click('#pw-confirm');await click('#pw-next')
  await until('!document.querySelector(".pro-welcome")','profile saved',4000)
  ok((await profileList()).some(p=>p.name==='Тест маршрута'),'mismatched region allowed by preview build')
  await until('document.querySelectorAll(".ccd-profile-card").length===2','updated profile list')
  await wait(500)
  win.webContents.sendInputEvent({type:'keyDown',keyCode:'Escape'})
  win.webContents.sendInputEvent({type:'keyUp',keyCode:'Escape'})
  await until('!document.querySelector(".command-center-dialog[open]")','close command center')
  await sendPrompt('Проверка работы после создания профиля')
  finishTask()
  await until('!document.querySelector("#loadUsage").disabled','chat ready')
  ok(providerCalls===1,'ordinary chat remains available')
  await wait(450)
  return
 }
 if(team)return team({win,q,click,until,wait,ok,repo,packed})
 if(['wind','wind-before'].includes(process.env.QA24))
  return require('./windsurf-24-electron.cjs')({win,q,click,until,wait,ok,repo,packed})
 if(process.env.QA24==='catalog'||process.env.QA24==='catalog-before')
  return require('./catalog-24-electron.cjs')({win,q,click,until,wait,ok,repo,sendPrompt,finishTask:()=>finishTask()})
 if(process.env.QA24==='steer'){
  await until("document.getElementById('ndWorkMode')?.options.length===29&&!document.getElementById('ndWorkMode').disabled",'catalog ready')
  const screenshot=path.join(project,'Снимок.png')
  fs.writeFileSync(screenshot,(await win.webContents.capturePage()).resize({width:64}).toPNG())
  const files=[screenshot,...Array.from({length:7},(_,i)=>path.join(project,i+'.txt'))]
  for(const name of files.slice(1))fs.writeFileSync(name,'fixture')
  dialog.showOpenDialog=async()=>({canceled:false,filePaths:files})
  await q("document.querySelector('#access').value='read'")
  await sendPrompt('Проверь проект')
  await until("!!document.querySelector('.nd-activity-strip:not([hidden])')",'active')
  await click('#attach')
  await until("document.querySelectorAll('.fileChip').length===8",'eight selected',2000)
  await q("document.querySelector('#prompt').value='Уточняю';document.querySelector('#composer').requestSubmit()")
  await until("!!document.querySelector('dialog[open] #decisionCancel')",'cancel button',2000)
  await click('#decisionCancel')
  await wait(150)
  ok(steers.length===0&&await q("document.querySelectorAll('.fileChip').length===8"),'cancel retains draft without sending')
  await click('#send')
  await until("!!document.querySelector('dialog[open] #decisionOK')",'confirmation',2000)
  await click('#decisionOK')
  await until("document.querySelectorAll('.fileChip').length===0",'ack clears attachments',2000)
  ok(providerCalls===1&&steers.length===1&&steers[0].images.length===1&&steers[0].images[0]===screenshot&&files.every(f=>steers[0].value.includes(path.basename(f))),'eight files delivered to same running agent with localImage')
  finishTask()
  await until("!!document.querySelector('.nd-activity-strip[hidden]')",'finished')
  await until("!document.querySelector('#loadUsage').disabled",'workspace settled')
  await q("document.querySelector('#access').value='write';document.querySelector('#access').dispatchEvent(new Event('change'))")
  await until("!!document.querySelector('dialog[open] #decisionOK')",'access prompt',2000)
  await click('#decisionOK')
  await until("document.querySelector('#access').value==='write'",'writable')
  await sendPrompt('Работа со снимком')
  await until("!!document.querySelector('.nd-activity-strip:not([hidden])')",'second active')
  const external=path.join(other,'Описание.md')
  fs.writeFileSync(external,'Описание задачи')
  dialog.showOpenDialog=async()=>({canceled:false,filePaths:[external]})
  await click('#attach')
  await until("document.querySelectorAll('.fileChip').length===1",'external import',2000)
  await q(`(async()=>{const canvas=document.createElement('canvas'),dt=new DataTransfer()
   dt.items.add(new File([await new Promise(r=>canvas.toBlob(r))],'fixture.png',{type:'image/png'}))
   const input=document.querySelector('#prompt');input.focus()
   input.dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true}))})()`)
  await until("document.querySelectorAll('.fileChip').length===2",'clipboard image',2000)
  await click('#send')
  await until("!!document.querySelector('dialog[open] #decisionOK')",'write confirmation',2000)
  await click('#decisionOK')
  await until("document.querySelectorAll('.fileChip').length===0",'second ack',2000)
  ok(steers.length===2&&providerCalls===2&&steers[1].value.includes('Описание.md')&&!steers[1].value.includes(other)&&steers[1].images.length===1&&path.relative(project,steers[1].images[0]).startsWith('.chatik-attachments'+path.sep),'clipboard and selected file confined to writable turn')
  finishTask()
  await until("!!document.querySelector('.nd-activity-strip[hidden]')&&!document.querySelector('#loadUsage').disabled",'second finished')
  await wait(800)
  return
 }
 if(process.env.QA24==='office'){
  await require('./office-23.cjs')({win,q,click,until,wait,ok,repo,packed,home})
  if(process.env.OFFICE_TEST_MARKER)fs.writeFileSync(path.join(home,'office-test-marker'),process.env.OFFICE_TEST_MARKER,{flag:'wx'})
  return
 }
 if(process.env.QA25==='preview')return require('./preview-25-electron.cjs')({win,q,click,until,wait,ok,repo,project,packed,sendPrompt,finishTask:()=>finishTask?.()})
 if(process.env.QA24==='dialogs28')return require('./dialogs-28-electron.cjs')({win,q,click,until,wait,ok,repo,project,packed,sendPrompt,finishTask:()=>finishTask()})
 if(process.env.QA24==='panels28')return require('./panels-28-electron.cjs')({win,q,click,until,wait,ok,repo,project,packed,sendPrompt,finishTask:()=>finishTask()})
 if(process.env.QA24==='shell28')return require('./shell-28-electron.cjs')({win,q,click,until,wait,ok,repo,project,packed,sendPrompt,finishTask:()=>finishTask()})
 if(process.env.QA24)return require('./review-24.cjs')({win,q,click,until,wait,ok,repo,sendPrompt,finishTask:()=>finishTask()})
 const scenario=process.env.QA23==='office'?'./office-23.cjs':process.env.QA23?'./review-23.cjs':'./workshops-22-maya-scenario.cjs'
 await require(scenario)({win,q,click,until,wait,ok,repo,packed,home})
}
app.on('browser-window-created',(_,w)=>{if(win)return;win=w;win.webContents.on('console-message',(_,level,msg)=>{if(level>=2)console.log(msg.slice(0,170))});win.hide();win.webContents.setBackgroundThrottling(false);win.webContents.once('did-finish-load',()=>{run().then(()=>finish(0),e=>finish(1,e))})});
app.whenReady().then(()=>session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_d,cb)=>cb({cancel:true}))).catch(e=>finish(1,e));
setTimeout(()=>finish(2,Error('Full app fixture timeout')),245000).unref();require(path.join(base,'main.js'));

