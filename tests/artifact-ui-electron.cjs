
'use strict'
// Full main/preload/compiled renderer regression for artifact links. All files and profiles synthetic.
const {app,dialog,session}=require('electron'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{pathToFileURL}=require('node:url'),{execFileSync}=require('node:child_process')
const repo=path.resolve(__dirname,'..'),manifest=require('../package.json')
const packed=process.env.CHECK_ASAR==='1',base=packed?path.join(repo,manifest.build.directories.output,'win-unpacked','resources','app.asar','main'):path.join(repo,'main')
const temp=fs.realpathSync.native(app.getPath('temp')),home=fs.mkdtempSync(path.join(temp,'chatik-artifact-ui-'))
const project=path.join(home,'NestDesk Projects'),other=path.join(home,'Fixture Bound Project'),outside=path.join(home,'reports')
for(const d of [project,other,outside])fs.mkdirSync(d)
app.setPath('userData',home);app.setPath('documents',home)
const mediaCache=path.join(home,'sessionData');fs.mkdirSync(mediaCache);app.setPath('sessionData',mediaCache)
app.commandLine.appendSwitch('disable-background-networking');app.commandLine.appendSwitch('disable-gpu')
const exact=(head,bytes)=>head+' '.repeat(bytes-Buffer.byteLength(head))
const external=path.join(outside,'Report 外部.html')
fs.writeFileSync(external,exact('<html><body><h1>External one-file report</h1></body></html>',677454))
fs.writeFileSync(path.join(project,'report.html'),exact('<html><body><h1>Offline HTML report</h1><script>window.bad=true</script></body></html>',677454))
fs.writeFileSync(path.join(project,'report.md'),exact('# Offline Markdown report\n',58396))
fs.copyFileSync(path.join(project,'report.md'),path.join(other,'report.md'))
fs.writeFileSync(path.join(project,'local.png'),Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aPtgAAAAASUVORK5CYII=','base64'))
fs.writeFileSync(path.join(project,'large.txt'),'x'.repeat(1500001))
execFileSync(process.env.FFMPEG_EXE||'ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','color=c=red:s=64x64:r=10:d=0.5','-c:v','libx264','-pix_fmt','yuv420p','-movflags','+faststart','-y',path.join(project,'tiny.mp4')],{windowsHide:true,stdio:'ignore'})
fs.writeFileSync(path.join(home,'settings.json'),JSON.stringify({licenseKey:'fixture-license',dolphinTokenEnc:'plain:fixture-token'}))
let pickerCalls=0,choice=external,chooseFolder=other,providerCalls=0
dialog.showOpenDialog=async(_w,opts)=>{
 if(opts.properties.includes('openDirectory'))return chooseFolder?{canceled:false,filePaths:[chooseFolder]}:{canceled:true,filePaths:[]}
 ++pickerCalls
 return choice?{canceled:false,filePaths:[choice]}:{canceled:true,filePaths:[]}
}
const wait=ms=>new Promise(r=>setTimeout(r,ms))
const setupPath=require.resolve(path.join(base,'setup.js')),realSetup=require(setupPath)
const fixture={ok:true,license:{devices_used:1,devices_limit:2,plan:'pro',expires_at:'2030-01-01'},profile:{country_name:'Нидерланды',timezone:'Europe/Amsterdam',locale:'nl_NL'},proxy:{host:'127.0.0.1',type:'http',port:1,login:'fixture',password:'only-test-secret'}}
require.cache[setupPath].exports=opts=>realSetup({...opts,validate:async key=>key==='fixture-license'?fixture:{ok:false},run:async()=>({out:'Dolphin Anty'}),fetchJson:async(_,x)=>({status:200,body:{success:JSON.parse(x.body).token==='fixture-token'}})})
require(path.join(base,'route.js')).via=async()=>({status:200,text:async()=>''})
const cli=require(path.join(base,'codex.js')),status={installed:true,managed:true,version:'0.180.0',signed:true}
cli.binary=()=> 'fixture';cli.status=async()=>status
cli.controller=()=>({stop(){},cancelLimits:async()=>{},selection:(model,effort)=>({model,effort}),busy:()=>false,async handle(op){if(op==='codex:limits')return [{kind:'primary',label:'5 часов',percent:84,until:0}];if(op==='codex:models')return [{name:'Demo',model:'demo',efforts:['low','medium','high','xhigh']}];return status}})
const reply=[
 '[HTML report](report.html)','[Markdown report](report.md)','[Raster image](local.png)','[Local MP4](tiny.mp4)',
 '[External report](<'+pathToFileURL(external).href+'>)','[Missing report](missing.md)','[Oversize report](large.txt)',
 'Absolute URI: [URI report](<'+pathToFileURL(path.join(project,'report.md')).href+'>)',
 'Unsafe scheme: [No execution](javascript:window.bad=true)'
].join('\n\n')
require(path.join(base,'agents.js')).codex=({emit,cwd})=>{
 ++providerCalls
 const text=cwd===other?'[Bound Markdown](report.md)':reply
 emit({kind:'session',value:'fixture-artifact-'+providerCalls});emit({kind:'text',value:text})
 return {done:Promise.resolve(''),stop(){},respond(){}}
}
const engine=require(path.join(base,'engine.js'))
engine.executable=()=>{throw Error('Real CLI disabled by isolated fixture')}
engine.start=()=>{throw Error('Real provider disabled by isolated fixture')}
let done=false,win,checks=[]
const check=(condition,label)=>{assert(condition,label);checks.push(label);console.log('PASS '+label)}
function finish(code,e){
 if(done)return;done=true
 if(e)console.error(e.stack||e)
 fs.writeFileSync(path.join(home,'fixture-result.json'),JSON.stringify({passed:!code,source:!packed,checks,error:e?.message||null},null,2))
 process.exit(code)
}
async function run(){
 const js=s=>win.webContents.executeJavaScript(s)
 const click=sel=>js('document.querySelector('+JSON.stringify(sel)+').click()')
 const query=(expr)=>js(expr)
 const until=async(expr,label,timeout=20000)=>{const end=Date.now()+timeout;while(Date.now()<end){if(await js(expr))return;await wait(100)}let state={};try{state=await js('({toast:document.querySelector("#toast")?.textContent,tabs:Array.from(document.querySelectorAll(".fileTab")).map(n=>n.textContent),dialog:document.querySelector("dialog[open]")?.textContent?.slice(0,200),activity:document.querySelector("#activity")?.textContent})')}catch{}throw Error('Timeout: '+label+' '+JSON.stringify(state))}
 const ipc=(op,a={})=>js('window.nest.call('+JSON.stringify(op)+','+JSON.stringify(a)+')')
 const openLink=async(label)=>{await click('[data-page=code]');await until('!!Array.from(document.querySelectorAll("#messages a[role=button]")).find(a=>a.textContent==='+JSON.stringify(label)+')','link present '+label);await js('Array.from(document.querySelectorAll("#messages a[role=button]")).find(a=>a.textContent==='+JSON.stringify(label)+').click()')}
 const tab=(label)=>until('document.querySelector(".fileTab.active")?.textContent.includes('+JSON.stringify(label)+')','active tab '+label)
 const send=async text=>{
  const count=providerCalls
  await js("document.querySelector('[data-page=code]').click();document.querySelector('#prompt').value="+JSON.stringify(text)+";document.querySelector('#composer').requestSubmit()")
  const end=Date.now()+12000;while(providerCalls===count&&Date.now()<end)await wait(80)
  check(providerCalls===count+1,'mock Codex completes '+text)
  await until('document.querySelector("#activity").hidden','reply finished')
 }
 await until('!document.querySelector(".layout").hidden && document.querySelector("#startup").hidden && !document.querySelector(".layout").inert','fixture stored license',35000)
 await until('!document.querySelector("#mainCodexAction").hidden','local entry')
 await click('#mainCodexAction');await wait(200)
 if(await query('!!document.querySelector("dialog[open] #decisionOK")'))await click('#decisionOK')
 await until('!document.querySelector("#assistantLiveButton").hidden','local Codex ready',15000)
 const before=await ipc('state')
 check(before.root===project,'no-folder default project')
 await send('Generate offline fixture artifacts')
 await until('Array.from(document.querySelectorAll("#messages a[role=button]")).some(a=>a.textContent==="External report")','artifact links visible')
 check(await query('Array.from(document.querySelectorAll("#messages a[role=button]")).every(a=>!a.hasAttribute("href"))'),'local links never carry navigable href')
 const unsafeState=await query('({links:Array.from(document.querySelectorAll("#messages a[href]")).map(a=>a.getAttribute("href")).filter(v=>/^javascript:/i.test(v)),bad:!!window.bad})')
 if(unsafeState.links.length||unsafeState.bad)console.error('UNSAFE DOM '+JSON.stringify(unsafeState))
 else check(true,'unsafe scheme omitted from anchor DOM')
 await openLink('HTML report');await tab('report.html')
 await until('!!document.querySelector("dialog[open] #decisionCancel")','HTML scripts need explicit consent')
 await click('#decisionCancel')
 await until('document.querySelector("#preview").srcdoc.includes("Offline HTML report")','safe HTML preview')
 check(await query('!document.querySelector("#preview").srcdoc.includes("window.bad=true") && !document.querySelector("#preview").getAttribute("sandbox").includes("allow-same-origin")'),'HTML preview strips script without consent')
 await openLink('Markdown report');await tab('report.md')
 await until('document.querySelector("#preview").srcdoc.includes("<h1>Offline Markdown report</h1>")','Markdown preview from chat')
 check(true,'exact-size Markdown opens rendered')
 await openLink('Raster image');await tab('local.png')
 await until('document.querySelector("#preview").srcdoc.includes("data:image/png;base64,")','local PNG raster preview')
 check(true,'PNG opens constrained sandbox')
 await openLink('Local MP4');await tab('tiny.mp4')
 await until('document.querySelector("#previewVideo").videoWidth===64 && document.querySelector("#previewVideo").duration>0','actual media preview decode')
 check(true,'actual video UI decodes local H.264')
 await openLink('Missing report')
 await until('document.querySelector("#toast").textContent.includes("не найден")','typed missing file message')
 await openLink('Oversize report')
 await until('document.querySelector("#toast").textContent.includes("лимит")','typed oversize file message')
 check(true,'missing and oversized produce separate actual notifications')
 const count=pickerCalls
 await openLink('External report')
 await until('!!document.querySelector("dialog[open] #decisionOK")','external selected consent prompt')
 check(pickerCalls===count,'no system picker before user agrees')
 await click('#decisionOK');await tab('Report')
 await until('document.querySelector("#preview").srcdoc.includes("External one-file report")','confirmed external report opens')
 check(pickerCalls===count+1,'one native picker and imported scoped preview')
 const view=await ipc('state'),active=view.chats.find(c=>c.messages?.some(m=>m.text?.includes('Generate offline fixture artifacts')))
 check(!!active,'fixture chat persisted')
 // Deliberately invalidate renderer's cached epoch from actual mock IPC. Explicit next click refreshes it.
 await ipc('artifact:view',{root:view.root,chatId:active.id,epoch:crypto.randomUUID()})
 await openLink('URI report');await tab('report.md')
 await until('document.querySelector("#preview").srcdoc.includes("Offline Markdown report")','stale epoch recovered by explicit link click')
 check(true,'file URI and explicit scope refresh work')
 await click('[data-page=code]')
 await click('#folder')
 await until('document.querySelector("#activeProject")?.textContent.includes("Fixture Bound Project")','bind folder')
 await send('Generate bound result')
 await openLink('Bound Markdown');await tab('report.md')
 await until('document.querySelector("#preview").srcdoc.includes("Offline Markdown report")','bound folder Markdown')
 check(true,'same workflow with explicitly bound project')
 assert(!unsafeState.links.length&&!unsafeState.bad,'unsafe scheme must be omitted from anchor DOM')
 console.log('ALL ARTIFACT FULL UI CHECKS PASSED')
}
app.on('browser-window-created',(_,w)=>{
 if(win)return
 win=w;win.hide();win.webContents.setBackgroundThrottling(false)
 win.webContents.once('did-finish-load',()=>{run().then(()=>finish(0),e=>finish(1,e))})
})
app.whenReady().then(()=>session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_d,cb)=>cb({cancel:true}))).catch(e=>finish(1,e))
setTimeout(()=>finish(2,Error('Full UI fixture timeout')),95000).unref()
require(path.join(base,'main.js'))
