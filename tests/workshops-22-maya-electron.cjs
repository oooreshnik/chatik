'use strict';
// Actual application entry point, synthetic license/provider; exact authorized gallery copied read-only.
process.env.CHATIK_INTERNAL_NEUROOFFICE='0';
const {app,session,dialog}=require('electron'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const repo=path.resolve(__dirname,'..'),manifest=require('../package.json'),packed=process.env.CHECK_ASAR==='1';
const base=packed?path.join(repo,manifest.build.directories.output,'win-unpacked','resources','app.asar','main'):path.join(repo,'main');
const home=fs.mkdtempSync(path.join(fs.realpathSync.native(app.getPath('temp')),'chatik22-maya-workshop-full-')),project=path.join(home,'NestDesk Projects');
fs.mkdirSync(project);const other=path.join(home,'Fixture Second Project');fs.mkdirSync(other);let chooseFolder=other;dialog.showOpenDialog=async()=>({canceled:false,filePaths:[chooseFolder]});fs.mkdirSync(path.join(home,'sessionData'));app.setPath('userData',home);app.setPath('documents',home);app.setPath('sessionData',path.join(home,'sessionData'));
app.commandLine.appendSwitch('disable-background-networking');app.commandLine.appendSwitch('disable-gpu');
if(process.env.QA23){
 app.commandLine.appendSwitch('force-prefers-reduced-motion')
 app.commandLine.appendSwitch('force-device-scale-factor','1')
}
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
const cli=require(path.join(base,'codex.js')),status={installed:true,managed:true,version:'0.180.0',signed:process.env.QA23!=='cli'};
cli.binary=()=> 'fixture';cli.status=async()=>status;
cli.controller=()=>({stop(){},cancelLimits:async()=>{},selection:(model,effort)=>({model,effort}),busy:()=>false,async handle(op){if(op==='codex:login'&&process.env.QA23==='cli'){status.signed=true;return status}if(op==='codex:limits')return [{kind:'primary',label:'5 часов',percent:84,until:Date.now()+122*60000}];if(op==='codex:models')return [{name:'Demo',model:'demo',efforts:['low','medium','high','xhigh']}];return status}});
let providerCalls=0;require(path.join(base,'agents.js')).codex=({emit,cwd,prompt,writable})=>{++providerCalls;const turn='fixture-turn-'+providerCalls,thread='fixture-thread';emit({kind:'session',value:thread});emit({kind:'provider-turn',threadId:thread,turnId:turn});
 if(process.env.CHECK_PRIMARY_RESULT==='1'&&prompt.includes('Create website fixture')){assert.equal(path.resolve(cwd),path.resolve(project));assert(writable,'fixture requires explicit write');fs.writeFileSync(path.join(cwd,'primary-result.html'),'<html><body><h1>Primary result fixture</h1></body></html>');emit({kind:'text',value:'Synthetic complete.\nCHATIK_PRIMARY_RESULT: {"kind":"website","path":"primary-result.html"}'});emit({kind:'provider-terminal',threadId:thread,turnId:turn,status:'completed',terminal:true})}else if(process.env.CHECK_PRIMARY_RESULT==='1'&&prompt.includes('Render video fixture')){assert.equal(path.resolve(cwd),path.resolve(project));assert(writable);fs.writeFileSync(path.join(cwd,'primary-result.mp4'),Buffer.from('AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAAN1bW9vdgAAAGxtdmhkAAAAAAAAAAAAAAAAAAAD6AAAAfQAAQAAAQAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAqB0cmFrAAAAXHRraGQAAAADAAAAAAAAAAAAAAABAAAAAAAAAfQAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAEAAAABAAAAAAAAkZWR0cwAAABxlbHN0AAAAAAAAAAEAAAH0AAAIAAABAAAAAAIYbWRpYQAAACBtZGhkAAAAAAAAAAAAAAAAAAAoAAAAFABVxAAAAAAALWhkbHIAAAAAAAAAAHZpZGUAAAAAAAAAAAAAAABWaWRlb0hhbmRsZXIAAAABw21pbmYAAAAUdm1oZAAAAAEAAAAAAAAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwgAAAAAQAAAYNzdGJsAAAAv3N0c2QAAAAAAAAAAQAAAK9hdmMxAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAEAAQABIAAAASAAAAAAAAAABFExhdmM2My4xLjEwMiBsaWJ4MjY0AAAAAAAAAAAAAAAAGP//AAAANWF2Y0MBZAAK/+EAGGdkAAqs2UQmwEQAAAMABAAAAwBQPEiWWAEABmjr48siwP34+AAAAAAQcGFzcAAAAAEAAAABAAAAFGJ0cnQAAAAAAAAw8AAAAAAAAAAYc3R0cwAAAAAAAAABAAAABQAABAAAAAAUc3RzcwAAAAAAAAABAAAAAQAAADhjdHRzAAAAAAAAAAUAAAABAAAIAAAAAAEAABQAAAAAAQAACAAAAAABAAAAAAAAAAEAAAQAAAAAHHN0c2MAAAAAAAAAAQAAAAEAAAAFAAAAAQAAAChzdHN6AAAAAAAAAAAAAAAFAAAC3QAAAA4AAAAMAAAADAAAAAwAAAAUc3RjbwAAAAAAAAABAAADpQAAAGF1ZHRhAAAAWW1ldGEAAAAAAAAAIWhkbHIAAAAAAAAAAG1kaXJhcHBsAAAAAAAAAAAAAAAALGlsc3QAAAAkqXRvbwAAABxkYXRhAAAAAQAAAABMYXZmNjMuMS4xMDIAAAAIZnJlZQAAAxdtZGF0AAACrgYF//+q3EXpvebZSLeWLNgg2SPu73gyNjQgLSBjb3JlIDE2NSByMzIyMyAwNDgwY2IwIC0gSC4yNjQvTVBFRy00IEFWQyBjb2RlYyAtIENvcHlsZWZ0IDIwMDMtMjAyNSAtIGh0dHA6Ly93d3cudmlkZW9sYW4ub3JnL3gyNjQuaHRtbCAtIG9wdGlvbnM6IGNhYmFjPTEgcmVmPTMgZGVibG9jaz0xOjA6MCBhbmFseXNlPTB4MzoweDExMyBtZT1oZXggc3VibWU9NyBwc3k9MSBwc3lfcmQ9MS4wMDowLjAwIG1peGVkX3JlZj0xIG1lX3JhbmdlPTE2IGNocm9tYV9tZT0xIHRyZWxsaXM9MSA4eDhkY3Q9MSBjcW09MCBkZWFkem9uZT0yMSwxMSBmYXN0X3Bza2lwPTEgY2hyb21hX3FwX29mZnNldD0tMiB0aHJlYWRzPTIgbG9va2FoZWFkX3RocmVhZHM9MSBzbGljZWRfdGhyZWFkcz0wIG5yPTAgZGVjaW1hdGU9MSBpbnRlcmxhY2VkPTAgYmx1cmF5X2NvbXBhdD0wIGNvbnN0cmFpbmVkX2ludHJhPTAgYmZyYW1lcz0zIGJfcHlyYW1pZD0yIGJfYWRhcHQ9MSBiX2JpYXM9MCBkaXJlY3Q9MSB3ZWlnaHRiPTEgb3Blbl9nb3A9MCB3ZWlnaHRwPTIga2V5aW50PTI1MCBrZXlpbnRfbWluPTEwIHNjZW5lY3V0PTQwIGludHJhX3JlZnJlc2g9MCByY19sb29rYWhlYWQ9NDAgcmM9Y3JmIG1idHJlZT0xIGNyZj0yMy4wIHFjb21wPTAuNjAgcXBtaW49MCBxcG1heD02OSBxcHN0ZXA9NCBpcF9yYXRpbz0xLjQwIGFxPTE6MS4wMACAAAAAJ2WIhAAQ//7mwPmWVQ1Xf/1pPSv4zSLlJeKSOrCiJeV3ezaG+F4beQAAAApBmiRsQ3/+p4+IAAAACEGeQniHfwW9AAAACAGeYXRDfwd8AAAACAGeY2pDfwd9','base64'));emit({kind:'text',value:'Synthetic complete.\nCHATIK_PRIMARY_RESULT: {"kind":"video","path":"primary-result.mp4"}'});emit({kind:'provider-terminal',threadId:thread,turnId:turn,status:'completed',terminal:true})}else emit({kind:'text',value:'Synthetic reply '+providerCalls+' [Gallery](gallery.html)'});
 return {done:Promise.resolve(''),stop(){},respond(){}}};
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
  const deadline=Date.now()+14000
  while(providerCalls===count&&Date.now()<deadline)await wait(100)
  if(providerCalls!==count+1)throw Error('Composer launch unconfirmed '+JSON.stringify(await q('({toast:document.querySelector("#toast")?.textContent,prompt:document.querySelector("#prompt")?.value,agent:document.querySelector("#agent")?.value,access:document.querySelector("#access")?.value,sendDisabled:document.querySelector("#send")?.disabled,limitsDisabled:document.querySelector("#loadUsage")?.disabled,dialog:document.querySelector("dialog[open]")?.textContent?.slice(0,500)})')))
 }
 const create=()=>q('[...document.querySelectorAll(".ccd button")].find(x=>x.textContent.includes("Создать профиль")).click()')
 const profileList=()=>q('window.nest.workingProfiles("list",{}).then(x=>x.profiles)')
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
 const scenario=process.env.QA23==='office'?'./office-23.cjs':process.env.QA23?'./review-23.cjs':'./workshops-22-maya-scenario.cjs'
 await require(scenario)({win,q,click,until,wait,ok,repo,packed,home})
}
app.on('browser-window-created',(_,w)=>{if(win)return;win=w;win.webContents.on('console-message',(_,level,msg)=>{if(level>=2)console.log(msg.slice(0,170))});win.hide();win.webContents.setBackgroundThrottling(false);win.webContents.once('did-finish-load',()=>{run().then(()=>finish(0),e=>finish(1,e))})});
app.whenReady().then(()=>session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_d,cb)=>cb({cancel:true}))).catch(e=>finish(1,e));
setTimeout(()=>finish(2,Error('Full app fixture timeout')),245000).unref();require(path.join(base,'main.js'));

