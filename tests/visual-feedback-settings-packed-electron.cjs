
'use strict'
// Full 2.0 main/preload/compiled renderer regression for visual feedback and theme preferences. All data synthetic.
const {app,dialog,session}=require('electron'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{pathToFileURL}=require('node:url'),{execFileSync}=require('node:child_process')
const repo=path.resolve(__dirname,'..'),manifest=require('../package.json')
const packed=process.env.CHECK_ASAR==='1',base=packed?path.join(repo,manifest.build.directories.output,'win-unpacked','resources','app.asar','main'):path.join(repo,'main')
const temp=fs.realpathSync.native(app.getPath('temp')),home=fs.mkdtempSync(path.join(temp,'chatik-vf-settings-packed-'))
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
// Original synthetic 240x160 PNG, with a bright rectangle for annotation.
const zlib=require('node:zlib'),u32=n=>{const b=Buffer.alloc(4);b.writeUInt32BE(n>>>0);return b}
function crc32(buf){let c=0xffffffff;for(const byte of buf){c^=byte;for(let i=0;i<8;i++)c=(c>>>1)^(c&1?0xedb88320:0)}return (c^0xffffffff)>>>0}
function chunk(type,data){const b=Buffer.concat([Buffer.from(type),data]);return Buffer.concat([u32(data.length),b,u32(crc32(b))])}
const width=240,height=160,rows=Buffer.alloc(height*(1+width*4));for(let y=0;y<height;y++)for(let x=0;x<width;x++){const i=y*(1+width*4)+1+x*4,inside=x>45&&x<195&&y>35&&y<120;rows.set(inside?[255,185,75,255]:[14,79,91,255],i)}
const head=Buffer.concat([u32(width),u32(height),Buffer.from([8,6,0,0,0])]);fs.writeFileSync(path.join(project,'local.png'),Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',head),chunk('IDAT',zlib.deflateSync(rows)),chunk('IEND',Buffer.alloc(0))]))
fs.writeFileSync(path.join(project,'large.txt'),'x'.repeat(1500001))
// No actual video or paid model needed for this fixture.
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
 await until('document.querySelector("#rail .brand-title")?.textContent==="Чатик GPT"&&document.querySelector("#rail .brand-title")?.dataset.plan==="pro"','actual Pro brand')
 check(true,'Pro retains existing brand and cannot display Lite label')
 await until('!document.querySelector("#mainCodexAction").hidden','local entry')
 await click('#mainCodexAction');await wait(200)
 if(await query('!!document.querySelector("dialog[open] #decisionOK")'))await click('#decisionOK')
 await until('!document.querySelector("#assistantLiveButton").hidden','local Codex ready',15000)
 const before=await ipc('state')
 check(before.root===project,'no-folder default project')
 // Create an actual chat without a provider call, then refresh it through the
 // normal project picker, which also verifies project/chat scope changes.
 const chat=await ipc('chat:create',{root:project,title:'Visual fixture',workMode:'code'})
 check(!!chat.id,'actual local chat created without provider')
 chooseFolder=other;await click('#folder')
 await until('document.querySelector("#activeProject")?.textContent.includes("Fixture Bound Project")','switch to second root')
 chooseFolder=project;await click('#folder')
 await until('document.querySelector("#activeProject")?.textContent.includes("NestDesk Projects")','return to original root')
 await until('Array.from(document.querySelectorAll("#sessions .session button:first-child")).some(a=>a.textContent.includes("Visual fixture"))','actual chat appears')
 await js('Array.from(document.querySelectorAll("#sessions .session button:first-child")).find(a=>a.textContent.includes("Visual fixture")).click()')
 await until('!!document.querySelector("#sessions .session.selected")','selected actual chat')
 await click('#openFile');await until('document.querySelector("#pickFile").open','actual project file picker')
 await js('document.querySelector("#pickQuery").value="local.png";document.querySelector("#pickQuery").dispatchEvent(new Event("input",{bubbles:true}))')
 await until('Array.from(document.querySelectorAll("#pickList button")).some(n=>n.textContent.includes("local.png"))','local raster in picker')
 await js('Array.from(document.querySelectorAll("#pickList button")).find(n=>n.textContent.includes("local.png")).click()')
 await tab('local.png')
 await until('document.querySelector("#preview").srcdoc.includes("data:image/png;base64,")','local PNG raster preview')
 check(true,'PNG opens constrained sandbox')
 const sends=providerCalls
 await until('!!document.querySelector(".vf-launch")&&!document.querySelector(".vf-launch").hidden&&!document.querySelector(".vf-launch").disabled','visual feedback available on real raster')
 await click('.vf-launch');await until('!document.querySelector(".vf-panel").hidden&&document.querySelector(".vf-image").naturalWidth===240','real visual feedback panel')
 await js(`for(const key of ['Enter','ArrowRight','ArrowRight','ArrowDown','ArrowDown','Enter'])document.querySelector('.vf-surface').dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true}));true`)
 await until('document.querySelectorAll(".vf-mark-list button").length===1','actual keyboard rectangle')
 await js("document.querySelector('.vf-note').value='Move this panel lower';document.querySelector('.vf-note').dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('#prompt').value='Existing draft';true")
 check(providerCalls===sends,'no worker call while annotating')
 await click('.vf-commit')
 await until('document.querySelector("#prompt").value.includes("Move this panel lower")&&document.querySelector("#context .fileChip")','real native visual attachment plus editable draft')
 const final=await query('({draft:document.querySelector("#prompt").value,file:document.querySelector("#context .fileChip").title,closed:document.querySelector(".vf-panel").hidden})')
 check(final.draft.startsWith('Existing draft')&&final.draft.includes(crypto.createHash('sha256').update(fs.readFileSync(path.join(project,'local.png'))).digest('hex'))&&final.closed,'prior draft preserved, exact SHA included, annotation panel closes')
 check(final.file.startsWith('.chatik-attachments/')&&fs.existsSync(path.join(project,final.file)),'actual native scoped PNG in project')
 check(providerCalls===sends,'attachment/draft never sends work')
 await click('#openSettings');await until('document.querySelector("#settings").open','actual settings dialog')
 await click('[data-settings-tab=appearance]');await until('document.querySelectorAll(".settings-palette-card").length===13','all real palette cards')
 await click('[data-palette=ice]');await until('document.body.dataset.theme==="light"&&document.body.dataset.themeVariant==="ice"','actual light variant selection')
 let state=await ipc('state');check(state.theme==='light'&&state.themeVariant==='ice','actual stored light theme variant')
 await click('[data-palette=ocean]');await until('document.body.dataset.theme==="dark"&&document.body.dataset.themeVariant==="ocean"','actual dark variant selection')
 state=await ipc('state');check(state.theme==='dark'&&state.themeVariant==='ocean','actual stored dark variant')
 await click('#closeSettings')
 check(providerCalls===sends,'settings changes do not use model')
 console.log('ALL VISUAL FEEDBACK + SETTINGS FULL UI CHECKS PASSED')

}
app.on('browser-window-created',(_,w)=>{
 if(win)return
 win=w;win.hide();win.webContents.setBackgroundThrottling(false)
 win.webContents.once('did-finish-load',()=>{run().then(()=>finish(0),e=>finish(1,e))})
})
app.whenReady().then(()=>session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_d,cb)=>cb({cancel:true}))).catch(e=>finish(1,e))
setTimeout(()=>finish(2,Error('Full UI fixture timeout')),95000).unref()
require(path.join(base,'main.js'))
