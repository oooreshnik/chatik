'use strict'
// Full main/preload/compiled renderer voice smoke, synthetic userData/provider only.
const {app,session}=require('electron'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const repo=path.resolve(__dirname,'..'),manifest=require('../package.json')
// QA-only selection of a direct project release directory. Never inspect an
// installed app or follow a reparse point outside the verified build.
function releaseOutput(root,manifest,disk){
 const name=process.env.QA_RELEASE_DIR??manifest.build.directories.output
 assert(typeof name==='string'&&/^release-310-preview1(?:-[A-Za-z0-9][A-Za-z0-9._-]{0,80})?$/.test(name),'QA_RELEASE_DIR must be a direct 3.1 release directory name')
 const realRoot=disk.realpathSync.native(root),out=path.join(realRoot,name)
 assert.equal(path.dirname(out),realRoot)
 for(const dir of [out,path.join(out,'win-unpacked'),path.join(out,'win-unpacked','resources')]){
  const st=disk.lstatSync(dir)
  assert(st.isDirectory()&&!st.isSymbolicLink(),'Invalid release directory: '+dir)
  assert.equal(disk.realpathSync.native(dir),dir,'Release path redirects through a link')
 }
 const archive=path.join(out,'win-unpacked','resources','app.asar'),st=disk.lstatSync(archive)
 assert(st.isFile()&&!st.isSymbolicLink()&&disk.realpathSync.native(archive)===archive,'Expected physical release ASAR')
 return out
}
const packed=process.env.CHECK_ASAR==='1',base=packed?path.join(releaseOutput(repo,manifest,require('original-fs')),'win-unpacked','resources','app.asar','main'):path.join(repo,'main')
delete process.env.NESTDESK_LOGIN_TARGET
const home=fs.mkdtempSync(path.join(fs.realpathSync.native(app.getPath('temp')),'chatik-entry-31-')),project=path.join(home,'NestDesk Projects')
app.setPath('appData',home);app.setPath('home',home);process.env.CODEX_HOME=path.join(home,'empty-codex');fs.mkdirSync(project);fs.mkdirSync(path.join(home,'sessionData'));app.setPath('userData',home);app.setPath('documents',home);app.setPath('sessionData',path.join(home,'sessionData'))
app.commandLine.appendSwitch('disable-background-networking');app.commandLine.appendSwitch('disable-gpu')
fs.writeFileSync(path.join(project,'project.godot'),'[application]\n')
fs.writeFileSync(path.join(home,'settings.json'),JSON.stringify({licenseKey:'fixture-license',dolphinTokenEnc:'plain:fixture-token'}))
let providerCalls=0
require('node:net').Socket.prototype.connect=function(){throw Error('Network disabled for fixture')}
global.fetch=async()=>{throw Error('Network disabled for fixture')}
const setupPath=require.resolve(path.join(base,'setup.js')),realSetup=require(setupPath)
const fixture={ok:true,license:{devices_used:1,devices_limit:2,plan:'pro',expires_at:'2030-01-01'},profile:{country_name:'Netherlands',timezone:'Europe/Amsterdam',locale:'nl_NL'},proxy:{host:'127.0.0.1',type:'http',port:1,login:'fixture',password:'only-test-secret'}}
const routesFixture=require('./fixture-routes-22.cjs')(fixture,'NL')
require(path.join(base,'proxy-connection-check.js')).probeProxy=async()=>({ok:true,country:'NL'})
require.cache[setupPath].exports=opts=>realSetup({...opts,proOnboarding:{...opts.proOnboarding,...routesFixture},validate:async key=>key==='fixture-license'?fixture:{ok:false},run:async()=>({out:'Dolphin Anty'}),fetchJson:async(_,x)=>({status:200,body:{success:JSON.parse(x.body).token==='fixture-token'}})})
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
 const until=async(s,label,timeout=25000)=>{const end=Date.now()+timeout;while(Date.now()<end){if(await q(s))return;await wait(80)}throw Error('timeout '+label+' '+JSON.stringify(await q('({notice:document.querySelector("#notice")?.textContent,startup:document.querySelector("#startup")?.hidden,gate:document.querySelector("#gate")?.hidden,layout:document.querySelector(".layout")?.hidden,inert:document.querySelector(".layout")?.inert})')))}
 await until('!document.querySelector(".layout").hidden && document.querySelector("#startup").hidden && !document.querySelector(".layout").inert','fixture licensed')

 check((await q('window.nest.appInfo()')).version===manifest.version,'exact preview version')
 await click('#mainCodexAction');await wait(300)
 if(await q('!!document.querySelector("dialog[open] #decisionOK")'))await click('#decisionOK')
 await until('!document.querySelector("#brandVoiceOpen").disabled','brand voice available',15000)
 await q('window.fixtureMicRequests=0;Object.defineProperty(navigator,"mediaDevices",{configurable:true,value:{getUserMedia:async()=>{window.fixtureMicRequests++;throw Error("Mic forbidden by fixture")}}})')
 await q('document.getElementById("prompt").value="Сохранить черновик";document.getElementById("prompt").dispatchEvent(new Event("input",{bubbles:true}))')
 await click('#brandVoiceOpen')
 await until('document.querySelector("#assistantLiveDialog").open&&!document.querySelector(".vd").hidden','actual voice desk',12000)
 check(await q('window.fixtureMicRequests===0'),'no implicit microphone')
 win.setMinimumSize(340,600)
 for(const width of [1280,360]){
  win.setContentSize(width,760)
  await wait(500)
  const shot=await win.webContents.capturePage()
  fs.writeFileSync(path.join(repo,'qa31','entry-'+width+'.png'),shot.toPNG())
  check(await q('document.querySelector(".vd form").scrollWidth<=document.querySelector(".vd form").clientWidth'),'voice form fits '+width)
 }
 await click('.al-close')
 check(await q('document.getElementById("prompt").value==="Сохранить черновик"'),'draft preserved')
 check(providerCalls===0,'no provider calls')
}
app.on('browser-window-created',(_,w)=>{if(win)return;win=w;win.webContents.on('console-message',(_event,level,message)=>{if(level>=2) console.log('RENDERER',level,message)});win.hide();win.webContents.setBackgroundThrottling(false);win.webContents.once('did-finish-load',()=>{run().then(()=>finish(0),e=>finish(1,e))})})
app.whenReady().then(()=>session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_d,cb)=>cb({cancel:true}))).catch(e=>finish(1,e))
setTimeout(()=>finish(2,Error('full voice fixture timeout')),60000).unref()
require(path.join(base,'main.js'))
