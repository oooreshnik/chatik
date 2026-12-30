'use strict';
// Actual application entry point, synthetic license/provider; exact authorized gallery copied read-only.
process.env.CHATIK_INTERNAL_NEUROOFFICE='0';
const {app,session,safeStorage}=require('electron'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const repo=path.resolve(__dirname,'..'),manifest=require('../package.json'),packed=process.env.CHECK_ASAR==='1';
const base=packed?path.join(repo,manifest.build.directories.output,'win-unpacked','resources','app.asar','main'):path.join(repo,'main');
const home=fs.mkdtempSync(path.join(fs.realpathSync.native(app.getPath('temp')),'chatik21-split-full-')),project=path.join(home,'NestDesk Projects');
fs.mkdirSync(project);fs.mkdirSync(path.join(home,'sessionData'));app.setPath('userData',home);app.setPath('documents',home);app.setPath('sessionData',path.join(home,'sessionData'));
app.commandLine.appendSwitch('disable-background-networking');app.commandLine.appendSwitch('disable-gpu');
const gallery=process.env.CHECK_GALLERY==='1',galleryPath=process.env.CHATIK_GALLERY_FIXTURE||'';
if(gallery&&!galleryPath)throw Error('Set CHATIK_GALLERY_FIXTURE to an authorized local gallery HTML fixture.');
if(gallery)fs.copyFileSync(galleryPath,path.join(project,'gallery.html'));else fs.writeFileSync(path.join(project,'gallery.html'),'<html><body><h1>Local preview fixture</h1></body></html>');
fs.writeFileSync(path.join(home,'settings.json'),JSON.stringify({licenseKey:'fixture-license',dolphinTokenEnc:'plain:fixture-token'}));
const setupPath=require.resolve(path.join(base,'setup.js')),realSetup=require(setupPath);
const fixture={ok:true,license:{devices_used:1,devices_limit:2,plan:'pro',expires_at:'2030-01-01'},profile:{country_name:'Netherlands',timezone:'Europe/Amsterdam',locale:'nl_NL'},proxy:{host:'127.0.0.1',type:'http',port:1,login:'fixture',password:'only-test-secret'}};
require.cache[setupPath].exports=opts=>realSetup({...opts,validate:async key=>key==='fixture-license'?fixture:{ok:false},run:async()=>({out:'Dolphin Anty'}),fetchJson:async(_,x)=>({status:200,body:{success:JSON.parse(x.body).token==='fixture-token'}})});
require(path.join(base,'proxy-connection-check.js')).probeProxy=async()=>({ok:true,country:'NL'});
require(path.join(base,'route.js')).via=async()=>({status:200,text:async()=>''});
const cli=require(path.join(base,'codex.js')),status={installed:true,managed:true,version:'0.180.0',signed:true};
cli.binary=()=> 'fixture';cli.status=async()=>status;
cli.controller=()=>({stop(){},cancelLimits:async()=>{},selection:(model,effort)=>({model,effort}),busy:()=>false,async handle(op){if(op==='codex:limits')return [{kind:'primary',label:'5 часов',percent:84,until:Date.now()+122*60000}];if(op==='codex:models')return [{name:'Demo',model:'demo',efforts:['low','medium','high','xhigh']}];return status}});
let providerCalls=0;require(path.join(base,'agents.js')).codex=({emit})=>{++providerCalls;const thread='fixture-split-'+providerCalls,turn='fixture-turn-'+providerCalls;emit({kind:'session',value:thread});emit({kind:'provider-turn',threadId:thread,turnId:turn});emit({kind:'text',value:'Synthetic reply '+providerCalls+' [Gallery](gallery.html)'});emit({kind:'provider-terminal',threadId:thread,turnId:turn,status:'completed',terminal:true});return {done:Promise.resolve(''),stop(){},respond(){}}};
const engine=require(path.join(base,'engine.js'));engine.executable=()=>{throw Error('Real CLI disabled')};engine.start=()=>{throw Error('Real provider disabled')};
let win,done=false,checks=[];const wait=ms=>new Promise(r=>setTimeout(r,ms));
function finish(code,error){if(done)return;done=true;fs.writeFileSync(path.join(home,'result.json'),JSON.stringify({passed:!code,checks,error:error?.stack},null,2));if(error)console.error(error);console.log(home);process.exit(code)}
const ok=(cond,label)=>{assert(cond,label);checks.push(label);console.log('PASS '+label)}
async function run(){
 const q=s=>win.webContents.executeJavaScript(s),click=s=>q('document.querySelector('+JSON.stringify(s)+').click()');
 const until=async(s,label,time=20000)=>{const end=Date.now()+time;while(Date.now()<end){if(await q(s))return;await wait(80)}throw Error('timeout '+label+' '+JSON.stringify(await q('({text:document.querySelector("#toast")?.textContent,dialog:document.querySelector("dialog[open]")?.textContent?.slice(0,200),status:document.querySelector("#previewStatus")?.textContent,console:document.querySelector("#previewLog")?.textContent})')))};
 const send=async text=>{const before=providerCalls;await q("document.querySelector('#prompt').value="+JSON.stringify(text)+";document.querySelector('#composer').requestSubmit()");const end=Date.now()+12000;while(providerCalls===before&&Date.now()<end)await wait(80);assert.equal(providerCalls,before+1);await until('document.querySelector("#activity").hidden','reply finished')};
 await until('!document.querySelector(".layout").hidden&&document.querySelector("#startup").hidden&&!document.querySelector(".layout").inert','fixture licensed',35000);console.log('READY: actual licensed synthetic workspace');
 await until('!document.querySelector("#mainCodexAction").hidden','local entry');await click('#mainCodexAction');await wait(180);if(await q('!!document.querySelector("dialog[open] #decisionOK")'))await click('#decisionOK');await until('!document.querySelector("#assistantLiveButton").hidden','local Codex ready');console.log('READY: actual local Codex fixture');
 await until('document.querySelectorAll(".session").length===2','two stored synthetic chats');
 await q('[...document.querySelectorAll(".session button")].find(x=>x.textContent.trim().includes("Synthetic Beta")).click()');
 await until('document.querySelector("#messages").textContent.includes("Synthetic Beta chat")','Beta selected');
 await q("document.querySelector('#prompt').value='Second draft';document.querySelector('#prompt').dispatchEvent(new Event('input',{bubbles:true}))");
 await until('!document.querySelector("#splitWorkspaceOpen").disabled','split button current scope');await click('#splitWorkspaceOpen');await until('!document.querySelector(".sw-secondary").hidden','side pane');
 ok(await q('document.querySelector(".sw-transcript").textContent.includes("Synthetic Alpha chat")&&document.querySelector("#prompt").value==="Second draft"'),'actual split shows other saved chat without disrupting draft');
 await click('.sw-swap');await until('document.querySelector(".sw-primary-head").textContent.includes("Synthetic Alpha")||document.querySelector(".sw-transcript").textContent.includes("Synthetic Beta chat")','actual swap');
 await q("document.querySelector('#prompt').value='First draft';document.querySelector('#prompt').dispatchEvent(new Event('input',{bubbles:true}))");
 await click('.sw-swap');await until('document.querySelector("#prompt").value==="Second draft"','actual draft restored');
 ok(providerCalls===0,'split swap made no provider calls');
 await q('document.querySelector("[aria-label=\\"Тип второй панели\\"]").value="preview";document.querySelector("[aria-label=\\"Тип второй панели\\"]").dispatchEvent(new Event("change",{bubbles:true}))');
 await until('document.querySelector(".layout").classList.contains("paired")&&!document.querySelector("#design").hidden','real legacy editor pair');
 ok(await q('document.querySelector(".sw-secondary").hidden&&document.querySelector("#prompt").value==="Second draft"'),'existing real editor pair, no duplicate composer');
 await q('document.querySelector("[data-page=code]").click();document.querySelector("#prompt").value=""');
 await q('Array.from(document.querySelectorAll("#messages a[role=button]")).find(a=>a.textContent==="Gallery").click()');
 await until('document.querySelector(".fileTab.active")?.textContent.includes("gallery.html")','actual local gallery tab');
 if(gallery){
  await until('!!document.querySelector("dialog[open] #decisionOK")','explicit JS permission');await click('#decisionOK');
  await until('document.querySelector("#preview").getAttribute("sandbox")==="allow-scripts"','script-only sandbox');
  let frame;for(let i=0;i<100;i++){frame=win.webContents.mainFrame.frames.find(f=>f.url.includes('preview-shell'));if(frame){try{if(await frame.executeJavaScript('document.querySelectorAll("#grid svg").length>0'))break}catch{}}await wait(100)}
  assert(frame,'preview sandbox frame exists');const snapshot=await frame.executeJavaScript('({svgs:document.querySelectorAll("#grid svg").length,cards:document.querySelectorAll("#grid article").length})');
  ok(snapshot.svgs>0&&snapshot.cards===30,'authorized exact gallery renders actual SVG player and all thirty cards');
  await wait(900);const first=await frame.executeJavaScript('document.querySelector("#grid svg").outerHTML');await wait(500);let second=await frame.executeJavaScript('document.querySelector("#grid svg").outerHTML');
  if(first===second){await frame.executeJavaScript('document.querySelector("#toggle").click();document.querySelector("#toggle").click();void 0');await wait(500);second=await frame.executeJavaScript('document.querySelector("#grid svg").outerHTML')}
  ok(first!==second,'actual varying SVG animation frames (explicit gallery Play/Pause when needed)');
  await frame.executeJavaScript('document.querySelector("#grid article .tile").click();void 0');await wait(500);
  const a=await frame.executeJavaScript('document.querySelector("#big svg")?.outerHTML||""');await frame.executeJavaScript('document.querySelector("#seek").value="100";document.querySelector("#seek").dispatchEvent(new Event("input",{bubbles:true}));void 0');await wait(140);
  const b=await frame.executeJavaScript('document.querySelector("#big svg")?.outerHTML||""');ok(a.length>0&&a!==b,'actual modal SVG frame changes on seek');
  ok(await q('document.querySelector("#preview").getAttribute("sandbox")==="allow-scripts"&&!document.querySelector("#preview").getAttribute("sandbox").includes("allow-same-origin")'),'no broadened iframe permissions');
 }else{await until('document.querySelector("#preview").srcdoc.includes("Local preview fixture")','actual local preview');ok(true,'actual static preview preserved')}
}
app.on('browser-window-created',(_,w)=>{if(win)return;win=w;win.hide();win.webContents.setBackgroundThrottling(false);win.webContents.once('did-finish-load',()=>{run().then(()=>finish(0),e=>finish(1,e))})});
app.whenReady().then(()=>{
 const now=Date.now(),chats=[{id:'fixture-beta',title:'Synthetic Beta',root:project,workMode:'code',codexAccess:'read',time:now+1,messages:[{role:'user',text:'Synthetic Beta chat'},{role:'assistant',label:'Fixture agent',provider:'codex',text:'Synthetic reply Beta [Gallery](gallery.html)',elapsed:100}]},{id:'fixture-alpha',title:'Synthetic Alpha',root:project,workMode:'code',codexAccess:'read',time:now,messages:[{role:'user',text:'Synthetic Alpha chat'},{role:'assistant',label:'Fixture agent',provider:'codex',text:'Synthetic reply Alpha',elapsed:100}]}];
 if(!safeStorage.isEncryptionAvailable())throw Error('Synthetic secure storage unavailable');
 fs.writeFileSync(path.join(home,'workspace-v1.bin'),safeStorage.encryptString(JSON.stringify({projects:[project],root:project,chats,model:'auto',theme:'dark',shell:'cmd'})));
 session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_d,cb)=>cb({cancel:true}));
 }).catch(e=>finish(1,e));
setTimeout(()=>finish(2,Error('Full app fixture timeout')),60000).unref();require(path.join(base,'main.js'));

