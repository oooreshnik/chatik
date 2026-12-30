'use strict';
// Actual application entry point, synthetic license/provider; exact authorized gallery copied read-only.
process.env.CHATIK_INTERNAL_NEUROOFFICE='0';
const {app,session,dialog}=require('electron'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const repo=path.resolve(__dirname,'..'),manifest=require('../package.json'),packed=process.env.CHECK_ASAR==='1';
const base=packed?path.join(repo,manifest.build.directories.output,'win-unpacked','resources','app.asar','main'):path.join(repo,'main');
const home=fs.mkdtempSync(path.join(fs.realpathSync.native(app.getPath('temp')),'chatik21-command-full-')),project=path.join(home,'NestDesk Projects');
fs.mkdirSync(project);const other=path.join(home,'Fixture Second Project');fs.mkdirSync(other);let chooseFolder=other;dialog.showOpenDialog=async()=>({canceled:false,filePaths:[chooseFolder]});fs.mkdirSync(path.join(home,'sessionData'));app.setPath('userData',home);app.setPath('documents',home);app.setPath('sessionData',path.join(home,'sessionData'));
app.commandLine.appendSwitch('disable-background-networking');app.commandLine.appendSwitch('disable-gpu');
const gallery=process.env.CHECK_GALLERY==='1',galleryPath=process.env.CHATIK_GALLERY_FIXTURE||'';
if(gallery&&!galleryPath)throw Error('Set CHATIK_GALLERY_FIXTURE to an authorized local gallery HTML fixture.');
if(gallery)fs.copyFileSync(galleryPath,path.join(project,'gallery.html'));else fs.writeFileSync(path.join(project,'gallery.html'),'<html><body><h1>Local preview fixture</h1></body></html>');
fs.writeFileSync(path.join(home,'settings.json'),JSON.stringify({licenseKey:'fixture-license',dolphinTokenEnc:'plain:fixture-token'}));
const setupPath=require.resolve(path.join(base,'setup.js')),realSetup=require(setupPath);
const fixture={ok:true,license:{devices_used:1,devices_limit:2,plan:'pro',expires_at:'2030-01-01'},profile:{country_name:'Netherlands',timezone:'Europe/Amsterdam',locale:'nl_NL'},proxy:{host:'127.0.0.1',type:'http',port:1,login:'fixture',password:'only-test-secret'}};
const routesFixture=require('./fixture-routes-22.cjs')(fixture,'NL');
require.cache[setupPath].exports=opts=>realSetup({...opts,proOnboarding:{...opts.proOnboarding,...routesFixture},validate:async key=>key==='fixture-license'?fixture:{ok:false},run:async()=>({out:'Dolphin Anty'}),fetchJson:async(_,x)=>({status:200,body:{success:JSON.parse(x.body).token==='fixture-token'}})});
require(path.join(base,'proxy-connection-check.js')).probeProxy=async()=>({ok:true,country:'NL'});
require(path.join(base,'route.js')).via=async()=>({status:200,text:async()=>''});
const cli=require(path.join(base,'codex.js')),status={installed:true,managed:true,version:'0.180.0',signed:true};
cli.binary=()=> 'fixture';cli.status=async()=>status;
cli.controller=()=>({stop(){},cancelLimits:async()=>{},selection:(model,effort)=>({model,effort}),busy:()=>false,async handle(op){if(op==='codex:limits')return [{kind:'primary',label:'5 часов',percent:84,until:Date.now()+122*60000}];if(op==='codex:models')return [{name:'Demo',model:'demo',efforts:['low','medium','high','xhigh']}];return status}});
let providerCalls=0;require(path.join(base,'agents.js')).codex=({emit,cwd,prompt,writable})=>{++providerCalls;const turn='fixture-turn-'+providerCalls,thread='fixture-thread';emit({kind:'session',value:thread});emit({kind:'provider-turn',threadId:thread,turnId:turn});
 if(process.env.CHECK_PRIMARY_RESULT==='1'&&prompt.includes('Create website fixture')){assert.equal(path.resolve(cwd),path.resolve(project));assert(writable,'fixture requires explicit write');fs.writeFileSync(path.join(cwd,'primary-result.html'),'<html><body><h1>Primary result fixture</h1></body></html>');emit({kind:'text',value:'Synthetic complete.\nCHATIK_PRIMARY_RESULT: {"kind":"website","path":"primary-result.html"}'});emit({kind:'provider-terminal',threadId:thread,turnId:turn,status:'completed',terminal:true})}else if(process.env.CHECK_PRIMARY_RESULT==='1'&&prompt.includes('Render video fixture')){assert.equal(path.resolve(cwd),path.resolve(project));assert(writable);fs.writeFileSync(path.join(cwd,'primary-result.mp4'),Buffer.from('AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAAN1bW9vdgAAAGxtdmhkAAAAAAAAAAAAAAAAAAAD6AAAAfQAAQAAAQAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAqB0cmFrAAAAXHRraGQAAAADAAAAAAAAAAAAAAABAAAAAAAAAfQAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAEAAAABAAAAAAAAkZWR0cwAAABxlbHN0AAAAAAAAAAEAAAH0AAAIAAABAAAAAAIYbWRpYQAAACBtZGhkAAAAAAAAAAAAAAAAAAAoAAAAFABVxAAAAAAALWhkbHIAAAAAAAAAAHZpZGUAAAAAAAAAAAAAAABWaWRlb0hhbmRsZXIAAAABw21pbmYAAAAUdm1oZAAAAAEAAAAAAAAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwgAAAAAQAAAYNzdGJsAAAAv3N0c2QAAAAAAAAAAQAAAK9hdmMxAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAEAAQABIAAAASAAAAAAAAAABFExhdmM2My4xLjEwMiBsaWJ4MjY0AAAAAAAAAAAAAAAAGP//AAAANWF2Y0MBZAAK/+EAGGdkAAqs2UQmwEQAAAMABAAAAwBQPEiWWAEABmjr48siwP34+AAAAAAQcGFzcAAAAAEAAAABAAAAFGJ0cnQAAAAAAAAw8AAAAAAAAAAYc3R0cwAAAAAAAAABAAAABQAABAAAAAAUc3RzcwAAAAAAAAABAAAAAQAAADhjdHRzAAAAAAAAAAUAAAABAAAIAAAAAAEAABQAAAAAAQAACAAAAAABAAAAAAAAAAEAAAQAAAAAHHN0c2MAAAAAAAAAAQAAAAEAAAAFAAAAAQAAAChzdHN6AAAAAAAAAAAAAAAFAAAC3QAAAA4AAAAMAAAADAAAAAwAAAAUc3RjbwAAAAAAAAABAAADpQAAAGF1ZHRhAAAAWW1ldGEAAAAAAAAAIWhkbHIAAAAAAAAAAG1kaXJhcHBsAAAAAAAAAAAAAAAALGlsc3QAAAAkqXRvbwAAABxkYXRhAAAAAQAAAABMYXZmNjMuMS4xMDIAAAAIZnJlZQAAAxdtZGF0AAACrgYF//+q3EXpvebZSLeWLNgg2SPu73gyNjQgLSBjb3JlIDE2NSByMzIyMyAwNDgwY2IwIC0gSC4yNjQvTVBFRy00IEFWQyBjb2RlYyAtIENvcHlsZWZ0IDIwMDMtMjAyNSAtIGh0dHA6Ly93d3cudmlkZW9sYW4ub3JnL3gyNjQuaHRtbCAtIG9wdGlvbnM6IGNhYmFjPTEgcmVmPTMgZGVibG9jaz0xOjA6MCBhbmFseXNlPTB4MzoweDExMyBtZT1oZXggc3VibWU9NyBwc3k9MSBwc3lfcmQ9MS4wMDowLjAwIG1peGVkX3JlZj0xIG1lX3JhbmdlPTE2IGNocm9tYV9tZT0xIHRyZWxsaXM9MSA4eDhkY3Q9MSBjcW09MCBkZWFkem9uZT0yMSwxMSBmYXN0X3Bza2lwPTEgY2hyb21hX3FwX29mZnNldD0tMiB0aHJlYWRzPTIgbG9va2FoZWFkX3RocmVhZHM9MSBzbGljZWRfdGhyZWFkcz0wIG5yPTAgZGVjaW1hdGU9MSBpbnRlcmxhY2VkPTAgYmx1cmF5X2NvbXBhdD0wIGNvbnN0cmFpbmVkX2ludHJhPTAgYmZyYW1lcz0zIGJfcHlyYW1pZD0yIGJfYWRhcHQ9MSBiX2JpYXM9MCBkaXJlY3Q9MSB3ZWlnaHRiPTEgb3Blbl9nb3A9MCB3ZWlnaHRwPTIga2V5aW50PTI1MCBrZXlpbnRfbWluPTEwIHNjZW5lY3V0PTQwIGludHJhX3JlZnJlc2g9MCByY19sb29rYWhlYWQ9NDAgcmM9Y3JmIG1idHJlZT0xIGNyZj0yMy4wIHFjb21wPTAuNjAgcXBtaW49MCBxcG1heD02OSBxcHN0ZXA9NCBpcF9yYXRpbz0xLjQwIGFxPTE6MS4wMACAAAAAJ2WIhAAQ//7mwPmWVQ1Xf/1pPSv4zSLlJeKSOrCiJeV3ezaG+F4beQAAAApBmiRsQ3/+p4+IAAAACEGeQniHfwW9AAAACAGeYXRDfwd8AAAACAGeY2pDfwd9','base64'));emit({kind:'text',value:'Synthetic complete.\nCHATIK_PRIMARY_RESULT: {"kind":"video","path":"primary-result.mp4"}'});emit({kind:'provider-terminal',threadId:thread,turnId:turn,status:'completed',terminal:true})}else emit({kind:'text',value:'Synthetic reply '+providerCalls+' [Gallery](gallery.html)'});
 return {done:Promise.resolve(''),stop(){},respond(){}}};
const engine=require(path.join(base,'engine.js'));engine.executable=()=>{throw Error('Real CLI disabled')};engine.start=()=>{throw Error('Real provider disabled')};
let win,done=false,checks=[];const wait=ms=>new Promise(r=>setTimeout(r,ms));
function finish(code,error){if(done)return;done=true;fs.writeFileSync(path.join(home,'result.json'),JSON.stringify({passed:!code,checks,error:error?.stack},null,2));if(error)console.error(error);console.log(home);process.exit(code)}
const ok=(cond,label)=>{assert(cond,label);checks.push(label);console.log('PASS '+label)}
async function run(){
 const q=s=>win.webContents.executeJavaScript(s),click=s=>q('document.querySelector('+JSON.stringify(s)+').click()')
 const until=async(s,label,time=20000)=>{const end=Date.now()+time;while(Date.now()<end){if(await q(s))return;await wait(80)}throw Error('timeout '+label+' '+JSON.stringify(await q('({text:document.querySelector("#toast")?.textContent,dialog:document.querySelector("dialog[open]")?.textContent?.slice(0,200)})')))}
 const sendPrompt=async text=>{
  await until('!document.querySelector("#loadUsage").disabled&&!document.querySelector("dialog[open]")','composer ready')
  const count=providerCalls
  await q('document.querySelector("#prompt").value='+JSON.stringify(text)+';document.querySelector("#prompt").dispatchEvent(new Event("input",{bubbles:true}));document.querySelector("#composer").requestSubmit()')
  const deadline=Date.now()+14000
  while(providerCalls===count&&Date.now()<deadline)await wait(100)
  if(providerCalls!==count+1)throw Error('Composer launch unconfirmed '+JSON.stringify(await q('({toast:document.querySelector("#toast")?.textContent,prompt:document.querySelector("#prompt")?.value,agent:document.querySelector("#agent")?.value,access:document.querySelector("#access")?.value,sendDisabled:document.querySelector("#send")?.disabled,limitsDisabled:document.querySelector("#loadUsage")?.disabled,dialog:document.querySelector("dialog[open]")?.textContent?.slice(0,500)})')))
 }
 const create=()=>q('[...document.querySelectorAll(".ccd button")].find(x=>x.textContent.includes("Создать профиль")).click()')
 const profileList=()=>q('window.nest.workingProfiles("list",{}).then(x=>x.profiles)')
 await until('!document.querySelector(".layout").hidden&&document.querySelector("#startup").hidden&&!document.querySelector(".layout").inert','fixture licensed',35000)
 await until('!document.querySelector("#mainCodexAction").hidden','local entry');await click('#mainCodexAction');await wait(180);if(await q('!!document.querySelector("dialog[open] #decisionOK")'))await click('#decisionOK');await until('!document.querySelector("#assistantLiveButton").hidden','local Codex ready')
 await click('#commandCenter');await until('!!document.querySelector(".command-center-dialog[open] .ccd-profile-card")','command center actual profile roster')
 await until('[...document.querySelectorAll(".ccd button")].some(x=>!x.hidden&&!x.disabled&&x.textContent.includes("Создать профиль"))','create button visible')
 ok(await q('document.querySelector(".ccd-active-tasks").textContent.includes("Нет активных")'),'empty local active tasks known, no stale selected chat')
 const first=await profileList();ok(first.length===1,'before creation one actual profile')
 await create();await until('!!document.querySelector(".pro-welcome[open]")','same onboarding modal');await click('.pw-close');await until('!document.querySelector(".pro-welcome")','cancel')
 ok((await profileList()).length===1,'cancelled new-profile wizard preserves single primary')
 await create();await until('!!document.querySelector(".pro-welcome[open]")','second wizard')
 await q('document.querySelector("#pw-name").value="Full fixture new";document.querySelector("#pw-name").dispatchEvent(new Event("input",{bubbles:true}))')
 await click('.po-provider-choice[data-provider=codex]');await click('.pa-choice[data-kind=mascot][data-value=spark]');await click('.pa-choice[data-kind=theme][data-value=rose]');await click('#pw-next');await click('#pw-next');await until('!!document.querySelector("#pw-routes input:checked")&&!document.querySelector("#pw-next").disabled','separate second route');await click('#pw-next');await click('#pw-verify')
 await until('!document.querySelector("#pw-confirm").disabled','verified fixture proxy');ok((await profileList()).length===1,'authorized connection proof alone does not create')
 await click('#pw-confirm');await click('#pw-next');await until('!document.querySelector(".pro-welcome")','created')
 const rows=await profileList();ok(rows.length===2&&rows[1].name==='Full fixture new'&&rows[1].identity.mascot==='spark'&&rows[1].identity.theme==='rose'&&rows[1].desiredProvider==='codex'&&rows[0].name===first[0].name,'actual main IPC creates exactly one selected profile, unchanged primary')
 await until('document.querySelectorAll(".ccd-profile-card").length===2','actual refreshed roster')
 ok(await q('document.querySelector(".ccd-profile-card:not([data-profile-id=primary]) .pi-mascot").dataset.mascot==="spark"'),'new exact selected avatar appears in actual roster')
 ok(await q('document.querySelector("[data-profile-id=primary] .ccd-active-tasks").textContent.includes("Нет активных")'),'primary remains current with known empty tasks')
 ok(providerCalls===0,'no provider invocation by profile setup')
 let im=await win.webContents.capturePage();if(!im.isEmpty())fs.writeFileSync(path.join(home,'full-command.png'),im.toPNG())
 if(process.env.CHECK_PRIMARY_RESULT==='1'){
  await click('.command-center-dialog > header button');await until('!document.querySelector(".command-center-dialog").open','close command center')
  const created=await q('window.nest.call("chat:create",{root:'+JSON.stringify(project)+',title:"Primary result fixture chat",workMode:"code"})');assert(created.id)
  chooseFolder=other;await click('#folder');await until('document.querySelector("#activeProject")?.textContent.includes("Fixture Second Project")','switch to test second project')
  chooseFolder=project;await click('#folder');await until('document.querySelector("#activeProject")?.textContent.includes("NestDesk Projects")','return to test project')
  await until('[...document.querySelectorAll("#sessions .session button:first-child")].some(b=>b.textContent.includes("Primary result fixture chat"))','existing scoped chat visible')
  await q('[...document.querySelectorAll("#sessions .session button:first-child")].find(b=>b.textContent.includes("Primary result fixture chat")).click()')
  await until('!!document.querySelector("#sessions .session.selected")','selected real chat')
  await q('document.querySelector("#access").value="write";document.querySelector("#access").dispatchEvent(new Event("change",{bubbles:true}))')
  await wait(200);if(await q('!!document.querySelector("dialog[open] #decisionOK")'))await click('#decisionOK')
  await until('document.querySelector("#access").value==="write"','actual write mode')
  await sendPrompt('Create website fixture')
  await until('!!document.querySelector(".rc-contract[data-status=fulfilled]")','actual completed result contract')
  await until('!document.querySelector("#previewBox").hidden&&document.querySelector("#previewAddress").value.includes("primary-result.html")','same-chat actual auto-preview')
  ok(providerCalls===1&&await q('document.querySelector(".rc-contract[data-status=fulfilled]").textContent.includes("primary-result.html")'),'same-chat completed verified primary HTML auto-opened once')
  await sendPrompt('Render video fixture')
  await until('[...document.querySelectorAll(".rc-contract[data-status=fulfilled]")].some(x=>x.textContent.includes("primary-result.mp4"))','actual completed video result contract')
  await until('!document.querySelector("#previewBox").hidden&&document.querySelector("#previewAddress").value.includes("primary-result.mp4")','auto-preview replaces earlier website')
  ok(providerCalls===2,'second same-chat completed verified MP4 auto-opened')

 }

}
app.on('browser-window-created',(_,w)=>{if(win)return;win=w;win.hide();win.webContents.setBackgroundThrottling(false);win.webContents.once('did-finish-load',()=>{run().then(()=>finish(0),e=>finish(1,e))})});
app.whenReady().then(()=>session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_d,cb)=>cb({cancel:true}))).catch(e=>finish(1,e));
setTimeout(()=>finish(2,Error('Full app fixture timeout')),95000).unref();require(path.join(base,'main.js'));

