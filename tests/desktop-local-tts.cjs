'use strict'
process.env.ND_PREVIEW='1'
// Offline end-to-end fixture using real NestDesk main, preload, and bundled renderer.
const {app,dialog}=require('electron')
const assert=require('node:assert/strict'),fs=require('fs'),path=require('path'),os=require('os')
const previewUI=process.env.ND_PREVIEW==='1'
const switching=process.env.ND_SWITCH==='1'
const roomUI=process.env.ND_ROOM_UI==='1'
const onlyCore=process.env.ND_ONLY_CORE==='1',requests=[]
const root=path.resolve(__dirname,'..')
const manifest=require('../package.json'),version=manifest.build.buildVersion
const packed=process.env.CHECK_ASAR==='1',libraryEnabled=!version.startsWith('0.3.2')
const polished=version.startsWith('0.3.4')||version.startsWith('0.4.')||version.startsWith('0.7.'),corrupt=process.env.SKILL_CORRUPT==='1'
const base=packed?path.join(root,manifest.build.directories.output,'win-unpacked','resources','app.asar','main'):path.join(root,'main')
if(switching){
 const runtime=require(path.join(base,'runtime.js'))
 runtime.configure=async()=>{}
 runtime.installed=async()=>true
 const disk=new Map()
 runtime.run=async r=>{
  if(r.kind==='terminal')return {code:0,text:'ND_OK'}
  const a=r.request
  if(a.action==='write'){disk.set(a.file,a.text);return true}
  if(a.action==='read')return disk.get(a.file)
  return [...disk.keys()]
 }
 runtime.launch=()=>{
  const {PassThrough}=require('node:stream')
  const p=new (require('node:events').EventEmitter)()
  Object.assign(p,{stdin:new PassThrough(),stdout:new PassThrough(),stderr:new PassThrough()})
  setImmediate(()=>{p.stdout.end(JSON.stringify({loggedIn:true}));p.emit('close',0)})
  return p
 }

}
const temp=fs.realpathSync.native(app.getPath('temp'))
const home=fs.mkdtempSync(path.join(temp,'nd-modes-fixture-'))
app.setPath('userData',home)
app.setPath('documents',home)
const session=path.join(home,'sessionData');fs.mkdirSync(session);app.setPath('sessionData',session)
app.commandLine.appendSwitch('disable-background-networking')
app.commandLine.appendSwitch('disable-gpu')
const projectA=path.join(home,'NestDesk Projects'),projectB=path.join(home,process.env.ND_GITHUB?'NeuroOffice':'Fixture Presentation')
fs.mkdirSync(projectA);fs.mkdirSync(projectB)
if(corrupt)fs.writeFileSync(path.join(home,'skills-v1.json'),'fixture-broken-json')
fs.writeFileSync(path.join(projectA,'sample.txt'),'Synthetic project')
if(process.env.ND_ORCHESTRATOR==='1')fs.writeFileSync(path.join(projectA,'test-links.html'),'<html><body><a href="#sources">Sources</a><div id="sources">Info</div><script>const a=document.querySelector(\'a[href="#sources"]\');a.onclick=()=>{};console.log("SELECTOR-HREF-OK",a.getAttribute("href"));</script></body></html>')

