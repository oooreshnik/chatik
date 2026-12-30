'use strict'
// Full actual Light gate, settings and brand; isolated synthetic license/account.
const {app,session}=require('electron'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const repo=path.resolve(__dirname,'..'),manifest=require('../package.json'),packed=process.env.CHECK_ASAR==='1',base=packed?path.join(repo,manifest.build.directories.output,'win-unpacked','resources','app.asar','main'):path.join(repo,'main')
const temp=fs.realpathSync.native(app.getPath('temp')),home=fs.mkdtempSync(path.join(temp,'chatik-lite-settings-brand-'))
app.setPath('userData',home);app.setPath('documents',home);const mediaCache=path.join(home,'sessionData');fs.mkdirSync(mediaCache);app.setPath('sessionData',mediaCache)
app.commandLine.appendSwitch('disable-background-networking');app.commandLine.appendSwitch('disable-gpu');app.commandLine.appendSwitch('disable-http-cache')
fs.writeFileSync(path.join(home,'settings.json'),JSON.stringify({licenseKey:'fixture-license',dolphinTokenEnc:'plain:fixture-token'}))
const usage={enabled:true,daily:20,monthly:300,today:1,period:1,reset:1900000000,cost:{flash:1},capabilities:{stream:'ndjson-v1',artifacts:'manifest-v1'}}
const fixture={ok:true,license:{devices_used:1,devices_limit:1,plan:'light',expires_at:'2030-01-01'},profile:{country_name:'Fixture',timezone:'Europe/Amsterdam',locale:'nl_NL'},proxy:{host:'127.0.0.1',type:'http',port:1,login:'fixture',password:'only-test-secret'},light:{account:'a'.repeat(24),token:'private',usage}}
const setupPath=require.resolve(path.join(base,'setup.js')),realSetup=require(setupPath)
require.cache[setupPath].exports=opts=>realSetup({...opts,validate:async key=>key==='fixture-license'?fixture:{ok:false},run:async()=>({out:'fixture'}),fetchJson:async()=>({status:200,body:{success:true}})})
let modelCalls=0
require(path.join(base,'route.js')).via=async(_proxy,url,opts)=>{const pathname=new URL(url).pathname;if(pathname.includes('/v1/light/usage'))return {ok:true,status:200,contentType:'application/json',text:async()=>JSON.stringify({usage})};if(pathname.includes('/v1/light/')){modelCalls++;throw Error('Real provider forbidden in fixture')}return {status:200,text:async()=>''}}
const engine=require(path.join(base,'engine.js'));engine.executable=()=>{throw Error('Real CLI forbidden')};engine.start=()=>{throw Error('Real provider forbidden')}
let win,done=false,checks=[]
const wait=ms=>new Promise(r=>setTimeout(r,ms)),check=(v,label)=>{assert(v,label);checks.push(label);console.log('PASS '+label)}
function finish(code,e){if(done)return;done=true;if(e)console.error(e.stack||e);fs.writeFileSync(path.join(home,'result.json'),JSON.stringify({passed:!code,checks,error:e?.message||null,home,modelCalls},null,2));console.log('Evidence: '+home);process.exit(code)}
async function run(){
 const js=s=>win.webContents.executeJavaScript(s),click=s=>js('document.querySelector('+JSON.stringify(s)+').click()'),ipc=(op,a={})=>js('window.nest.call('+JSON.stringify(op)+','+JSON.stringify(a)+')')
 const until=async(expr,label,timeout=20000)=>{const end=Date.now()+timeout;while(Date.now()<end){if(await js(expr))return;await wait(100)}throw Error('Timeout: '+label+' '+JSON.stringify(await js('({brand:document.querySelector(".brand-title")?.textContent,dialog:document.querySelector("dialog[open]")?.textContent?.slice(0,200),status:document.querySelector("#startup")?.textContent?.slice(0,150),notice:document.querySelector("#notice")?.textContent,layoutHidden:document.querySelector(".layout")?.hidden,layoutInert:document.querySelector(".layout")?.inert})')))}
 await until('!document.querySelector(".layout").hidden && document.querySelector("#startup").hidden && !document.querySelector(".layout").inert','actual Lite license gate',40000)
 await until('document.querySelector("#rail .brand-title")?.textContent==="Чатик GPT Лайт"','actual Light brand')
 check(await js('document.querySelector(".brand-title").dataset.plan==="light"&&document.querySelector(".brand-title").getAttribute("aria-label")==="Чатик GPT Лайт"'),'actual Lite brand explicit and accessible')
 check(await js('!document.querySelector("#assistantLiveButton").hidden'),'actual Lite voice entry visible without starting microphone')
 await click('#openSettings');await until('document.querySelector("#settings").open','actual Lite settings dialog')
 await click('[data-settings-tab=appearance]');await until('document.querySelectorAll(".settings-palette-card").length===13','13 real palette cards')
 check(await js('document.querySelector("#settings").dataset.plan==="light"&&document.querySelectorAll(".settings-tab-icon svg").length===6'),'same actual settings shell and icons')
 for(const id of ['ice','ocean','sage','rose','dark']){
  await click('[data-palette='+id+']')
  const p=require('../main/theme-palettes').themePreference(id)
  await until('document.body.dataset.themeVariant==='+JSON.stringify(p.themeVariant)+'&&document.body.dataset.theme==='+JSON.stringify(p.theme),'actual selected '+id)
  const st=await ipc('state');check(st.theme===p.theme&&st.themeVariant===p.themeVariant,'actual Lite persisted '+id)
 }
 await click('[data-settings-tab=models]');check(await js('document.querySelector("#settingsModelsPane strong").textContent.includes("Лайт")&&document.querySelector("#settingsModelValue").textContent.includes("Чатик")'),'actual Light model and cost wording')
 check(await js('Array.from(document.querySelector("#settingsModelsPane").children).filter(n=>getComputedStyle(n).display!=="none").length===3'),'only actual model and limits settings')
 await click('[data-settings-tab=voice]');check(await js('document.querySelector("#settingsVoicePane h3").textContent==="Звуки"&&document.querySelector("#settingsAssistant").getClientRects().length===0&&document.querySelector("#settingsVoiceAction").getClientRects().length===0&&document.querySelector("#settingsCompletionSound").getClientRects().length>0'),'Pro voice tools hidden; common sound remains')
 await click('[data-settings-tab=account]');check(await js('["#workProfilesOption","#codexCard","#login","#proxySettings","#ssh"].every(s=>document.querySelector(s).getClientRects().length===0)&&document.querySelector("#reset").getClientRects().length>0'),'Pro profile/network/CLI hidden; subscription remains')
 await click('[data-settings-tab=files]');check(await js('document.querySelector("#settingsFiles").getClientRects().length>0&&!document.querySelector("#settingsFiles").closest(".settings-option").innerText.includes("MP4")'),'Lite permitted file tools and no false MP4 promise')
 await click('[data-settings-tab=appearance]');await wait(250);win.setContentSize(1000,700);await wait(250);await win.webContents.capturePage();await wait(100);fs.writeFileSync(path.join(home,'lite-settings-wide.png'),(await win.webContents.capturePage()).toPNG())
 await click('#closeSettings');check(modelCalls===0,'no language model calls during settings')
 console.log('ALL ACTUAL LITE BRAND AND SETTINGS CHECKS PASSED')
}
app.on('browser-window-created',(_,w)=>{if(win)return;win=w;win.hide();win.webContents.setBackgroundThrottling(false);win.webContents.once('did-finish-load',()=>{run().then(()=>finish(0),e=>finish(1,e))})})
app.whenReady().then(()=>session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_d,cb)=>cb({cancel:true}))).catch(e=>finish(1,e))
setTimeout(()=>finish(2,Error('Full Lite fixture timeout')),95000).unref()
require(path.join(base,'main.js'))
