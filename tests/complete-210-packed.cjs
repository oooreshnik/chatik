'use strict'
// Full main/preload/compiled renderer polish smoke, synthetic userData/provider only.
const {app,session}=require('electron'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const repo=path.resolve(__dirname,'..'),manifest=require('../package.json')
const packed=process.env.CHECK_ASAR==='1',base=packed?path.join(repo,manifest.build.directories.output,'win-unpacked','resources','app.asar','main'):path.join(repo,'main')
const home=fs.mkdtempSync(path.join(fs.realpathSync.native(app.getPath('temp')),'chatik-complete-210-')),project=path.join(home,'NestDesk Projects')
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
cli.controller=()=>({stop(){},cancelLimits:async()=>{},selection:(model,effort)=>({model,effort}),busy:()=>false,async handle(op){if(op==='codex:limits')return [{kind:'primary',label:'5 часов',percent:84,until:Date.now()+122*60000}];if(op==='codex:models')return [{name:'Demo',model:'demo',efforts:['low','medium','high','xhigh']}];return status}})
require(path.join(base,'agents.js')).codex=({emit})=>{++providerCalls;emit({kind:'session',value:'fixture-polish-'+providerCalls});emit({kind:'text',value:'Synthetic completed'});return {done:Promise.resolve(''),stop(){},respond(){}}}
const engine=require(path.join(base,'engine.js'));engine.executable=()=>{throw Error('Real CLI disabled')};engine.start=()=>{throw Error('Real provider disabled')}
const wait=ms=>new Promise(r=>setTimeout(r,ms));let win,done=false,checks=[]
const check=(v,label)=>{assert(v,label);checks.push(label);console.log('PASS '+label)}
function finish(code,error){if(done)return;done=true;if(error)console.error(error.stack||error);fs.writeFileSync(path.join(home,'result.json'),JSON.stringify({passed:!code,checks,error:error?.message||null},null,2));process.exit(code)}
async function run(){
 const q=s=>win.webContents.executeJavaScript(s),click=s=>q('document.querySelector('+JSON.stringify(s)+').click()')
 const until=async(s,label,timeout=65000)=>{const end=Date.now()+timeout;while(Date.now()<end){if(await q(s))return;await wait(80)}throw Error('timeout '+label+' '+JSON.stringify(await q('({notice:document.querySelector("#notice")?.textContent,startup:document.querySelector("#startup")?.hidden,gate:document.querySelector("#gate")?.hidden,layout:document.querySelector(".layout")?.hidden,inert:document.querySelector(".layout")?.inert})')))}
 await until('!document.querySelector(".layout").hidden && document.querySelector("#startup").hidden && !document.querySelector(".layout").inert','fixture licensed')
 check((await q('window.nest.appInfo()')).version==='2.1.0','actual runtime version 2.1.0')
 await until('document.querySelector("#releaseHistoryOpen").textContent.includes("2.1.0")','exact version footer')
 check(await q('document.querySelector("#auth")!==document.querySelector("#releaseHistoryOpen")'),'settings remains separate')
 await click('#releaseHistoryOpen')
 check(await q('document.querySelector(".rh-dialog").open&&document.querySelector(".rh-current").textContent==="2.1.0"'),'actual history modal opens with exact version')
 check(await q('document.querySelectorAll(".rh-entry").length===56&&document.querySelector(".rh-entry").dataset.version==="2.1.0"&&[...document.querySelectorAll(".rh-entry")].at(-1).dataset.version==="0.1.0"'),'56 actual historical cards ordered newest to earliest')
 await q('const inp=document.querySelector(".rh-search");inp.value="0.1.0";inp.dispatchEvent(new Event("input",{bubbles:true}))')
 check(await q('document.querySelectorAll(".rh-entry").length===1&&document.querySelector(".rh-entry").dataset.version==="0.1.0"'),'actual history search')
 await q('document.querySelector(".rh-search").value="";document.querySelector(".rh-search").dispatchEvent(new Event("input",{bubbles:true}));const sel=document.querySelector(".rh-select");sel.value="candidate";sel.dispatchEvent(new Event("change",{bubbles:true}))')
 check(await q('[...document.querySelectorAll(".rh-entry")].every(e=>e.querySelector(".rh-candidate"))&&document.querySelectorAll(".rh-entry").length>=3'),'actual status filter')
 await click('.rh-tabs button:last-child')
 check(await q('!document.querySelector(".rh-roadmap").hidden&&document.querySelector(".rh-timeline").hidden&&document.querySelectorAll(".rh-plan").length===6'),'six future plans separate from implemented history')
 win.setContentSize(760,640);await wait(150)
 check(await q('(()=>{const d=document.querySelector(".rh-dialog"),r=d.getBoundingClientRect();return r.width<=innerWidth&&r.height<=innerHeight&&r.left>=0&&r.top>=0})()'),'history fits compact Electron window')
 await click('.rh-close');check(await q('!document.querySelector(".rh-dialog").open'),'actual close')
 await click('#modeCatalogOpen')
 await until('document.querySelector(".mc-page")?.open&&document.querySelectorAll(".mc-card").length>=29','actual mode catalog opens')
 check(await q('document.querySelectorAll(".mc-card").length===29&&document.querySelectorAll(".mc-card[data-kind=planned]").length===26&&document.querySelectorAll(".mc-card[data-kind=integrated]").length===3'),'ordinary profile: 29 visible cards, 26 planned, 3 integrated')
 check(await q('document.querySelectorAll(".mc-hero-art[data-hero-id]").length===29&&new Set([...document.querySelectorAll(".mc-hero-art[data-hero-id]")].map(x=>x.dataset.heroId)).size===29&&document.querySelectorAll(".mc-hero-poster").length===29'),'29 distinct actual local hero assets in ordinary catalog')
 const beforeMode=await q('document.querySelector("#ndWorkMode").value')
 await q('document.querySelector(".mc-card[data-kind=planned] .mc-card-select").click()')
 await until('!document.querySelector(".mc-detail").hidden','planned detail')
 check(await q('document.querySelector("#ndWorkMode").value')===beforeMode,'planned card only opens information, no mode change')
 await click('.mc-detail .mc-back')
 check(await q('document.querySelectorAll(".mc-card").length===29'),'returns to catalog')
 await q('document.querySelector(".mc-page").close()')
 await click('#mainCodexAction');await wait(250);if(await q('!!document.querySelector("dialog[open] #decisionOK")'))await click('#decisionOK')
 await until('!document.querySelector("#brandVoiceOpen").disabled','brand voice available')
 await q('window.fixtureMicRequests=0;Object.defineProperty(navigator,"mediaDevices",{configurable:true,value:{getUserMedia:async()=>{window.fixtureMicRequests++;throw Error("Mic forbidden by fixture")}}})')
 await click('#brandVoiceOpen')
 await until('document.querySelector("#assistantLiveDialog").open','actual brand opens voice')
 check(await q('window.fixtureMicRequests===0'),'brand opens assistant without microphone')
 await q('document.querySelector("#assistantLiveDialog").close()')
 await until('document.querySelector("#meterShort .codex-compact-percent")?.textContent==="16%"&&!!document.querySelector("#meterShort .codex-reset-time")','actual fresh 5-hour quota compact countdown')
 check(await q('document.querySelector("#meterShort .codex-reset-time").textContent.includes("2 ч")&&document.querySelector("#meters").getAttribute("aria-label").includes("до сброса")'),'actual quota countdown and accessible label')
 await q('document.getElementById("prompt").value="Создай игру в Godot";document.getElementById("prompt").dispatchEvent(new Event("input",{bubbles:true}))')
 await until('!document.querySelector(".mode-router-hint")?.hidden&&document.querySelector(".mode-router-hint strong")?.textContent.includes("Game Studio")','actual mode recommendation')
 check(await q('document.getElementById("prompt").value==="Создай игру в Godot"&&document.getElementById("ndWorkMode").value==="code"'),'mode recommendation preserves draft and does not auto-switch')
 await click('.mode-router-hint .mr-dismiss')
 check(await q('document.querySelector(".mode-router-hint").hidden'),'manual correction keeps current mode')
 check(providerCalls===0,'no provider calls')
}
app.on('browser-window-created',(_,w)=>{if(win)return;win=w;win.webContents.on('console-message',(_event,level,message)=>{if(level>=2) console.log('RENDERER',level,message)});win.hide();win.webContents.setBackgroundThrottling(false);win.webContents.once('did-finish-load',()=>{run().then(()=>finish(0),e=>finish(1,e))})})
app.whenReady().then(()=>session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_d,cb)=>cb({cancel:true}))).catch(e=>finish(1,e))
setTimeout(()=>finish(2,Error('full polish fixture timeout')),125000).unref()
require(path.join(base,'main.js'))