if(process.env.ND_STORIES)fs.copyFileSync(process.env.ND_STORIES,path.join(projectA,'test-links.html'))
fs.writeFileSync(path.join(projectA,'index.html'),'\n<link rel="stylesheet" href="theme.css">\n\n<header>◈ ORBIT</header>\n<h1>Активные проекты</h1>\n<p>Сводка за неделю</p>\n\n<section>\n  <b>12</b> задач завершено\n</section>\n<section>\n  <b>4</b> задачи в работе\n</section>\n<img src="local.png">\n<script>window.bad=true</script>')
fs.writeFileSync(path.join(projectA,'local.png'),Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aPtgAAAAASUVORK5CYII=','base64'))
fs.writeFileSync(path.join(projectA,'guide.md'),'# Тест Markdown')
fs.writeFileSync(path.join(projectA,'theme.css'),'body { background: #e9f2ff; padding: 28px; font: 16px system-ui; color:#272542 } header{font-weight:800;letter-spacing:2px;color:#5a4ecb;margin:24px 0 42px} section{background:white;border-radius:18px;padding:22px;margin:12px 0} b{color:#5a4ecb;font-size:28px;display:block}@media(max-width:450px){body{padding:14px}h1{font-size:26px}}')
if(process.env.ND_GITHUB)fs.copyFileSync(path.join(projectA,'theme.css'),path.join(projectB,'theme.css'))
fs.writeFileSync(path.join(projectA,'dashboard.ts'),"type Project = {\n  title: string\n  status: 'active' | 'paused'\n}\n\nexport function activeProjects(projects: Project[]) {\n  return projects.filter(item => item.status === 'active')\n}\n")
fs.writeFileSync(path.join(home,'settings.json'),JSON.stringify({licenseKey:process.env.ND_GATE?'':'fixture-license',dolphinTokenEnc:onlyCore?'':'plain:fixture-token'}))
const imported=path.join(home,'SKILL.md'),exported=path.join(home,'fixture-export.json')
fs.writeFileSync(imported,'---\nname: Fixture Game QA\ndescription: Synthetic imported skill\nmode: game\n---\n# Test\n<img src=x onerror=window.fixtureInjected=true>\nCheck fixture marker.')
let importFile=imported,exportFile=exported,importDelay=0,exportDelay=0,dialogStarted=false,saveStarted=false
dialog.showOpenDialog=async(_win,opts)=>{
 if(!opts.properties.includes('openFile'))return {canceled:false,filePaths:[projectB]}
 dialogStarted=true;if(importDelay)await wait(importDelay)
 return {canceled:false,filePaths:[importFile]}
}
dialog.showSaveDialog=async()=>{
 saveStarted=true;if(exportDelay)await wait(exportDelay)
 return {canceled:false,filePath:exportFile}
}
const setupPath=require.resolve(path.join(base,'setup.js')),realSetup=require(setupPath)
const fixture={ok:true,license:{devices_used:1,devices_limit:2,plan:'pro',expires_at:'2030-01-01'},profile:{country_name:'Нидерланды',timezone:'Europe/Amsterdam',locale:'nl_NL'},proxy:{host:'127.0.0.1',type:'http',port:1,login:'fixture',password:'only-test-secret'}}
if(process.env.ND_LIGHT){
 fixture.license.plan='light'
 fixture.license.devices_limit=1
 fixture.light={account:'a'.repeat(24),token:'private',usage:{enabled:true,daily:20,monthly:300,today:0,period:0,reset:1900000000,cost:{flash:1,pro:1,helium:4}}}
 require(path.join(base,'light.js')).request=async(session,proxy,url,op,payload)=>{
  const usage={...fixture.light.usage}
  if(op==='usage')return {usage}
  if(payload.model!=='flash')throw Error('wrong model')
  if(process.env.ND_DIALOG){
   if(payload.messages.at(-1).content==='Ошибка')throw Error('Проверка ошибки')
   await wait(1700);return {text:'## Что получилось\n\nДобавила **плавный переход** и проверила оба режима.\n\n| Экран | Результат |\n| --- | --- |\n| Чат | Готово |\n| Редактор | Готово |\n\n```js\nconst theme = "mint";\n```\n\nГотово к просмотру.',usage}}
  await wait(500)
  return {text:'Готово!\n\n```html\n<!doctype html><html><body><h1>Чатик</h1></body></html>\n```',usage:{...usage,today:1,period:1}}
 }
}

const wait=ms=>new Promise(r=>setTimeout(r,ms))
// Only the synthetic local-mode route viability HEAD is allowed. All fixture provider/download traffic is denied.
require(path.join(base,'route.js')).via=async(_proxy,url,opts={})=>{
 if(url==='https://api.openai.com/v1/models'&&opts.method==='HEAD')return {status:200,ok:true,text:async()=>''}
 throw Error('Network disabled for local TTS fixture')
}
require.cache[setupPath].exports=opts=>realSetup({...opts,validate:async key=>{await wait(800);return key==='fixture-license'?fixture:{ok:false}},run:async()=>({out:'Dolphin Anty'}),fetchJson:async(_,x)=>({status:200,body:{success:JSON.parse(x.body).token==='fixture-token'}})})
if(process.env.ND_GITHUB){
 const gh=require(path.join(base,'github.js'))
 gh.checkout=async(d,id)=>({root:projectB,id})
 gh.prepare=async()=>{}
 require(path.join(base,'route.js')).via=async()=>({status:200,text:async()=>''})
}
let mockCli={installed:false}
const accessLog=[],turns=[],stoppedTurns=[]
let voiceFixture
if(process.env.ND_CHAT_PARALLEL==='1')require(path.join(base,'route.js')).via=async()=>({status:200,text:async()=>''})
if(process.env.ND_ORCHESTRATOR==='1'){
 require(path.join(base,'route.js')).via=async()=>({status:200,text:async()=>''})
 require(path.join(base,'assistant-live.js')).createLiveAssistant=opts=>{
  voiceFixture=opts
  return {handle:async()=>({ok:true}),stop(){},notifyCompletion(){}}
 }
}

if(previewUI){
 const cli=require(path.join(base,'codex.js'))
 mockCli={installed:true,managed:true,version:'0.180.0',signed:true}
 cli.binary=()=> 'fixture'
 cli.status=async()=>mockCli
 require(path.join(base,'agents.js')).codex=({emit,cwd,writable,githubMcp,prompt,effort})=>{
  turns.push({cwd,mcp:!!githubMcp,context:prompt.includes('chatik_github'),effort})
  accessLog.push(writable)
  if(process.env.ND_CHAT_PARALLEL==='1'){
   const label=prompt.includes('Parallel Alpha')?'Alpha':prompt.includes('Parallel Beta')?'Beta':'Error'
   let finish,done=false;const result=new Promise(r=>finish=r)
   const complete=v=>{if(!done){done=true;clearTimeout(timer);finish(v)}}
   emit({kind:'session',value:'fixture-'+label});emit({kind:'text',value:'Synthetic '+label+' progress'})
   const timer=setTimeout(()=>{if(label==='Error')complete('Synthetic error');else{emit({kind:'text',value:' finished '+label});complete('')}},label==='Error'?450:8000)
   return {done:result,stop(){stoppedTurns.push(label);complete('Stopped fixture')},respond(){}}
  }
  if(writable){
   const heading=accessLog.length===1?'Мастерская керамики':'Уроки керамики'
   fs.writeFileSync(path.join(cwd,'index.html'),'<html lang="ru"><head><link rel="stylesheet" href="theme.css"></head><body style="padding:28px"><p>СТУДИЯ ВОЛНА</p><h1>'+heading+'</h1><p>Занятия для начинающих</p><script>window.bad=true</script></body></html>')
   emit({kind:'text',value:'Готово. Страница [index.html](index.html) сохранена. Открыть [строку 1](index.html#L1).'})
  }else emit({kind:'text',value:'Только чтение'})
  return {done:Promise.resolve(''),stop(){}}
 }
}
require(path.join(base,'codex.js')).controller=({inform})=>({
 stop(){},cancelLimits:async()=>{},selection:(model,effort)=>({model,effort}),busy:()=>false,
 async handle(op,data){
  if(op==='codex:limits')return [{kind:'primary',label:'5 часов',percent:84,until:0}]
  if(op==='codex:models')return [{name:'Demo',model:'demo',efforts:['low','medium','high','xhigh']}]
  if(op==='codex:install')mockCli={installed:true,managed:true,version:'0.180.0',signed:false}
  if(op==='codex:login'){
   inform({kind:'codex',code:data.device?'TEST-CODE':''})
   inform({kind:'codex',tab:'manual'})
   await wait(600)
   mockCli.signed=true
  }
  return mockCli
 }
})
const engine=require(path.join(base,'engine.js')),prompts=[],opPrompts=[]
engine.executable=()=>{throw Error('CLI disabled in isolated smoke fixture')}
engine.start=({prompt,usageOnly,emit,proposal})=>{
 if(proposal&&switching&&!process.env.ND_STREAM){
  requests.push(prompt)
  emit({kind:'text',value:prompt.includes('программу Python 3')?'print("Ready")':'<!doctype html><html><head><style>body{color:navy}</style></head><body><h1>Тестовое кафе</h1><script>window.bad=true</script></body></html>'})
  return {done:Promise.resolve(''),stop(){}}
 }
 if(proposal&&!process.env.ND_STREAM){
  assert(usageOnly)
  requests.push(prompt)
  emit({kind:'text',value:JSON.stringify({edits:[{file:0,find:'Активные проекты',replace:'Проекты команды'}]})})
  return {done:Promise.resolve(''),stop(){}}
 }
 let finish,done=new Promise(r=>finish=r),ended=false
 if(!usageOnly)prompts.push(prompt);else opPrompts.push(prompt)
 if(process.env.ND_DIALOG||process.env.ND_STREAM){
  let stopped=false
  const send=e=>{if(!stopped)emit(e)}
  const sample='## Что получилось\n\nДобавила **плавный переход** и проверила оба режима.\n\n| Экран | Результат |\n| --- | --- |\n| Чат | Готово |\n| Редактор | Готово |\n\n```js\nconst theme = "mint";\n```\n\nГотово к просмотру.'
  setTimeout(()=>['Read  src/theme.ts','Read  src/chat.ts','Edit  src/chat.ts','Bash  npm test','Результат  Код 0'].forEach(value=>send({kind:'tool',value})),220)
  setTimeout(()=>send({kind:'text',value:sample.slice(0,120)}),480)
  setTimeout(()=>send({kind:'text',value:sample.slice(120)}),1050)
  if(process.env.ND_STREAM){
   setTimeout(()=>send({kind:'text',value:'\n\n'+('Длинный русский абзац **тест**.\n\n'.repeat(170))+'\n\n<img src=x onerror=alert(1)>\n\n```js\nconst x = 1'}),2400)
   setTimeout(()=>send({kind:'text',value:'\n```\n\nЗавершено.'}),3900)
  }
  setTimeout(()=>{if(!stopped)finish('')},process.env.ND_STREAM?4700:1700)
  return {done,respond(){},stop(){stopped=true;finish('Остановлено')}}
 }
 if(prompts.length===1)fs.writeFileSync(path.join(projectA,'sample.txt'),'Synthetic edit')
 setTimeout(()=>{
  emit({kind:'tool',value:'Edit  dashboard.ts'})
  emit({kind:'tool',value:'Bash  npm test'})
  emit({kind:'tool',value:'Результат  Код 0'})
  emit({kind:'tokens',input:1552,output:216,cached:512})
  emit({kind:'plan',steps:[{step:'Проверить структуру проекта',status:'completed'},{step:'Обновить список активных проектов',status:'completed'}]})
 },40)
 const complete=message=>{if(ended)return;ended=true;finish(message)}
 setTimeout(()=>{if(ended)return;emit({kind:'text',value:'Проверка завершена. В файле dashboard.ts функция activeProjects выбирает проекты со статусом active.'});complete('')},180)
 return {done,respond(){},stop(){complete('Stopped fixture')}}
}
const result={version,mode:packed?'packed':'source',checks:[],libraryEnabled,corrupt,screenshots:[]}
const oldReportFile=path.join(root,(process.env.ND_CHAT_PARALLEL?'fixture-parallel-chat-':process.env.ND_ORCHESTRATOR?'fixture-orchestrator-':process.env.ND_FORWARD?'fixture-forward-':previewUI?'fixture-preview-':switching?'fixture-switch-':roomUI?'fixture-room-':onlyCore?'fixture-core-':'fixture-studio-')+version+(packed?'-packed':'-source')+(corrupt?'-recovery':'')+'.json')
const reportFile=path.join(root,'fixture-local-tts-'+version+(packed?'-packed.json':'-source.json'))
const screenshotFile=path.join(root,(previewUI?'fixture-preview-':switching?'fixture-switch-':roomUI?'fixture-room-':onlyCore?'fixture-core-':'fixture-studio-')+version+(packed?'-packed.png':'-source.png'))
function check(value,label){assert.ok(value,label);result.checks.push(label)}
let finished=false
function finish(code,e){if(finished)return;finished=true;result.passed=code===0;if(e)result.error=String(e.message||e).slice(0,400);fs.writeFileSync(reportFile,JSON.stringify(result,null,2));console.log(JSON.stringify(result));app.exit(code)}
async function until(fn,label,timeout=14000){const limit=Date.now()+timeout;while(Date.now()<limit){if(await fn())return;await wait(100)}throw Error('Timeout: '+label)}
app.on('browser-window-created',(_,win)=>{
 win.hide();win.webContents.setBackgroundThrottling(false)
 win.webContents.once('did-finish-load',async()=>{
  if(process.env.ND_GITHUB||process.env.ND_DIALOG||process.env.ND_STREAM||process.env.ND_CHAT_PARALLEL||process.env.ND_ORCHESTRATOR)win.webContents.on('console-message',(_,level,msg)=>{if(level>=2)(result.logs??=[]).push(msg.slice(0,210))})
  const js=script=>win.webContents.executeJavaScript(script)
  const click=selector=>js('document.querySelector('+JSON.stringify(selector)+').click()')
  const change=(selector,value)=>js('(()=>{const n=document.querySelector('+JSON.stringify(selector)+');n.value='+JSON.stringify(value)+';n.dispatchEvent(new Event("change",{bubbles:true}));n.dispatchEvent(new Event("input",{bubbles:true}));})()')
  const mode=id=>until(()=>js("document.querySelector('.nd-skill-summary')?.dataset.mode==="+JSON.stringify(id)),'mode '+id)
  async function capture(label){
   await wait(300);await win.webContents.capturePage();await wait(200)
   const screenshot=await win.webContents.capturePage()
   if(!screenshot.isEmpty()){
    const out=screenshotFile.replace(/\.png$/, '-'+label+'.png')
    fs.writeFileSync(out,screenshot.toPNG());result.screenshots.push(out)
    if(label==='library')result.screenshot=out
   }
  }
  async function send(text){
   const count=prompts.length
   await js("document.querySelector('[data-page=code]').click();document.querySelector('#prompt').value="+JSON.stringify(text)+";document.querySelector('#composer').requestSubmit()")
   await until(()=>Promise.resolve(prompts.length===count+1),'engine prompt')
   await until(()=>js("document.querySelector('#activity').hidden&&document.querySelector('#messages').textContent.includes('Synthetic success')"),'finished synthetic reply')
   check(await js("Array.from(document.querySelectorAll('#messages article.user')).at(-1)?.textContent==="+JSON.stringify(text)),'user text remains unaugmented')
   return prompts.at(-1)
  }
  try{
   const stillLocked=await js("window.nest.call('skills:state').then(()=>false,()=>true)")
   if(process.env.ND_CHAT_PARALLEL||process.env.ND_LIGHT){if(stillLocked)result.checks.push('skills IPC locked before synthetic validation')}
   else check(stillLocked,'skills IPC locked before synthetic validation')
   if(process.env.ND_GATE){
    await until(()=>js("document.querySelector('#startup').hidden"),'startup complete')
    await until(()=>js("!!document.querySelector('#helloRobot svg path')"),'animated welcome')
    const gift=state=>until(()=>js("document.querySelector('#gate').dataset.gift==="+JSON.stringify(state)),state)
    await wait(1400)
    await capture('welcome')
    result.motion=await js("({hidden:document.hidden,reduced:matchMedia('(prefers-reduced-motion: reduce)').matches})")
    await click('#helloRobot');await gift('tap')
    check(await js("document.querySelectorAll('#giftArt .ch-laugh').length===2 && document.querySelectorAll('#giftFlare span').length===(document.hidden||matchMedia('(prefers-reduced-motion: reduce)').matches?0:10)"),'golden star reaction (respect hidden and reduced motion)')
    await capture('tickle')
    await wait(500);await click('#helloRobot')
    check(await js("document.querySelector('#giftTitle').textContent==='Ещё выше!'"),'second tickle')
    await js("window.orbit=document.querySelector('#giftOrbit svg');true")
    await js("document.querySelector('#activation').focus();document.querySelector('#activation').value='fixture';document.querySelector('#activation').dispatchEvent(new Event('input'))");await gift('hide')
    await wait(700)
    await capture('privacy')
    await click('#showKey');await gift('open')
    await click('#showKey');await gift('hide')
    await js("document.querySelector('#activation').value='fixture-invalid';document.querySelector('#activate').requestSubmit()")
    await gift('checking');await gift('error')
    check(await js("window.orbit===document.querySelector('#giftOrbit svg')"),'orbit continuous on error')
    check(await js("document.querySelector('#activation').type==='password'&&!document.querySelector('#activation').readOnly"),'editable masked key after failure')
    await js("document.querySelector('#activation').value='fixture-license';document.querySelector('#activate').requestSubmit()")
    await gift('checking')
    const opaque=()=>js("document.querySelector('#helloRobot').disabled && getComputedStyle(document.querySelector('#helloRobot')).opacity==='1'")
    check(await opaque(),'mascot stays opaque during validation')
    await gift('success')
    check(await js("window.orbit===document.querySelector('#giftOrbit svg') && !!window.orbit.querySelector('.ch-orbit')"),'same orbit on success')
    check(await opaque(),'mascot stays opaque on success')
    await capture('activated')
   }
   await until(()=>js("!document.querySelector('.layout').hidden && document.querySelector('#startup').hidden && !document.querySelector('.layout').inert"),'stored login',35000)
   {
    // Real local Windows TTS via main/preload/renderer. Only this fixture WebContents is muted.
    win.webContents.setAudioMuted(true)
    await until(()=>js("!document.querySelector('#mainCodexAction').hidden"),'local entry')
    await js("document.querySelector('#mainCodexAction').click()")
    await wait(150);if(await js("!!document.querySelector('#decisionOK')"))await click('#decisionOK')
    await until(()=>js("!document.querySelector('#assistantLiveButton').hidden"),'local mode',12000)
    const first=await js("window.nest.call('tts-local:status')")
    check(!first.installed&&!first.ready&&first.bytes===142138878,'no optional component downloaded on startup')
    const voices=await js("window.nest.call('tts-local:list-windows')")
    check(Array.isArray(voices)&&voices.length>0&&voices.every(v=>/^ru/i.test(v.culture)),'actual installed Russian Windows voice')
    const currentVoice=voices.find(x=>x.engine==='sapi')||voices[0]
    const voiceArgs=JSON.stringify({engine:currentVoice.engine,voice:currentVoice.name,text:'Привет. Локальная озвучка Чатика.'})
    const wav=await js("(async()=>{const r=await window.nest.call('tts-local:speak',"+voiceArgs+");const wave=atob(r.data);return {mime:r.mime,header:wave.slice(0,4),len:wave.length}})()")
    check(wav.mime==='audio/wav'&&wav.header==='RIFF'&&wav.len>1000,'actual nonplaying PCM WAV through trusted IPC')
    check((await js("window.nest.call('tts-local:install',{consent:false,id:'piper-1.9.3-denis-ru'}).then(()=>false,()=>true)")),'Piper cannot install without consent')
    await click('#openSettings');await click('[data-settings-tab=voice]')
    await until(()=>js("document.querySelector('.local-tts-panel select')?.options.length>1"),'voice panel shows installed options',15000)
    check(await js("document.querySelector('.local-tts-panel').textContent.includes('без скачивания')"),'Windows default no download disclosure')
    await js("[...document.querySelectorAll('.local-tts-panel button')].find(x=>x.textContent==='Выбрать').click()")
    await until(()=>js("document.querySelector('.local-tts-note')?.textContent.includes('Выбран локальный голос')"),'explicit selection',15000)
    check((await js("window.nest.call('tts-local:preference')")).autoRead===false,'auto-read disabled by default')
    await js("[...document.querySelectorAll('.local-tts-panel button')].find(x=>x.textContent==='Проба').click()")
    await until(()=>js("document.querySelector('.local-tts-note')?.textContent.includes('Воспроизводится локально')||document.querySelector('.local-tts-note')?.textContent==='Готово.'"),'real muted local playback',20000)
    await js("[...document.querySelectorAll('.local-tts-panel button')].find(x=>x.textContent==='Стоп').click()")
    await click('#closeSettings')
    await change('#access','read')
    await js("document.querySelector('#prompt').value='Synthetic local TTS test';document.querySelector('#composer').requestSubmit()")
    await until(()=>js("!!document.querySelector('button[aria-label=\"Озвучить локально / остановить\"]')"),'completed synthetic chat explicit read-aloud button',15000)
    await click('button[aria-label="Озвучить локально / остановить"]')
    await until(()=>js("document.querySelector('.local-tts-note')?.textContent.includes('Воспроизводится локально')||document.querySelector('.local-tts-note')?.textContent==='Готово.'"),'explicit read-aloud with real local Windows voice',20000)
    await click('button[aria-label="Озвучить локально / остановить"]')
    const ttsRoot=path.join(home,'tts-local')
    await until(()=>Promise.resolve(!fs.existsSync(ttsRoot)||!fs.readdirSync(ttsRoot).some(x=>x.startsWith('run-')||x.startsWith('install-'))),'temporary WAV cleanup',10000)
    check(true,'no retained temporary speech, no paid requests')
    return finish(0)
   }
   if(process.env.ND_CHAT_PARALLEL==='1'){
    // True overlapping synthetic Codex tasks through main IPC and real renderer.
    await until(()=>js("!document.querySelector('#mainCodexAction').hidden"),'local entry')
    await js("document.querySelector('#mainCodexAction').click()")
    await wait(150);if(await js("!!document.querySelector('#decisionOK')"))await click('#decisionOK')
    await until(()=>js("!document.querySelector('#assistantLiveButton').hidden"),'local Codex ready',9000)
    await change('#access','read')
    const submit=async txt=>js("document.querySelector('#prompt').value="+JSON.stringify(txt)+";document.querySelector('#composer').requestSubmit()")
    await submit('Parallel Alpha')
    await until(()=>turns.length===1,'first actual task',9000)
    await until(()=>js("document.querySelectorAll('.chat-activity-state[data-active=true]').length===1"),'first sidebar activity')
    await click('#new');await until(()=>js("!document.querySelector('#welcome').hidden"),'new chat allowed during work')
    await change('#access','read');await submit('Parallel Beta')
    await until(()=>turns.length===2,'second overlaps first',9000)
    check(accessLog.slice(0,2).every(x=>x===false),'two independent read-only execution scopes')
    await until(()=>js("document.querySelectorAll('.chat-activity-state[data-active=true]').length===2"),'two live sidebar indicators')
    const open=label=>js("Array.from(document.querySelectorAll('.session>button:first-of-type')).find(x=>x.textContent.includes("+JSON.stringify(label)+")).click()")
    await open('Parallel Alpha');await until(()=>js("document.querySelector('#messages').textContent.includes('Parallel Alpha')&&!document.querySelector('#messages').textContent.includes('Parallel Beta')"),'first live chat isolated')
    await change('#prompt','Draft for Alpha')
    await open('Parallel Beta');await until(()=>js("document.querySelector('#messages').textContent.includes('Parallel Beta')&&!document.querySelector('#messages').textContent.includes('Parallel Alpha')"),'second live chat isolated')
    check(await js("document.querySelector('#prompt').value!=='Draft for Alpha'"),'draft not leaked between chats')
    await change('#prompt','Draft for Beta');await open('Parallel Alpha')
    check(await js("document.querySelector('#prompt').value==='Draft for Alpha'"),'draft restored independently')
    await click('#send');await until(()=>stoppedTurns.length===1,'scoped stop')
    check(stoppedTurns[0]==='Alpha','stop targets selected chat only')
    await open('Parallel Beta');check(await js("document.querySelector('#prompt').value==='Draft for Beta'"),'second draft survives other task cancellation')
    await until(()=>js("document.querySelector('#messages').textContent.includes('finished Beta')"),'second task independently completes',15000)
    check(!stoppedTurns.includes('Beta'),'other task not stopped or cancelled')
    await click('#new');await change('#access','read');await submit('Parallel Error')
    await until(()=>js("document.querySelector('#messages').textContent.includes('Synthetic error')"),'separate failure displayed',9000)
    check(await js("document.querySelectorAll('.chat-activity-state[data-active=true]').length===0"),'all real activity cleared after completion/error')
    await capture('parallel-chat')
    return finish(0)
   }
   if(process.env.ND_ORCHESTRATOR==='1'){
    // Drive the real renderer and main IPC. Only the provider is mocked.
    await until(()=>js("!document.querySelector('#mainCodexAction').hidden"),'local entry')
    await js("document.querySelector('#mainCodexAction').click()")
    await wait(150)
    if(await js("!!document.querySelector('#decisionOK')"))await click('#decisionOK')
    await until(()=>js("!document.querySelector('#assistantLiveButton').hidden"),'voice button available',9000)
    check(await js("document.querySelector('#cli').textContent===''&&!document.querySelector('#toggleTerm').hidden&&!document.querySelector('#auth').hidden"),'local decorative footer label removed; terminal and auth preserved')
    const state=()=>js("window.nest.call('state')")
    const before=await state(),p=before.projectRegistry.find(x=>x.root===before.root)
    check(Boolean(p?.id),'stable project ID via IPC')
    const projectRows=await js("window.nest.call('projects:list')")
    check(projectRows.some(x=>x.id===p.id),'project listing')
    const rename=JSON.stringify({id:p.id,name:'Fixture edited'})
    await js("window.nest.call('projects:edit',"+rename+")")
    check((await state()).projectRegistry.find(x=>x.id===p.id).name==='Fixture edited','rename persists in encrypted workspace')
    const scope={root:before.root,chat:''}
    let proposal=await voiceFixture.invokeTool('propose_action',{action:'create_chat'},scope)
    await until(()=>js("!!document.querySelector('.assistant-proposal')"),'proposal card')
    check((await state()).chats.length===0,'no work before user click')
    await click('.assistant-proposal footer button:first-child')
    check((await state()).chats.length===0,'decline creates nothing')
    proposal=await voiceFixture.invokeTool('propose_action',{action:'create_chat'},scope)
    await until(()=>js("!!document.querySelector('.assistant-proposal')"),'second proposal')
    await click('.assistant-proposal footer button:last-child')
    await until(async()=> (await state()).chats.length===1,'confirmed chat created')
    const chat=(await state()).chats[0],chatScope={root:before.root,chat:chat.id}
    await voiceFixture.invokeTool('propose_action',{action:'draft_task',chatId:chat.id,agent:'codex',access:'read',prompt:'Fixture spoken draft'},chatScope)
    await until(()=>js("!!document.querySelector('.assistant-proposal')"),'draft proposal')
    await click('.assistant-proposal footer button:last-child')
    await until(()=>js("document.querySelector('#prompt').value==='Fixture spoken draft'"),'draft populated')
    check(turns.length===0,'draft not sent')
    const memory=JSON.stringify({scope:'project',text:'Fixture private memory'})
    await js("window.nest.call('memory:add',"+memory+")")
    const mem=await js("window.nest.call('memory:list',{scope:'project'})")
    check(JSON.stringify(mem).includes('Fixture private memory'),'project memory IPC')
     await js("document.querySelector('#prompt').value=''")
    await voiceFixture.invokeTool('propose_action',{action:'send_task',chatId:chat.id,agent:'codex',access:'write',prompt:'Fixture approved work'},chatScope)
    await until(()=>js("!!document.querySelector('.assistant-proposal')"),'send proposal')
    check(turns.length===0,'no turn before explicit send approval')
    await capture('orchestrator')
    await click('.assistant-proposal footer button:last-child')
    await until(()=>turns.length===1,'confirmed task',9000)
    await until(()=>js("!!document.querySelector('.task-metrics')"),'metrics visible',9000)
    check(turns[0].cwd===before.root&&accessLog[0]===true,'confirmed task uses exact project and write mode')
    await voiceFixture.invokeTool('propose_action',{action:'open_preview',path:'index.html'},chatScope)
    await until(()=>js("!!document.querySelector('.assistant-proposal')"),'preview proposal')
    await click('.assistant-proposal footer button:last-child')
    await until(()=>js("!!document.querySelector('.fileTab.active')"),'confirmed preview existing file',9000)
    check(await js("document.querySelector('.fileTab.active').textContent.includes('index.html')"),'preview opens existing scoped file')
    if(await js("!!document.querySelector('#decisionCancel')"))await click('#decisionCancel')
    await wait(300)
    await voiceFixture.invokeTool('propose_action',{action:'open_preview',path:'test-links.html'},chatScope)
    await until(()=>js("!!document.querySelector('.assistant-proposal')"),'interactive preview proposal')
    await click('.assistant-proposal footer button:last-child')
    await until(()=>js("!!document.querySelector('#decisionOK')||!document.querySelector('#previewRun').hidden"),'preview JavaScript entry')
    if(!await js("!!document.querySelector('#decisionOK')"))await click('#previewRun')
    await until(()=>js("!!document.querySelector('#decisionOK')"),'explicit preview script consent')
    await click('#decisionOK')
    await wait(600)
    if(process.env.ND_STORIES){
     if(await js("!!document.querySelector('#decisionOK')"))await click('#decisionOK')
     else if(await js("document.querySelector('#previewRun').textContent.includes('Запустить')")){
      await click('#previewRun')
      await until(()=>js("!!document.querySelector('#decisionOK')"),'repeat JS confirmation',3000)
      await click('#decisionOK')
     }
     await wait(900)
     result.urls=win.webContents.mainFrame.frames.map(f=>f.url.slice(-48))
     result.frameLog=await js("document.querySelector('#previewLog').textContent.slice(0,200)")
     const preview=win.webContents.mainFrame.frames.find(f=>f.url.includes('preview-shell.html'))||win.webContents.mainFrame.frames[0]
     assert.ok(preview,'interactive isolated iframe loaded')
     const readFrame=code=>preview.executeJavaScript(code)
     result.story=await readFrame(`({
       missing:['list','query','favView','favorite','copy','print','scriptTab','notesTab','close','shade','menu','title','body','length'].filter(id=>!document.getElementById(id)),
       items:document.querySelectorAll('#list [data-index],#list [data-id],#list [data-n]').length,
       handlers:typeof document.getElementById('menu')?.onclick, title:!!document.getElementById('title')?.textContent,
       protected:typeof window.nest==='undefined'&&typeof window.require==='undefined'
     })`)
     result.story.log=await js("document.querySelector('#previewLog').textContent.slice(0,200)")
     check(!result.story.missing.length&&result.story.title&&result.story.protected,'article initialized in sandbox')
     result.story.navigation=await readFrame(`(()=>{
       const el=id=>document.getElementById(id)
       const titles=new Set()
       for(let i=0;i<13;i++){
         titles.add(el('title').textContent)
         el('notesTab').click()
         if(!el('body').querySelector('.note'))return -1
         el('scriptTab').click()
         if(!el('body').querySelector('.beat'))return -2
         if(i<12)document.querySelector('[data-dir="1"]').click()
       }
       el('favorite').click()
       if(el('count').textContent!=='1')return -3
       document.querySelector('[data-dir="-1"]').click()
       if(el('position').textContent.trim()!=='12 / 13')return -4
       el('menu').click()
       if(!document.body.classList.contains('open'))return -5
       el('close').click()
       return titles.size
     })()`)
     check(result.story.navigation===13,'13 story cards, tabs, star, menu and navigation')
     await capture('stories')
     await click('#previewRun');await wait(300)
     return finish(0)
    }
    // The existing automatic preview can replace a pending approval when the
    // file selection changes; launch after the final file is visible.
    for(let i=0;i<3&&!await js("document.querySelector('#previewLog').textContent.includes('SELECTOR-HREF-OK')");i++){
     if(await js("!!document.querySelector('#decisionOK')"))await click('#decisionOK')
     else if(await js("document.querySelector('#previewRun').textContent.includes('Запустить')")){await click('#previewRun');await until(()=>js("!!document.querySelector('#decisionOK')"),'repeat JS confirmation',3000);await click('#decisionOK')}
     await wait(700)
    }
    try{await until(()=>js("document.querySelector('#previewLog').textContent.includes('SELECTOR-HREF-OK')"),'actual sandbox iframe script runs',9000)}
    catch(e){result.previewDiagnostic=await js("({address:document.querySelector('#previewAddress').value,status:document.querySelector('#previewStatus').textContent,log:document.querySelector('#previewLog').textContent,run:document.querySelector('#previewRun').textContent,frame:document.querySelector('#preview').getAttribute('sandbox')})");throw e}
    check(await js("document.querySelector('#previewLog').textContent.includes('#sources')&&!document.querySelector('#previewLog').textContent.includes('TypeError')"),'href selector works after sanitization')

    return finish(0)
   }
   if(process.env.ND_GITHUB){
    await wait(600)
    await js("if(document.body.dataset.theme==='light')document.querySelector('#theme').click()")
    await js("document.querySelector('#prompt').value='Скачай Нейроофис и подготовь окружение';document.querySelector('#composer').requestSubmit()")
    check(await js("document.querySelector('#githubPanel').open && document.querySelector('#githubSetup').checked"),'prompt recognized')
    await capture('github')
    if(process.env.ND_FORWARD){
     await click('#githubSubmit')
     await until(()=>js("!!document.querySelector('#decisionOK')"),'local consent')
     await click('#decisionOK')
     await wait(1800)
     result.after=await js("document.querySelector('#toast').textContent")
     check(turns.length===1&&turns[0].cwd===projectB&&turns[0].mcp&&turns[0].context,'natural language -> consent -> one MCP turn')
     return finish(0)
    }
    await click('#githubCancel')
    await js("document.querySelector('#prompt').value='Мой черновик'")
    await click('#githubOpen');await click('#githubOffice');await click('#githubSubmit')
    await wait(300)
    if(await js("!!document.querySelector('#decisionOK')"))await click('#decisionOK')
    await wait(1600)
    result.status=await js("document.querySelector('#githubStatus').textContent+' '+document.querySelector('#toast').textContent")
    await until(()=>js("document.querySelector('#githubLabel').textContent==='NeuroOffice'"),'project opened',4000)
    check(await js("document.querySelector('#prompt').value==='Мой черновик'"),'draft preserved')
    await until(()=>js("!!document.querySelector('#codexModel option[value=demo]')"),'demo available',3000)
    await change('#codexModel','demo');await click('#reasoningSummary')
    await click('.reasoning-tick:nth-child(4)')
    await change('#codexModel','');await change('#codexModel','demo')
    check(await js("document.querySelector('#effort').value==='high'"),'model reasoning retained')
    await wait(4000)
    await click('#reasoningSummary');await capture('reasoning')
    win.setSize(1020,640);await wait(300)
    check(await js("document.querySelector('#files').getBoundingClientRect().right<=innerWidth-136"),'caption button space')
    await click('#theme');await click('#reasoningSummary');await capture('reasoning-light')
    await click('#reasoningSummary')
    await js("document.querySelector('#composer').requestSubmit()")
    await wait(1350)
    result.after=await js("document.querySelector('#toast').textContent")
    check(turns.length===1&&turns[0].cwd===projectB&&turns[0].mcp&&turns[0].context&&turns[0].effort==='high','one Codex turn with MCP in correct folder')
    return finish(0)
   }
   if(process.env.ND_LOGOUT){
    await wait(550)
    await click('#openSettings')
    await click('#reset')
    await until(()=>js("!!document.querySelector('#decisionOK')"),'logout dialog')
    await click('#decisionCancel');await wait(180)
    check(await js('window.nest.getSettings().then(s=>s.hasLicenseKey)'),'cancel retains license')
    await click('#reset')
    await until(()=>js("!!document.querySelector('#decisionOK')"),'confirm')
    await click('#decisionOK')
    await wait(600)
    await until(()=>js("!document.querySelector('#gate')?.hidden&&!!document.querySelector('#activation')").catch(()=>false),'first screen',9000)
    result.gate=await js("({visible:!document.querySelector('#gate').hidden,settings:document.querySelector('#settings').open})")
    check(await js("!document.querySelector('#gate').hidden&&document.querySelector('.layout').hidden&&document.querySelector('#activation').value===''&&!document.querySelector('#activation').readOnly"),'back at first screen')
    check(await js("window.nest.getSettings().then(s=>!s.hasLicenseKey)"),'no saved license')
    await capture('signed-out')
    await js("document.querySelector('#activation').value='fixture-license';document.querySelector('#activate').requestSubmit()")
    await until(()=>js("document.querySelector('#gate').hidden&&!document.querySelector('.layout').hidden"),'login again')
    return finish(0)
   }
   if(process.env.ND_LIGHT&&!process.env.ND_DIALOG){
    check(await js("window.nest.workingProfiles('list',{}).then(()=>false,()=>true)"),'working profiles denied in Light')
    check(await js("window.nest.call('scheduled:list').then(()=>false,()=>true)"),'scheduled messages denied in Light')
    check(await js("document.querySelector('#workProfilesOption').hidden&&document.querySelector('#neuroOfficeMode').hidden"),'Pro-only controls hidden in Light')
    check(await js("getComputedStyle(document.querySelector('#githubOpen')).display==='none'"),'no GitHub in Light')
    await until(()=>js("document.querySelector('#agent').value==='flash'"),'light models')
    await click('#theme')
    await capture('light-home')
    for(const op of ['github:open','github:stop','codex:login','room:ask','terminal','send','opinion','lab:run']){
     check(await js('window.nest.call('+JSON.stringify(op)+').then(()=>false,e=>e.message.includes("Light"))'),'blocked '+op)
    }
    await js("document.querySelector('#prompt').value='Создай страницу';document.querySelector('#composer').requestSubmit()")
    await until(()=>js("!!document.querySelector('.lightSave')"),'Light response')
    check(await js("document.querySelector('#meterShort').textContent.includes('299')"),'updated credits')
    await until(()=>js("document.querySelector('#preview').srcdoc.includes('Чатик')&&!document.querySelector('#previewBox').hidden"),'automatic preview')
    check(fs.existsSync(path.join(projectA,'index-2.html')),'existing index preserved')
    await capture('light-chat')
    await js("document.querySelector('#prompt').value='Добавь кнопку';document.querySelector('#composer').requestSubmit()")
    await until(()=>js("document.querySelector('#messages').textContent.includes('Отменить правку')"),'edit previous')
    await js("Array.from(document.querySelectorAll('.lightSave')).find(x=>x.textContent.includes('Отменить')).click()")
    await until(()=>js("document.querySelector('#messages').textContent.includes('Изменения отменены')"),'undo')
    await click('[data-page=code]')
    await click('#new')
    await until(()=>js("!document.querySelector('#welcome').hidden"),'new Light chat')
    return finish(0)
   }
   await until(()=>js("!document.querySelector('#ndWorkMode').disabled"),'mode')
   if(process.env.ND_DIALOG){
    await wait(650)
    if(!process.env.ND_LIGHT)await change('#agent','claude')
    await capture('home')
    const submit=async s=>{await change('#prompt',s);await js("document.querySelector('#composer').requestSubmit()")}
    const idle=()=>until(()=>js("document.querySelector('#activity').hidden"),'idle')
    await submit('Проверь переход между чатом и редактором. Покажи, что изменилось.')
    await wait(350);await capture('progress')
    await idle();await capture('dialog')
    result.theme=await js("document.body.dataset.theme")
    await click('#theme');await wait(350);await capture('alternate')
    result.second=await js("document.body.dataset.theme")
    check(await js("document.querySelectorAll('#messages .dialogCode code').length===1&&!!document.querySelector('.dialogTable')"),'Markdown')
    check(await js("!document.querySelector('.retryTurn')&&!document.querySelector('#messages').textContent.includes('Повторить')&&!!document.querySelector('#messages .assistant .msgActions button')"),'copy available without retry')
    await submit('Проверка остановки')
    await until(()=>js("!document.querySelector('#activity').hidden"),'second request')
    await click('#send')
    await idle()
    check(await js("document.querySelector('#taskState').textContent==='Остановлено'"),'stop')
    await click('#new')
    await submit('Второй диалог')
    await click('.session button')
    check(await js("!!document.querySelector('.peek')"),'history during generation')
    await idle()
    await click('.peek button')
    check(await js("document.querySelectorAll('#messages .user').length===1"),'isolated')
    await submit('Ошибка');await idle()
    check(await js("document.querySelector('#messages .warning')?.textContent.includes('Проверка ошибки')"),'error')
    for(const id of ['localStatus','secureRoom','roomOpen'])await click('#'+id)
    check(await js("!document.querySelector('#room').open&&!document.querySelector('dialog[open]')"),'Room never opens in Light')
    return finish(0)
   }
   if(previewUI){
    const val=s=>js("document.querySelector("+JSON.stringify(s)+").value")
    const preview=()=>js("!document.querySelector('#design').hidden&&!document.querySelector('#previewBox').hidden&&document.querySelector('#source').hidden")
    await click('#theme')
    await capture('sidebar')
    await click('#ndWorkMode')
    check(await js("document.querySelectorAll('#ndPicker .ndChoice').length===3 && document.querySelector('#ndPicker').textContent.includes('Презентации')"),'three custom mode choices')
    await click('#ndChoice0')
    await click('#selectProject')
    check(await js("document.querySelector('#projectList').matches(':popover-open') && document.querySelector('#project').offsetWidth>0"),'project list menu')
    await click('#selectProject')
    await click('#projectMore')
    check(await js("document.querySelector('#roomOpen').offsetWidth>0 && document.querySelector('#labOpen').offsetWidth>0"),'environment and copy accessible')
    await click('#projectMore')
    await click('#toolsButton')
    check(await js("document.querySelector('#hub').offsetWidth>0 && document.querySelector('.nd-library-btn').offsetWidth>0"),'tool menu')
    await capture('tools')
    await click('#toolsButton')
    await click('#fileTab')
    await until(()=>js("document.querySelector('#sideTree .entry')?.offsetWidth>0"),'left files visible')
    await capture('tree')
    await click('#collapse')
    check(await js("document.querySelector('#rail').offsetWidth<65 && document.querySelector('#fileDock').offsetWidth>0"),'collapsed rail')
    await capture('dock')
    await click('#fileDock')
    await click('#files')
    check(await js("!document.querySelector('#sideTree #treePanel')&&document.querySelector('#treePanel').offsetWidth>0"),'tree moved back to right')
    await click('#files')
    await click('[data-page=browser]')
    await until(()=>js("document.querySelector('#regionTime').textContent.length>4"),'region clock')
    check(await js("document.querySelector('#regionName').textContent.includes('nl-NL') && document.querySelector('#regionName').textContent.includes('Europe/Amsterdam')"),'profile locale and zone')
    check(await js("window.nest.browser('status').then(s=>s.provider==='nest'&&!s.running&&!JSON.stringify(s).includes('only-test-secret'))"),'browser selected without secrets')
    for(const op of ['auth','terminal','send','codex:status','codex:login','codex:install','opinion','usage','lab:run']){
     check(await js("window.nest.call("+JSON.stringify(op)+",{}).then(()=>false,e=>e.message.includes('Kill Switch'))"),'protected '+op)
    }
    check(await js("window.nest.browser('use','dolphin').then(()=>false,()=>true)"),'third party launch blocked')
    await capture('browser')
    await click('[data-page=code]')
    await change('#prompt','Идея проекта')
    await js("document.querySelector('#composer').requestSubmit()")
    await until(()=>js("!!document.querySelector('#decisionCancel')"),'protected prompt handoff')
    await click('#decisionCancel')
    check(await val('#prompt')==='Идея проекта','draft retained')
    return finish(0)
   }
   if(roomUI){
    await click('#roomOpen')
    const done=()=>until(()=>js("!document.querySelector('#rRun').disabled || !document.querySelector('#rRetry').hidden"),'WSL',90000)
    await until(()=>js("document.querySelector('#room').open"),'room opened')
    await done()
    await capture('home')
    check(await js("document.querySelector('#rStatus').classList.contains('ready')"),await js("document.querySelector('#rInfo').textContent")||'room active')
    check(await js("window.nest.call('terminal',{}).then(()=>false,()=>true)"),'local terminal blocked')
    if(process.env.ND_STREAM){
     await change('#rPrompt','Проверь проект')
     await click('#rRun')
     await wait(850)
     result.stream=await js("document.querySelector('#rFeed').textContent.slice(0,200)+' / '+document.querySelector('#rInfo').textContent")
     await until(()=>js("!!document.querySelector('#rFeed table')"),'real-time table')
     await capture('stream')
     await until(()=>js("document.querySelectorAll('#rFeed p').length>150"),'long answer')
     await js("document.querySelector('#rScroll').scrollTop=0")
     await done();await wait(200)
     check(await js("document.querySelector('#rScroll').scrollTop<10&&!document.querySelector('.roomTail').hidden"),'scroll stays')
     check(await js("!document.querySelector('#rFeed .dialogTurn img')&&document.querySelectorAll('#rFeed .dialogCode').length===2"),'untrusted HTML and incomplete code')
     check(await js("!document.querySelector('#rFeed').textContent.includes('Повторить')"),'no retry in room')
     await click('.roomTail')
     await change('#rPrompt','Отмена');await click('#rRun')
     await wait(700);await click('#rStop');await done()
     check(await js("document.querySelector('#rFeed').textContent.includes('Остановлено')"),'room abort')
     return finish(0)
    }
    if(switching){
     await click('#rBuild')
     await change('#rPrompt','Сайт кафе')
     await click('#rRun')
     await done()
     check(await js("document.querySelector('#rFrame').srcdoc.includes('Тестовое кафе')&&!document.querySelector('#rFrame').srcdoc.includes('window.bad')"),await js("document.querySelector('#rInfo').textContent")||'agent preview')
     check(requests.length===1&&requests[0].includes('Сайт кафе'),'one request')
     await click('#rSource')
     check(await js("document.querySelector('#rFile').value==='index.html'"),'assistant site created in project')
     await click('#rChat')
     await click('#rScriptMode')
     await change('#rPrompt','Скрипт на Python')
     await click('#rRun')
     await done()
     check(await js("document.querySelector('#rFile').value==='main.py'&&document.querySelector('#rText').value.includes('Ready')&&document.querySelector('#rInfo').textContent.includes('Синтаксис проверен')"),'Python proposal checked')
     check(requests.length===2,'one request per task')
     await click('#rBlank')
     await change('#rFile','draft.py')
     await change('#rText','draft only')
     await click('#rExit')
     await until(()=>js("!!document.querySelector('#decisionCancel')"),'confirm')
     await click('#decisionCancel')
     check(await js("document.querySelector('#room').open"),'cancel keeps room open')
     await js('window.sameWindowAfterExit=true')
     await click('#rExit')
     await until(()=>js("!!document.querySelector('#decisionOK')"),'confirm')
     await click('#decisionOK')
     await wait(1200)
     result.after=await js("({same:!!window.sameWindowAfterExit,room:document.querySelector('#room').open,local:!document.querySelector('.layout').hidden,problem:document.querySelector('#rInfo').textContent})")
     await capture('exit')
     check(!result.after.room&&result.after.local&&result.after.same,'return to local without reload')
     check(await js("window.nest.call('state').then(s=>s.roomDefault===false&&!s.room.enabled)"),'local persisted')
     await click('#roomOpen')
     await until(()=>js("document.querySelector('#room').open&&document.querySelector('#rStatus').classList.contains('ready')"),'reopened')
     check(await js("document.querySelector('#rText').value==='draft only'"),'draft restored')
     check(await js("window.nest.call('state').then(s=>s.roomDefault&&s.room.enabled)"),'room persisted')
     return finish(0)
    }
    await click('#rExample')
    await done()
    check(await js("document.querySelector('#rFrame').srcdoc.includes('Волна')&&!document.querySelector('#rPreview').hidden"),await js("document.querySelector('#rInfo').textContent")||'sample active')
    await capture('site')
    await click('#rPhone')
    check(await js("document.querySelector('#rFrame').clientWidth===390"),'mobile width')
    await capture('phone')
    await click('#rSource')
    check(await js("document.querySelector('#rText').value.includes('Волна')"),'sample source')
    await click('#rDemo')
    await done()
    await capture('shell')
    check(await js("document.querySelector('#rLog').textContent.includes('git version')"),'toolchain')
    await click('#rBlank')
    await change('#rFile','hello.py')
    await change('#rText','print("NestDesk")')
    await click('#rSave')
    await done()
    check(await js("document.querySelector('#rFiles').textContent.includes('hello.py')"),'saved in guest')
    await click('#rPlay')
    await until(()=>js("!!document.querySelector('#decisionOK')"),'run confirmation')
    await click('#decisionOK')
    await done()
    check(await js("document.querySelector('#rLog').lastChild.textContent.includes('NestDesk')"),'guest executed saved file')
    return finish(0)
   }
   if(onlyCore){
    check(await js("window.nest.browser('status').then(s=>s.provider==='nest'&&!s.paired&&!s.running)"),'fresh license defaults to Nest without Dolphin')
    fs.writeFileSync(path.join(projectA,'secret.txt'),'never read')
    await require('./lab-flow.cjs')({check,js,click,change,until,capture,projectA,requests})
    return finish(0)
   }
   await js("document.querySelector('#model').dispatchEvent(new MouseEvent('mousedown',{button:0,bubbles:true,cancelable:true}))")
   check(await js("document.querySelectorAll('#ndPicker .ndChoice').length===4&&document.querySelector('#ndPicker').matches(':popover-open')"),'custom model menu')
   check(await js("getComputedStyle(document.querySelector('#ndPicker')).borderRadius==='15px'"),'menu styling loaded')
   await capture('model')
   await js("document.querySelector('#model').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}));document.querySelector('#model').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))")
   check(await js("document.querySelector('#model').value==='sonnet'&&!document.querySelector('#ndPicker')"),'keyboard selects model')
   await click('#theme')
   await click('#model')
   await capture('model-dark')
   await click('#ndChoice0')
   await click('#hub')
   await until(()=>js("Array.from(document.querySelectorAll('#hubTabs button')).some(n=>n.textContent==='Расписание')"),'schedule tab')
   await js("Array.from(document.querySelectorAll('#hubTabs button')).find(n=>n.textContent==='Расписание').click()")
   await until(()=>js("!!document.querySelector('#hubBody textarea')"),'schedule form')
   await click('.dailyTime select')
   check(await js("document.querySelector('#studio #ndPicker').matches(':popover-open')"),'picker above modal')
   await click('#ndChoice10')
   await change('#hubBody textarea','Проверь, проходят ли тесты проекта')
   await click('#hubBody .primary')
   await capture('schedule')
   check(await js("document.querySelector('#decisionOK').textContent==='Включить расписание'&&document.activeElement.id==='decisionCancel'"),'safe schedule confirmation')
   check(await js("document.querySelector('#decisionBody').textContent.includes('10:00')"),'chosen time shown')
   await click('#decisionCancel')
   check(await js("window.nest.call('studio').then(x=>x.config.schedules.length===0)"),'cancelled schedule not saved')
   await click('#hubClose')
   await click('#theme')
   await click('#openSettings')
   await until(()=>js("!document.querySelector('#codexInstall').hidden"),'install button')
   await click('#codexInstall')
   await click('#decisionOK')
   await until(()=>js("!document.querySelector('#codexLogin').hidden"),'login button')
   await capture('codex')
   await click('#codexDevice')
   await until(()=>js("document.querySelector('#codexCode').textContent==='TEST-CODE'"),'one time code')
   check(await js("!document.querySelector('#codexCopy').hidden&&!document.querySelector('#codexReopen').hidden"),'manual login controls available')
   await until(()=>js("document.querySelector('#codexStatus').textContent.includes('Вход выполнен')"),'signed')
   check(await js("!document.querySelector('#codexCode').textContent"),'device code cleared')
   await click('#closeSettings')
   await change('#agent','codex')
   await until(()=>js("document.querySelector('#codexManage').textContent==='Аккаунт'"),'signed Codex')
   await change('#codexModel','load')
   await until(()=>js("document.querySelector('#codexModel').options.length===3"),'model list')
   await click('#meters')
   await until(()=>js("document.querySelector('#bars').textContent.includes('84%')"),'Codex usage')
   await click('#eco')
   check(await js("document.querySelector('#effort').value==='low'&&document.querySelector('#effort').disabled"),'low reasoning in economy mode')
   await click('#closeLimits')
   await change('#agent','claude')
   check(await js("!document.querySelector('#compact').textContent.includes('84%')"),'separate provider limits')
   await click('#ctx')
   await until(()=>js("!!document.querySelector('#hubBody textarea')"),'memory panel')
   await change('#hubBody textarea','Fixture memory 070')
   await click('#hubBody .primary')
   await until(()=>js("!document.querySelector('#studio').open"),'save memory')
   await js("document.querySelector('#prompt').value='Проверь список проектов';document.querySelector('#composer').requestSubmit();document.querySelector('#prompt').value='Покажи, где отбираются активные проекты';document.querySelector('#enqueue').click()")
   await until(()=>Promise.resolve(prompts.length===2),'queue')
   await until(()=>js("document.querySelector('#activity').hidden"),'complete')
   check(prompts[1].includes('Fixture memory 070')&&prompts[1].includes('Покажи, где отбираются активные проекты'),'queue and memory')
   check(prompts[1].includes('Отвечай кратко.'),'economy prompt applied')
   check(await js("document.querySelector('.outcome').textContent==='Код 0'&&document.querySelector('.touched').title==='sample.txt'"),'command result and changed file')
   await click('#crew')
   check(await js("document.querySelector('#parallel').disabled"),'no parallel action without draft')
   await capture('crew')
   await click('#suggestReview')
   check(await js("document.querySelector('.opLink').hidden"),'suggestions disabled locally')
   await click('#suggestReview')
   await click('#chooseReview')
   await until(()=>js("!!document.querySelector('#opFiles input')"),'review checkboxes')
   check(await js("document.querySelector('#opRun').disabled"),'no default file selection')
   await click('#opFiles input')
   await until(()=>js("!document.querySelector('#opRun').disabled"),'review ready')
   check(await js("document.querySelector('#opText').textContent.includes('-Synthetic project')&&document.querySelector('#opText').textContent.includes('+Synthetic edit')"),'diff preview')
   await change('#opProvider','claude')
   await capture('opinion')
   check(!opPrompts.length&&prompts.length===2,'review draft spent no requests')
   const sent=await js("document.querySelector('#opText').textContent")
   await click('#opRun')
   await until(()=>js("!document.querySelector('#opAgain').hidden"),'review completed')
   check(opPrompts.length===1&&opPrompts[0]===sent&&!sent.includes('Fixture memory 070')&&prompts.length===2,'confirmed diff only')
   check(await js("document.querySelector('#opAnswer').textContent.includes('Проверка завершена')"),'review streamed')
   await click('#opClose')
   await change('#agent','codex')
   await click('#meters')
   await until(()=>js("document.querySelector('.spendCard strong').textContent.replace(/\\D/g,'')==='5304'"),'reported usage includes review')
   check(await js("!document.querySelector('#quotaAlert').hidden&&document.querySelector('#quotaNotice').textContent.includes('84%')"),'quota warning threshold')
   await capture('usage')
   await click('#eco')
   await click('#closeLimits')
   await change('#agent','claude')
   await click('#reviewLast')
   await until(()=>js("!!document.querySelector('.hubRow .grow')"),'review list')
   await click('.hubRow .grow')
   await until(()=>js("document.querySelector('.reviewCode').textContent.includes('Synthetic project')"),'compare')
   await capture('review')
   await js("document.querySelector('.hubRow button:last-child').click()")
   await click('#decisionOK')
   await until(()=>Promise.resolve(fs.readFileSync(path.join(projectA,'sample.txt'),'utf8')==='Synthetic project'),'restore')
   check(true,'real rollback')
   await click('#hubClose')
   await click('#hub')
   await until(()=>js("!!document.querySelector('#hubBody .hubRow')"),'activity')
   await capture('hub')
   await click('#hubTabs button:nth-child(3)')
   await until(()=>js("!!document.querySelector('#hubBody input')"),'agents')
   await change('#hubBody input','Reviewer')
   await change('#hubBody textarea','Test Role')
   await click('#hubBody .primary')
   await until(()=>js("document.querySelector('#agent').options.length===3"),'custom agent')
   await click('#hubTabs button:nth-child(4)')
   await until(()=>js("document.querySelector('#hubBody textarea')?.value.includes('prompt')"),'plugins')
   await click('#hubBody .primary')
   await until(()=>js("!!document.querySelector('#hubBody .hubRow button')"),'plugin created')
   await click('#hubBody .hubRow button')
   check(await js("document.querySelector('#prompt').value.includes('риски')"),'plugin renders')
   await js("document.querySelector('#prompt').value=''")
   await js("document.querySelector('#messages article:last-child .runTrail').open=true;document.querySelector('#talk').scrollTop=99999")
   await until(()=>js("document.querySelector('#toast').hidden"),'chat notification cleared')
   await capture('chat')
   await click('#taskTitle')
   await change('#taskName','Активные проекты')
   await click('#renameTask .primary')
   await until(()=>js("document.querySelector('#taskTitle').textContent==='Активные проекты'"),'rename')
   await click('#pinTask')
   await until(()=>js("document.querySelector('#pinTask').classList.contains('chosen')"),'pin')
   await click('#messages .stepTool summary button')
   await until(()=>js("document.querySelectorAll('.cm-line').length>5"),'file from tool')
   check(await js("document.querySelector('.layout').classList.contains('paired')&&document.querySelectorAll('.taskPlan').length===2"),'chat and editor, saved plans')
   await js("document.querySelector('.taskPlan:last-of-type')?.setAttribute('open','');document.querySelector('#messages article:last-child .taskPlan').open=true; document.querySelector('#talk').scrollTop=99999")
   await until(()=>js("document.querySelector('#toast').hidden"),'toast closed')
   await capture('workbench')
   await js("document.querySelector('#source .cm-content').focus()")
   await win.webContents.insertText('// Draft ')
   await until(()=>js("!!document.querySelector('.fileTab.unsaved')"),'dirty tab')
   await click('#pickMore')
   await until(()=>js("!!document.querySelector('#pickList button')"),'file index')
   await change('#pickQuery','index.html')
   await click('#pickList button')
   await until(()=>js("document.querySelectorAll('.fileTab').length===2"),'two open tabs')
   await click('[data-page=design]')
   await click('#splitPreview')
   await until(()=>js("document.querySelector('#preview').srcdoc.includes('#e9f2ff')"),'live CSS preview')
   await js("document.querySelector('#source .cm-content').focus()")
   await win.webContents.insertText('Добро пожаловать')
   await until(()=>js("document.querySelector('#preview').srcdoc.includes('Добро пожаловать')"),'live draft preview')
   await change('#previewSize','390')
   check(await js("document.querySelector('#preview').style.width==='390px'&&document.querySelector('#preview').srcdoc.includes('data:image/png;base64,')&&!document.querySelector('#preview').srcdoc.includes('window.bad')"),'responsive preview, local image and script exclusion')
   await capture('preview')
   await click('#focusPreview')
   check(await js("document.querySelector('#source').hidden"),'preview expands')
   await click('#focusPreview')
   await click('.fileTab.active .pinTab')
   check(await js("document.querySelector('.fileTab.pinned.active').textContent.includes('index.html')"),'pinned tab sorted')
   await click('.fileTab.active .pinTab')
   await js("document.querySelector('.panelGrip.right').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight'}))")
   check(await js("document.querySelector('#rail').offsetWidth===258"),'resizable rail')
   await js("document.querySelector('.panelGrip.right').dispatchEvent(new MouseEvent('dblclick'))")
   await click('#editMode')
   await click('.fileTab:not(.active) .tabName')
   check(await js("document.querySelector('#source').textContent.includes('// Draft ')&&document.querySelectorAll('.fileTab.unsaved').length===2"),'independent unsaved tabs')
   await click('#pickMore')
   await until(()=>js("!!document.querySelector('#pickList button')"),'index for markdown')
   await change('#pickQuery','guide.md')
   await click('#pickList button')
   await until(()=>js("document.querySelectorAll('.fileTab').length===3"),'markdown open')
   await click('#previewMode')
   await until(()=>js("document.querySelector('#preview').srcdoc.includes('<h1>Тест Markdown</h1>')"),'Markdown preview')
   await click('.fileTab:nth-child(2) .tabName')
   await click('#findFile')
   await change('#findTerm','activeProjects')
   await click('#nextHit')
   await click('#toChat')
   check(await js("document.querySelector('#prompt').value.includes('activeProjects')"),'selection in chat')
   await js("window.dispatchEvent(new Event('beforeunload',{cancelable:true}))")
   await until(()=>js("!!document.querySelector('#decision')"),'confirm exit')
   await click('#decisionCancel')
   check(await js("document.querySelectorAll('.fileTab.unsaved').length===2"),'cancelled exit keeps drafts')
   const scheduled=await js("(async()=>{const {root}=await window.nest.call('state');await window.nest.call('configure',{root,type:'schedules',value:{time:new Date().toTimeString().slice(0,5),prompt:'test'}});return [await window.nest.call('due'),await window.nest.call('due')]})()")
   check(scheduled[0].length===1&&!scheduled[1].length,'schedule once per day')
   finish(0)
  }catch(e){try{result.diagnostics=await js("({notice:document.querySelector('#notice')?.textContent,startup:document.querySelector('#startup')?.hidden,gate:document.querySelector('#gate')?.hidden,layout:document.querySelector('.layout')?.hidden})")}catch{}finish(1,e)}
 })
})
setTimeout(()=>finish(2,Error('Integrated fixture timeout')),95000).unref()
require(path.join(base,'main.js'))





