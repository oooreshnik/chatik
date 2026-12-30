'use strict'
// Offline end-to-end fixture using real NestDesk main, preload, and bundled renderer.
const {app,dialog}=require('electron')
const assert=require('node:assert/strict'),fs=require('fs'),path=require('path'),os=require('os')
const previewUI=process.env.ND_PREVIEW==='1'
const switching=process.env.ND_SWITCH==='1'
const roomUI=process.env.ND_ROOM_UI==='1'
const onlyCore=process.env.ND_ONLY_CORE==='1',requests=[]
const worktreeFixture=process.env.ND_WORKTREE==='1'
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
app.commandLine.appendSwitch('disable-gpu');if(!process.env.ND_GATE)app.commandLine.appendSwitch('force-prefers-reduced-motion')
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
const gitFixture=(dir,...args)=>require('node:child_process').execFileSync('git',['-c','user.name=Fixture','-c','user.email=fixture@example.invalid','-C',dir,...args],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim()
let fixtureHead
if(worktreeFixture){gitFixture(projectA,'init','-b','main');gitFixture(projectA,'add','.');gitFixture(projectA,'commit','-m','fixture');fixtureHead=gitFixture(projectA,'rev-parse','HEAD');fs.writeFileSync(path.join(projectA,'sample.txt'),'Dirty original');fs.writeFileSync(path.join(projectA,'private.txt'),'Untracked origin')}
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
let releaseLogin;const validationGate=new Promise(r=>releaseLogin=r)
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
require.cache[setupPath].exports=opts=>realSetup({...opts,validate:async key=>{await validationGate;await wait(800);return key==='fixture-license'?fixture:{ok:false}},run:async()=>({out:'Dolphin Anty'}),fetchJson:async(_,x)=>({status:200,body:{success:JSON.parse(x.body).token==='fixture-token'}})})
if(process.env.ND_GITHUB){
 const gh=require(path.join(base,'github.js'))
 gh.checkout=async(d,id)=>({root:projectB,id})
 gh.prepare=async()=>{}
 require(path.join(base,'route.js')).via=async()=>({status:200,text:async()=>''})
}
const neuroBrowserCalls=[]
if(process.env.ND_NEUROOFFICE==='1'){
 require(path.join(base,'route.js')).via=async()=>({status:200,text:async()=>''})
 let running=false
 require(path.join(base,'browser.js')).browser=()=>({status:()=>({running,paused:false}),open:async(url,signal,target)=>{if(signal?.aborted)throw Error('aborted');running=true;neuroBrowserCalls.push({url,target});return {targetId:target||'fixture-tab-'+neuroBrowserCalls.length}},stop(){running=false},pause(){},page(){throw Error('unexpected browser page')}})
}
let mockCli={installed:false}
const accessLog=[],turns=[],stoppedTurns=[]
let voiceFixture
if(process.env.ND_CHAT_PARALLEL==='1'||worktreeFixture)require(path.join(base,'route.js')).via=async()=>({status:200,text:async()=>''})
if(process.env.ND_ORCHESTRATOR==='1'){
 require(path.join(base,'route.js')).via=async()=>({status:200,text:async()=>''})
 require(path.join(base,'assistant-live.js')).createLiveAssistant=opts=>{
  voiceFixture=opts
  return {handle:async op=>op==='assistant:status'?{configured:true,voice:'Kore',seconds:180,completion:false,memory:false,search:false}:op==='assistant:start'?{id:'live-fixture',seconds:180}:{ok:true},stop(){},notifyCompletion(){}}
 }
}

if(previewUI){
 const cli=require(path.join(base,'codex.js'))
 mockCli={installed:true,managed:true,version:'0.180.0',signed:true}
 cli.binary=()=> 'fixture'
 cli.status=async()=>mockCli
 require(path.join(base,'agents.js')).codex=({emit,cwd,writable,githubMcp,prompt,effort,session})=>{
  turns.push({cwd,mcp:!!githubMcp,context:prompt.includes('chatik_github'),effort,session})
  accessLog.push(writable)
  if(worktreeFixture){
    const isSource=prompt.includes('Worktree source live')
    let finish;const done=new Promise(r=>finish=r)
    emit({kind:'session',value:isSource?'source-fixture-thread':'copy-fixture-thread'})
    emit({kind:'text',value:'Synthetic worktree fixture'})
    if(!isSource){fs.writeFileSync(path.join(cwd,'copy-only.txt'),'COPY');setTimeout(()=>finish(''),150)}
    return {done,stop(){finish('Stopped fixture')},respond(){}}
   }
   if(process.env.ND_CHAT_PARALLEL==='1'||process.env.ND_NEUROOFFICE==='1'){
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
  if(process.env.ND_LIVE_WORK==='1'){
   const threadId='fixture-provider-thread',providerTurnId='fixture-provider-turn-'+turns.length
   emit({kind:'session',value:threadId});emit({kind:'provider-turn',threadId,turnId:providerTurnId})
   const live=(type,phase,itemId,label,meta={})=>emit({kind:'live-work',event:{type,phase,itemId,label,at:Date.now(),...meta}})
   emit({kind:'tool',value:'Bash  npm test'})
   live('command','started','raw-command-id','Fixture command',{status:'running'})
   live('context','updated','raw-context-id','Fixture context',{action:'compaction'})
   live('file','started','raw-file-id','Fixture file',{fileCount:1})
   let finish,done=false;const result=new Promise(r=>finish=r),timers=[]
   const schedule=(ms,fn)=>timers.push(setTimeout(()=>{if(!done)fn()},ms))
   const end=message=>{if(done)return;done=true;timers.forEach(clearTimeout);finish(message)}
   schedule(180,()=>{
    live('command','updated','raw-command-id','Fixture command',{outputBytes:128,rawOutput:'PRIVATE_FIXTURE_STDOUT_MUST_NOT_LEAK'})
    live('mcp','started','raw-mcp-id','Fixture MCP',{status:'running'})
    live('plan','updated','raw-plan-id','Fixture plan',{completedCount:1,totalCount:2})
    live('web','completed','raw-web-id','Fixture web search')
    live('agent','updated','raw-agent-id','Fixture agent',{subagentCount:2})
   })
   schedule(2300,()=>{
    live('command','completed','raw-command-id','Fixture command',{exitCode:0,durationMs:520,outputBytes:128})
    live('command','completed','raw-command-id','Fixture command',{exitCode:0,durationMs:520,outputBytes:128})
    live('file','completed','raw-file-id','Fixture file',{fileCount:1,added:1,changed:1})
    live('mcp','failed','raw-mcp-id','Fixture MCP',{status:'failed'})
    live('warning','updated','raw-warning-id','Fixture warning',{warningCode:'context'})
    live('hook','completed','raw-hook-id','Fixture hook',{hookKind:'pre-tool'})
    live('model','updated','raw-model-id','Fixture model',{modelFrom:'gpt-5.3',modelTo:'gpt-5.4'})
    const image=(id,p,turn=providerTurnId)=>emit({kind:'live-work-image',event:{type:'image-view',phase:'completed',itemId:id,label:'Fixture image',at:Date.now()},imagePath:p,providerThreadId:threadId,providerTurnId:turn})
    const validRaster=path.join(cwd,'fixture-scene.png'),pixels=Buffer.alloc(800*500*4,190)
    fs.writeFileSync(validRaster,require('electron').nativeImage.createFromBitmap(pixels,{width:800,height:500}).toPNG())
    image('raw-image-id',validRaster)
    image('raw-foreign-turn',validRaster,'other-turn')
    const outside=path.join(home,'outside-fixture.png');fs.copyFileSync(validRaster,outside);image('raw-outside-image',outside)
   })
   schedule(3300,()=>{emit({kind:'provider-terminal',threadId,turnId:providerTurnId,status:'completed',terminal:true});end('')})
   return {done:result,stop(){end('Stopped fixture')},respond(){}}
  }
  return {done:Promise.resolve(''),stop(){}}
 }
}
require(path.join(base,'codex.js')).controller=({inform})=>({
 stop(){},cancelLimits:async()=>{},selection:(model,effort)=>({model,effort}),busy:()=>false,
 async handle(op,data){
  if(op==='codex:limits'){
   if(process.env.ND_ORCHESTRATOR==='1')return [{kind:'primary',label:'5 часов',percent:turns.length?53:5,until:2000000000000},{kind:'secondary',label:'7 дней',percent:turns.length?9:1,until:2000000100000}]
   return [{kind:'primary',label:'5 часов',percent:84,until:0}]
  }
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
const reportFile=path.join(root,(process.env.ND_NEUROOFFICE?'fixture-neurooffice-'+(process.env.ND_LIGHT?'light':process.env.CHATIK_INTERNAL_NEUROOFFICE==='1'?'internal':'production')+'-':worktreeFixture?'fixture-worktree-':process.env.ND_CHAT_PARALLEL?'fixture-parallel-chat-':process.env.ND_LIVE_WORK?'fixture-live-work-':process.env.ND_NOTIFICATIONS?'fixture-notifications-':process.env.ND_ORCHESTRATOR?'fixture-orchestrator-':process.env.ND_FORWARD?'fixture-forward-':previewUI?'fixture-preview-':switching?'fixture-switch-':roomUI?'fixture-room-':onlyCore?'fixture-core-':'fixture-studio-')+version+(packed?'-packed':'-source')+(corrupt?'-recovery':'')+'.json')
const screenshotFile=path.join(root,(previewUI?'fixture-preview-':switching?'fixture-switch-':roomUI?'fixture-room-':onlyCore?'fixture-core-':'fixture-studio-')+version+(packed?'-packed.png':'-source.png'))
function check(value,label){assert.ok(value,label);result.checks.push(label)}
let finished=false
function finish(code,e){if(finished)return;finished=true;result.passed=code===0;if(e)result.error=String(e.message||e).slice(0,400);fs.writeFileSync(reportFile,JSON.stringify(result,null,2));console.log(JSON.stringify(result));app.exit(code)}
async function until(fn,label,timeout=14000){const limit=Date.now()+timeout*2;while(Date.now()<limit){if(await fn())return;await wait(100)}throw Error('Timeout: '+label)}
app.on('browser-window-created',(_,win)=>{
 if(process.env.AUDIT){win.webContents.on('did-fail-load',(_,code,msg)=>console.log(code,msg));win.webContents.on('dom-ready',()=>console.log('DOM ready'));win.webContents.on('render-process-gone',(_,d)=>console.log(d))}
 win.webContents.on('console-message',(_,level,msg)=>{if(level>=3)console.log('renderer',msg.slice(0,160))});win.hide();win.webContents.setBackgroundThrottling(false)
 win.webContents.once('did-finish-load',async()=>{
  if(process.env.ND_GITHUB||process.env.ND_DIALOG||process.env.ND_STREAM||process.env.ND_CHAT_PARALLEL||process.env.ND_ORCHESTRATOR)win.webContents.on('console-message',(_,level,msg)=>{if(level>=2)(result.logs??=[]).push(msg.slice(0,210))})
  const js=script=>win.webContents.executeJavaScript(script)
  const click=selector=>js('document.querySelector('+JSON.stringify(selector)+').click()')
  async function clickVisible(selector){
   const xy=await js('(()=>{const n=document.querySelector('+JSON.stringify(selector)+');if(!n||n.disabled)return null;const r=n.getBoundingClientRect(),x=Math.round(r.x+r.width/2),y=Math.round(r.y+r.height/2);return r.width&&r.height&&n.contains(document.elementFromPoint(x,y))?{x,y}:null})()')
   check(!!xy,'visible pointer target '+selector);win.webContents.sendInputEvent({type:'mouseDown',button:'left',clickCount:1,...xy});win.webContents.sendInputEvent({type:'mouseUp',button:'left',clickCount:1,...xy});await wait(100)
  }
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
   releaseLogin();if(process.env.ND_CHAT_PARALLEL||process.env.ND_LIGHT||worktreeFixture){if(stillLocked)result.checks.push('skills IPC locked before synthetic validation')}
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
   await until(()=>js("!document.querySelector('.layout').hidden && document.querySelector('#startup').hidden && !document.querySelector('.layout').inert"),'stored login',80000)
   if(process.env.AUDIT){
    await require('./visual-audit.cjs')({win,js,click,change,until,wait,check})
    return finish(0)
   }
   if(process.env.ND_NEUROOFFICE==='1'){
    // Real main/preload/workspace and renderer; fixed protected browser URLs mocked.
    await until(()=>js("!document.querySelector('#ndWorkMode').disabled"),'mode selector ready')
    const enabled=process.env.CHATIK_INTERNAL_NEUROOFFICE==='1'&&!process.env.ND_LIGHT
    const state=()=>js("window.nest.call('state')")
    const before=await state()
    check((await js("window.nest.appInfo()")).internalNeuroOffice===enabled,'main flag gated by authorized non-Light session')
    check(await js("!document.querySelector('#neuroOfficeMode')"),'no duplicate entry')
    check(await js("!!document.querySelector('#ndWorkMode option[value=neurooffice]')")===enabled,'internal option gated')
    check(await js("document.querySelectorAll('#ndWorkMode option').length")=== (enabled?4:3),'normal modes preserved')
    if(!enabled){
     const payload=JSON.stringify({root:before.root,workMode:'code',internalMode:'neurooffice'})
     check(await js("window.nest.call('chat:create',"+payload+").then(()=>false,()=>true)"),'forged internal chat rejected')
     check(await js("window.nest.browser('neurooffice:activate').then(()=>false,()=>true)"),'forged browser activation rejected')
     check(neuroBrowserCalls.length===0,'no protected browser opens in production/Light')
     return finish(0)
    }
    const selectMode=async i=>{await click('#ndWorkMode');await until(()=>js("!!document.querySelector('#ndChoice"+i+"')"),'mode choice visible');await click('#ndChoice'+i)}
    check(await js("document.querySelector('#ndWorkMode option[value=neurooffice]').textContent")==='Нейроофис','Russian sidebar label')
    await selectMode(3)
    await until(()=>js("document.querySelector('#ndWorkMode').value==='neurooffice'&&!document.querySelector('#neuroOfficePanel').hidden"),'mode and panel selected')
    await until(()=>neuroBrowserCalls.length===1,'protected GitHub opening')
    check(neuroBrowserCalls[0].url==='https://github.com/oooreshnik/NeuroOffice','enters fixed repo only')
    const neuro=(await state()).chats[0]
    check(neuro.internalMode==='neurooffice'&&neuro.workMode==='code','persisted independent internal flag, code skills')
    const invalid=JSON.stringify({root:before.root,workMode:'game',internalMode:'neurooffice'})
    check(await js("window.nest.call('chat:create',"+invalid+").then(()=>false,()=>true)"),'invalid internal/skills pair rejected')
    await until(()=>js("!document.querySelector('[data-neuro-tab=youtube]').disabled"),'browser idle')
    await click('[data-neuro-tab=youtube]');await until(()=>neuroBrowserCalls.length===2,'explicit YouTube click')
    check(neuroBrowserCalls[1].url==='https://www.youtube.com/','YouTube lazy and fixed')
    await selectMode(1);await until(()=>js("!!document.querySelector('#decisionCancel')"),'mode switch confirmation')
    await click('#decisionCancel');await until(()=>js("!document.querySelector('#ndWorkMode').disabled"),'cancel mode change')
    check((await state()).chats.length===1&&await js("document.querySelector('#ndWorkMode').value==='neurooffice'"),'cancel preserves active chat')
    await selectMode(1);await until(()=>js("!!document.querySelector('#decisionOK')"),'confirm other mode')
    await click('#decisionOK');await until(()=>js("document.querySelector('#ndWorkMode').value==='game' && document.querySelector('#neuroOfficePanel').hidden"),'switch away')
    check((await state()).chats.length===2,'new independent chat')
    check(await js("window.nest.browser('neurooffice:status').then(s=>!s.active)"),'leaves protected browser mode')
    // Old internal chat is second in the sidebar. Focusing it reactivates local UI, no network launch.
    await js("document.querySelectorAll('.session>button:first-of-type')[1].click()")
    await until(()=>js("document.querySelector('#ndWorkMode').value==='neurooffice'&&!document.querySelector('#neuroOfficePanel').hidden"),'focus stored internal chat')
    await until(()=>js("window.nest.browser('neurooffice:status').then(s=>s.active)"),'local activation')
    check(neuroBrowserCalls.length===2,'chat focus does not reopen browser')
    const recovered=await js("window.nest.call('recovery:view-save',"+ JSON.stringify({root:before.root,chatId:neuro.id,draft:'fixture recovery'})+")")
    check(recovered===true,'saved internal chat recovery view')
    win.webContents.reloadIgnoringCache()
    await until(()=>js("!document.querySelector('.layout').hidden&&document.querySelector('#startup').hidden&&document.querySelector('#ndWorkMode')?.value==='neurooffice'"),'recover internal chat after reload',35000)
    await until(()=>js("window.nest.browser('neurooffice:status').then(s=>s.active)"),'restored local panel active')
    check(neuroBrowserCalls.length===2,'recovery does not open GitHub or YouTube')
    check(await js("document.querySelector('#prompt').value==='fixture recovery'"),'draft restored')
    check((await state()).chats.some(c=>c.id===neuro.id&&c.internalMode==='neurooffice'&&c.workMode==='code'),'internal mode survived encrypted workspace reset')
    await click('#new');await until(()=>js("!document.querySelector('#welcome').hidden&&document.querySelector('#neuroOfficePanel').hidden"),'new normal chat')
    check(neuroBrowserCalls.length===2,'no browser auto-launch in other mode')
    await capture('neurooffice')
    return finish(0)
   }
   if(worktreeFixture){
    await until(()=>js("!document.querySelector('#mainCodexAction').hidden"),'local entry')
    await click('#mainCodexAction');await wait(150);if(await js("!!document.querySelector('#decisionOK')"))await click('#decisionOK')
    await until(()=>js("!document.querySelector('#assistantLiveButton').hidden"),'local Codex ready',15000)
    const ipc=(op,a={})=>js("window.nest.call("+JSON.stringify(op)+","+JSON.stringify(a)+")")
    const reject=(op,a)=>js("window.nest.call("+JSON.stringify(op)+","+JSON.stringify(a)+").then(()=>false,()=>true)")
    const st=await ipc('state'),source=await ipc('chat:create',{root:st.root,title:'Worktree source live',workMode:'code'})
    check(await reject('send',{root:st.root,parallel:true,prompt:'No confirmation',agent:'codex',write:true})&&turns.length===0,'main denies parallel launch without confirmation')
    const sourceSend={root:st.root,id:source.id,prompt:'Worktree source live',agent:'codex',write:true}
    await js("window.sourceFixture=window.nest.call('send',"+JSON.stringify(sourceSend)+").catch(e=>({error:e.message}));true")
    await until(()=>turns.length===1,'source actual mock task',15000)
    const pre=await ipc('worktree:prepare',{root:st.root,chatId:source.id})
    check(pre.dirty&&pre.head===fixtureHead&&pre.tracked===1&&pre.untracked===1,'dirty warning and committed baseline while original runs')
    const badScope={root:st.root,parallel:true,prompt:'Worktree copy',agent:'codex',write:true,worktreeToken:pre.token,worktreeConfirmed:true,worktreeAcceptDirty:true,worktreeChatId:'different'}
    check(await reject('send',badScope),'wrong chat cannot consume confirmation')
    const args={...badScope,worktreeChatId:source.id}
    const copy=await ipc('send',args)
    check(turns.length===2&&!turns[1].session&&turns[0].cwd!==turns[1].cwd,'second provider starts in separate folder and fresh session')
    check(copy.root===turns[1].cwd&&copy.projectId!==source.projectId&&copy.id!==source.id,'persistent distinct project and chat')
    check(fs.readFileSync(path.join(copy.root,'sample.txt'),'utf8')==='Synthetic project'&&!fs.existsSync(path.join(copy.root,'private.txt')),'copy uses HEAD, not uncommitted changes')
    check(fs.readFileSync(path.join(projectA,'sample.txt'),'utf8')==='Dirty original'&&gitFixture(projectA,'rev-parse','HEAD')===fixtureHead&&!fs.existsSync(path.join(projectA,'copy-only.txt')),'original untouched')
    const persisted=await ipc('state')
    check(persisted.worktreeRoots.includes(copy.root)&&persisted.activeTurns.some(x=>x.chatId===source.id),'isolated worktree registered while source still working')
    check(await reject('send',args),'confirmation cannot replay')
    await ipc('stop',{chatId:source.id});await js("window.sourceFixture")
    const selected=await ipc('project',{root:copy.root})
    check(selected.root===copy.root,'separate root reopens normally')
    const merge=await ipc('worktree:merge-preview',{root:copy.root,chatId:copy.id})
    check(merge.canMerge===false,'release merge disabled without cross-profile lease')
    check(await reject('worktree:merge',{root:copy.root,chatId:copy.id,token:'invalid',confirmed:true}),'release merge IPC unavailable')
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
    if(process.env.ND_VOICE_SNAPSHOT){
     await wait(400);await click('#assistantLiveButton')
     await until(()=>js("document.querySelector('#assistantLiveDialog').open"),'live dialog')
     await wait(380);await capture(process.env.ND_VOICE_SNAPSHOT)
     if(process.env.ND_VOICE_SNAPSHOT==='before')return finish(0)
    }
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
    await clickVisible('.assistant-proposal footer button:first-child')
    await until(()=>js("!document.querySelector('.assistant-proposal')"),'declined proposal removed')
    check((await state()).chats.length===0,'decline creates nothing')
    proposal=await voiceFixture.invokeTool('propose_action',{action:'create_chat',title:'Fixture voice created chat'},scope)
    await until(()=>js("!!document.querySelector('.assistant-proposal')"),'second proposal')
    check(await js("document.querySelector('.assistant-proposal').textContent.includes('Fixture voice created chat')"),'confirmed chat title visible before approval')
    await clickVisible('.assistant-proposal footer button:last-child')
    await until(async()=> (await state()).chats.length===1,'confirmed chat created')
    const chat=(await state()).chats[0],chatScope={root:before.root,chat:chat.id}
    check(chat.title==='Fixture voice created chat','confirmed voice title persisted')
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
    if(process.env.ND_NOTIFICATIONS==='1'||process.env.ND_LIVE_WORK==='1'){
     // Focus this optional fixture on the real normal composer and inbox, not a
     // second copy of the asynchronous voice-send flow already covered by core.
     check(turns.length===0,'no turn before explicit composer submit')
     await js("document.querySelector('#agent').value='codex';document.querySelector('#access').value='write';document.querySelector('#prompt').value='Fixture approved work';document.querySelector('#prompt').dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('#composer').requestSubmit()")
    }else{
     await voiceFixture.invokeTool('propose_action',{action:'send_task',chatId:chat.id,agent:'codex',access:'write',prompt:'Fixture approved work'},chatScope)
     await until(()=>js("!!document.querySelector('.assistant-proposal')"),'send proposal')
     check(turns.length===0,'no turn before explicit send approval')
     await capture('orchestrator')
     await click('.assistant-proposal footer button:last-child')
    }
    await until(()=>turns.length===1,'confirmed task',12000)
    if(process.env.ND_LIVE_WORK==='1'){
     await until(()=>js("!document.querySelector('#liveWorkHost').hidden"),'actual live-work summary',9000)
     check(await js("!document.querySelector('.lw-panel').open"),'live work collapsed by default')
     await click('.lw-summary')
     check(await js("!!document.querySelector('.runTrail + #liveWorkHost .lw-panel[open]')"),'inline work opened explicitly')
     await until(()=>js("!!document.querySelector('.lw-card[data-type=command]')"),'actual live-work command visible',5000)
     check(await js("document.querySelector('.lw-panel').dataset.active==='true'&&!!document.querySelector('.lw-card[data-type=command][data-phase=started],.lw-card[data-type=command][data-phase=updated]')"),'real active command event visible before terminal')
    }
    await until(()=>js("!!document.querySelector('.task-metrics')"),'metrics visible',9000)
    await js("document.querySelector('.task-metrics').open=true")
    check(await js("(()=>{const a=[...document.querySelectorAll('.task-quota-badge')];return a.length===2&&a[0].textContent==='5 часов −48%'&&a[1].textContent==='7 дней −8%'&&a[0].title.includes('48% всего пятичасового лимита')})()"),'exact quota badges -48% / -8%, total window tooltip')
    await js("document.querySelector('.task-metrics').open=false")
    check(turns[0].cwd===before.root&&accessLog[0]===true,'confirmed task uses exact project and write mode')
    if(process.env.ND_NOTIFICATIONS==='1'){
     // Separate opt-in fixture: real packaged notification journal + same UI entry.
     // Existing provider mock intentionally has no terminal proof; outcome must be unknown.
     const inbox=()=>js("window.nest.call('notifications:list',{scope:'local'})")
     await until(async()=>{const v=await inbox();return v?.healthy&&v.events.some(e=>e.chatId===chat.id)},'actual notification journal terminal event',9000)
     let notice=await inbox();const ownEvent=notice.events.find(e=>e.chatId===chat.id)
     check(ownEvent.type==='task-unknown'&&notice.localUnread===1&&notice.allUnread===1,'unconfirmed provider terminal stays unknown in actual journal')
     check(await js("window.nest.call('notifications:append',{type:'task-completed'}).then(()=>false,()=>true)"),'renderer cannot inject notification events')
     await js("document.querySelector('#notificationOpen').click()")
     await until(()=>js("document.querySelector('.command-center-dialog').open&&document.querySelector('.nc-row')"),'local notifications exact entry')
     check(await js("document.querySelectorAll('.nc').length===1&&document.querySelector('.nc-tabs button:first-child').getAttribute('aria-pressed')==='true'&&document.querySelector('.nc-row').textContent.includes('Исход задачи не подтверждён')"),'real local inbox same source and unknown label')
     await js("document.querySelector('.nc-row-actions button').click()")
     await until(async()=> (await inbox()).localUnread===0,'real IPC read action')
     check(await js("document.querySelector('#notificationUnread').hidden&&document.querySelector('#commandCenterUnread').hidden"),'local/global badges share read state')
     await js("new Promise(resolve=>{const d=document.querySelector('.command-center-dialog');d.addEventListener('close',()=>resolve(true),{once:true});d.close()})")
     await js("document.querySelector('#commandCenter').click()")
     await until(()=>js("document.querySelector('.command-center-dialog').open&&document.querySelector('.nc-row')"),'global notifications exact entry')
     check(await js("document.querySelectorAll('.nc').length===1&&document.querySelector('.nc-tabs button:last-child').getAttribute('aria-pressed')==='true'"),'one unified inbox global scope')
     await until(()=>js("document.querySelector('.ccd-voice-status')?.textContent.includes('доступно')"),'visible voice state')
     win.setSize(1020,640);await wait(250)
     check(await js("(()=>{const d=document.querySelector('.command-center-dialog'),v=document.querySelector('.ccd-voice-status'),n=document.querySelector('.nc');const dr=d.getBoundingClientRect(),vr=v.getBoundingClientRect(),nr=n.getBoundingClientRect();return dr.right<=innerWidth+1&&nr.right<=dr.right+1&&vr.right<=dr.right+1})()"),'notification and voice status fit narrow actual dialog')
     await js("document.querySelector('.command-center-dialog').close()")
     check(await js("window.nest.appInfo().then(x=>document.querySelector('#auth').textContent.trim()==='Чатик '+x.version)"),'footer actual packaged version metadata')
     await js("document.querySelector('#theme').click()");await wait(150)
     check(await js("window.nest.appInfo().then(x=>document.querySelector('#auth').textContent.trim()==='Чатик '+x.version)"),'footer version stable light/dark theme')
     win.setSize(1380,860);await wait(150)
     if(await js("!!document.querySelector('#decisionCancel')")){await click('#decisionCancel');await wait(150)}
     await voiceFixture.invokeTool('propose_action',{action:'create_chat',title:'Fixture second targeted chat'},{root:before.root,chat:chat.id})
     await until(()=>js("!!document.querySelector('.assistant-proposal')"),'second synthetic chat proposal')
     await click('.assistant-proposal footer button:last-child');await until(async()=> (await state()).chats.length===2,'second chat created')
     const second=(await state()).chats.find(c=>c.title==='Fixture second targeted chat')
     await js("(()=>{const r=[...document.querySelectorAll('.session')].find(x=>x.textContent.includes('Fixture voice created chat'));const b=r.querySelector('button');const p=b.getBoundingClientRect();b.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:p.left+8,clientY:p.top+8}))})()")
     await until(()=>js("!!document.querySelector('.chat-context-menu')"),'actual sidebar context menu')
     await js("[...document.querySelectorAll('.chat-context-menu button')].find(b=>b.textContent.includes('Переименовать')).click()")
     await until(()=>js("document.querySelector('#renameTask').open"),'rename exact target dialog')
     check(await js("document.querySelector('#taskName').value==='Fixture voice created chat'"),'context menu targets nonactive chat')
     await js("document.querySelector('#taskName').value='Fixture renamed target';document.querySelector('#renameTask form').requestSubmit()")
     await until(async()=> (await state()).chats.some(c=>c.id===chat.id&&c.title==='Fixture renamed target'),'exact target renamed')
     check((await state()).chats.some(c=>c.id===second.id&&c.title==='Fixture second targeted chat'),'other chat unchanged')
     await until(()=>js("!document.querySelector('#renameTask').open"),'rename dialog closed');await wait(180)
     if(await js("!!document.querySelector('#decisionCancel')")){await click('#decisionCancel');await wait(150)}
     await js("(()=>{const r=[...document.querySelectorAll('.session')].find(x=>x.textContent.includes('Fixture renamed target'));const b=r.querySelector('button');const p=b.getBoundingClientRect();b.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:p.left+8,clientY:p.top+8}))})()")
     await until(()=>js("!!document.querySelector('.chat-context-menu')"),'delete target menu')
     await js("[...document.querySelectorAll('.chat-context-menu button')].find(b=>b.textContent.includes('Удалить')).click()")
     await until(()=>js("document.querySelector('#decisionTitle')?.textContent==='Удалить чат?'"),'exact delete confirmation')
     result.contextDeleteText=await js("document.querySelector('#decisionBody')?.textContent||''")
     check(result.contextDeleteText.includes('Fixture renamed target'),'delete confirmation exact chat name')
     await click('#decisionCancel');check((await state()).chats.some(c=>c.id===chat.id),'cancel deletion retains target')
     return finish(0)
    }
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

    if(process.env.ND_LIVE_WORK==='1'){
     await until(async()=>{const c=(await state()).chats.find(c=>c.id===chat.id);return c?.liveWork?.some(r=>r.event.type==='command'&&r.event.phase==='completed')},'persisted terminal live-work',8000)
     const c=(await state()).chats.find(c=>c.id===chat.id),ledger=c.liveWork,encoded=JSON.stringify(ledger),events=ledger.map(r=>r.event)
     const command=events.filter(e=>e.type==='command'),mcp=events.find(e=>e.type==='mcp')
     check(command.length===1&&command[0].phase==='completed'&&command[0].exitCode===0&&command[0].outputBytes===128&&command[0].durationMs===520,'one persisted command summary merges updates and terminal dedup')
     check(mcp?.phase==='failed'&&events.some(e=>e.type==='file'&&e.fileCount===1)&&events.some(e=>e.type==='plan'&&e.completedCount===1&&e.totalCount===2),'actual failed MCP, file and plan structured metadata')
     check(events.some(e=>e.type==='context'&&e.action==='compaction')&&events.some(e=>e.type==='model'&&e.modelFrom==='gpt-5.3'&&e.modelTo==='gpt-5.4')&&events.some(e=>e.type==='warning'&&e.warningCode==='context')&&events.some(e=>e.type==='hook'&&e.hookKind==='pre-tool'),'actual context model warning hook allowed metadata')
     check(events.some(e=>e.type==='web')&&events.some(e=>e.type==='agent'&&e.subagentCount===2),'actual web/agent event categories')
     check(ledger.every(r=>r.chatId===chat.id&&r.root===before.root&&r.turnId===ledger[0].turnId&&/^[a-f0-9]{32}$/.test(r.event.itemId))&&!encoded.includes('raw-command-id')&&!encoded.includes('PRIVATE_FIXTURE_STDOUT_MUST_NOT_LEAK'),'scoped hashed IDs and no raw private output persisted')
     const images=events.filter(e=>e.type==='image-view'),validImage=images.find(e=>e.preview),outside=images.find(e=>!e.preview)
     result.liveImageDiagnostic=images.map(e=>({status:e.status,preview:!!e.preview,width:e.preview?.width,height:e.preview?.height}));
     check(images.length===2&&!!validImage&&outside?.status==='unavailable'&&!encoded.includes('outside-fixture.png')&&!encoded.includes('fixture-scene.png'),'only exact scoped image gets token; outside denied and foreign turn omitted')
     const request={token:validImage.preview.token,chatId:chat.id,turnId:ledger[0].turnId}
     const image=await js("window.nest.call('live-work:preview',"+JSON.stringify(request)+")")
     check(/^data:image\/(png|jpeg|webp);base64,/.test(image?.dataUrl||'')&&image.width===validImage.preview.width&&image.height===validImage.preview.height,'real safe raster preview through scoped IPC')
     check(await js("window.nest.call('live-work:preview',"+JSON.stringify({...request,chatId:'other-chat'})+").then(()=>false,()=>true)"),'cross-chat thumbnail denied')
     check(await js("!!document.querySelector('#messages > article.assistant > .runTrail + #liveWorkHost')"),'live work follows activity trail')
     await js("document.querySelector('.lw-panel').open=true")
     await until(()=>js("!!document.querySelector('.lw-card[data-type=command][data-phase=completed]')"),'terminal live-work actual renderer')
     check(await js("document.querySelector('.lw-card[data-type=command]').textContent.includes('Код завершения: 0')&&!document.querySelector('.lw-panel').textContent.includes('PRIVATE_FIXTURE_STDOUT_MUST_NOT_LEAK')"),'renderer shows safe completion counts, no raw output')
     if(process.env.ND_LIVE_WORK){await wait(250);fs.writeFileSync(path.join(root,'qa',packed?'live-packed.png':'live-source.png'),(await win.webContents.capturePage()).toPNG())}
     check(await js("document.querySelector('.lw-panel').dataset.active==='false'"),'actual finished turn not falsely shown active')
    }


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
    check(await js("document.querySelector('#workProfilesOption').hidden&&!document.querySelector('#ndWorkMode option[value=neurooffice]')"),'Pro-only controls hidden in Light')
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
setTimeout(()=>finish(2,Error('Integrated fixture timeout')),240000).unref()
require(path.join(base,'main.js'))





