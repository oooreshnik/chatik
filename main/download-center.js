'use strict'
// Explicit software catalog. No execution of discovered binaries, arbitrary commands/URLs,
// automatic installations, elevation, agreement acceptance or provider route changes.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto')
const {execFile}=require('node:child_process'),run=require('node:util').promisify(execFile)
const cliRuntime=require('./codex-runtime')
const GIB=1024**3, GODOT_SHA='DEFCCC78669E644861B4247626B01AE362CD9F23975EDF19C8BFD2EB1F6A1783'
const GODOT_URL='https://github.com/godotengine/godot/releases/download/4.5.1-stable/Godot_v4.5.1-stable_win64.exe.zip'
const CATALOG=Object.freeze([
 {id:'codex',name:'Codex CLI',category:'agents',description:'Рабочий агент OpenAI',version:cliRuntime.version,source:'OpenAI npm registry · SHA-512',url:'https://github.com/openai/codex',kind:'managed',reserve:2*GIB},
 {id:'ego',name:'Ego Browser',category:'agents',description:'Браузер и MCP; настройте вручную, не импортируя чужие профили',url:'https://lite.ego.app/download',kind:'manual',note:'Windows beta; отдельная установка и настройка MCP'},
 {id:'godot',name:'Godot Engine',category:'game',description:'Лёгкий 2D/3D движок',version:'4.5.1',source:'Microsoft WinGet · GodotEngine.GodotEngine · SHA-256',url:'https://godotengine.org/download/windows/',kind:'winget',reserve:1*GIB},
 {id:'blender',name:'Blender',category:'game',description:'3D, моделирование и анимация',url:'https://www.blender.org/download/',kind:'manual',note:'MSI может заменить старую версию и потребовать права'},
 {id:'unity',name:'Unity',category:'game',description:'Unity Hub и редактор',url:'https://unity.com/download',kind:'manual',note:'Выберите Editor, модули и условия лицензии в Unity Hub'},
 {id:'unreal',name:'Unreal Engine',category:'game',description:'3D движок и Epic Games Launcher',url:'https://www.unrealengine.com/download',kind:'manual',note:'Лицензия, аккаунт, большой объём; Launcher не равен установленному Editor'},
 {id:'git',name:'Git',category:'tools',description:'Контроль версий',url:'https://git-scm.com/download/win',kind:'manual'},
 {id:'node',name:'Node.js',category:'tools',description:'JavaScript runtime и npm',url:'https://nodejs.org/en/download',kind:'manual'},
 {id:'python',name:'Python',category:'tools',description:'Скрипты и инструменты',url:'https://www.python.org/downloads/windows/',kind:'manual'},
 {id:'ffmpeg',name:'FFmpeg',category:'tools',description:'Обработка медиа',url:'https://ffmpeg.org/download.html',kind:'manual'}
].map(x=>Object.freeze(x)))
const get=id=>CATALOG.find(x=>x.id===id)
const file=f=>{try{return fs.statSync(f).isFile()}catch{return false}}
const kids=d=>{try{return fs.readdirSync(d,{withFileTypes:true}).filter(x=>x.isDirectory()&&!x.isSymbolicLink()).slice(0,200).map(x=>path.join(d,x.name))}catch{return []}}
function inventory({base,root=base,env=process.env,home=os.homedir(),platform=process.platform,arch=process.arch,exists=file,dirs=kids}={}){
 const pf=[env.ProgramFiles,env['ProgramFiles(x86)'],env.ProgramW6432].filter(x=>typeof x==='string'&&path.isAbsolute(x)),local=env.LOCALAPPDATA||path.join(home,'AppData','Local')
 const absolute=(env.PATH||env.Path||'').split(path.delimiter).filter(d=>path.isAbsolute(d)&&!d.startsWith('\\\\')).slice(0,200)
 const fromPath=name=>absolute.map(d=>path.join(d,name)),under=(suffix)=>pf.map(p=>path.join(p,suffix))
 const bins=cliRuntime.candidates({base,root,env,platform,arch,exists})
 const observed=cliRuntime.observed(base,bins)
 const extensions={codex:bins.map(r=>r.bin),ego:[path.join(home,'.local','share','ego','active_version_dir','ego-browser-mcp.exe')],
 godot:[...fromPath('godot.exe'),path.join(local,'Microsoft','WinGet','Links','godot.exe'),...dirs(path.join(local,'Microsoft','WinGet','Packages')).filter(x=>path.basename(x).startsWith('GodotEngine.GodotEngine_')).flatMap(x=>[path.join(x,'Godot_v4.5.1-stable_win64.exe'),path.join(x,'godot.exe')])],
 blender:[...fromPath('blender.exe'),...under('Blender Foundation').flatMap(d=>dirs(d).map(x=>path.join(x,'blender.exe')))],
 unity:under(path.join('Unity','Hub','Editor')).flatMap(d=>dirs(d).map(x=>path.join(x,'Editor','Unity.exe'))),
 unreal:under('Epic Games').flatMap(d=>dirs(d).filter(x=>path.basename(x).startsWith('UE_')).map(x=>path.join(x,'Engine','Binaries','Win64','UnrealEditor.exe'))),
 git:[...fromPath('git.exe'),...under(path.join('Git','cmd','git.exe'))],node:[...fromPath('node.exe'),...under(path.join('nodejs','node.exe'))],
 python:[...fromPath('python.exe').filter(f=>!f.toLowerCase().includes('windowsapps')),...dirs(path.join(local,'Programs','Python')).map(x=>path.join(x,'python.exe'))],ffmpeg:fromPath('ffmpeg.exe')}
 return CATALOG.map(c=>{const detected=platform==='win32'&&extensions[c.id].some(exists);const note=c.id==='unity'&&under(path.join('Unity Hub','Unity Hub.exe')).some(exists)&&!detected?'Unity Hub найден; редактор не обнаружен':c.id==='unreal'&&under(path.join('Epic Games','Launcher','Portal','Binaries','Win64','EpicGamesLauncher.exe')).some(exists)&&!detected?'Epic Launcher найден; редактор не обнаружен':null
 const autoSupported=platform==='win32'&&arch==='x64'&&c.kind!=='manual'
 if(c.id==='codex'&&detected){
  if(observed?.error)return {...c,status:'unusable',note:new cliRuntime.CliError(observed.error).message,autoSupported:autoSupported&&observed.error!=='timeout'}
  return {...c,status:'detected',note:observed?.version?'Проверен запуск CLI '+observed.version+'. Каждый профиль входит отдельно.':'Файл найден. Происхождение, запуск и вход ещё не подтверждены; проверка в настройках Codex.',autoSupported}
 }
 return {...c,status:detected?'detected':platform==='win32'?'not-detected':'unknown',note:note||c.note||null,autoSupported}})
}
function availableBytes(base){
 try{const a=fs.statfsSync(base),b=fs.statfsSync(os.tmpdir());return Math.floor(Math.min(a.bavail*a.bsize,b.bavail*b.bsize))}catch{return null}
}
// Package-manager and registration probe need Windows paths, not provider/session
// tokens, proxy credentials, custom PATH, NODE_OPTIONS or PowerShell module overrides.
function wingetEnvironment(env=process.env){
 const out={},keys=['SystemRoot','windir','SystemDrive','ProgramFiles','ProgramFiles(x86)','ProgramW6432','ProgramData','LOCALAPPDATA','APPDATA','USERPROFILE','HOMEDRIVE','HOMEPATH','TEMP','TMP','PROCESSOR_ARCHITECTURE','PROCESSOR_ARCHITEW6432','NUMBER_OF_PROCESSORS']
 const lookup=new Map(Object.entries(env).map(([k,v])=>[k.toLowerCase(),v]))
 for(const k of keys){const v=lookup.get(k.toLowerCase());if(typeof v==='string'&&v.length<=4096&&!/[\x00-\x1f]/.test(v))out[k]=v}
 const sys=out.SystemRoot
 if(sys&&path.isAbsolute(sys)){out.ComSpec=path.join(sys,'System32','cmd.exe');out.PATH=[path.join(sys,'System32'),sys,path.join(sys,'System32','Wbem'),path.join(sys,'System32','WindowsPowerShell','v1.0')].join(path.delimiter)}
 out.PATHEXT='.COM;.EXE;.BAT;.CMD'
 return out
}
function trustedWinget({env=process.env,execute=run,exists=file}={}){
 return async()=>{
  const sys=env.SystemRoot;if(typeof sys!=='string'||!path.isAbsolute(sys))throw Error('winget-unavailable')
  const ps=path.join(sys,'System32','WindowsPowerShell','v1.0','powershell.exe')
  const cmd="(Get-AppxPackage -Name Microsoft.DesktopAppInstaller -ErrorAction Stop | Where-Object PublisherId -eq '8wekyb3d8bbwe' | Select-Object -First 1 -ExpandProperty InstallLocation)"
  const {stdout}=await execute(ps,['-NoProfile','-NonInteractive','-Command',cmd],{windowsHide:true,shell:false,cwd:sys,env:wingetEnvironment(env),timeout:10000,maxBuffer:16384,encoding:'utf8'})
  const install=stdout.trim(),pf=env.ProgramW6432||env.ProgramFiles
  if(!pf||!path.isAbsolute(pf)||!path.isAbsolute(install)||path.dirname(install).toLowerCase()!==path.join(pf,'WindowsApps').toLowerCase()||!/^Microsoft\.DesktopAppInstaller_[0-9.]+_(x64|x86|arm64)__8wekyb3d8bbwe$/i.test(path.basename(install)))throw Error('winget-unavailable')
  const exe=path.join(install,'winget.exe');if(!exists(exe))throw Error('winget-unavailable');return exe
 }
}
const GODOT_ARGS=['--id','GodotEngine.GodotEngine','--exact','--version','4.5.1','--source','winget','--architecture','x64']
async function installGodot({signal,env=process.env,winget=trustedWinget({env}),execute=run,progress=()=>{}}){
 signal.throwIfAborted();const exe=await winget();signal.throwIfAborted()
 const cleanEnv=wingetEnvironment(env),opts={windowsHide:true,shell:false,cwd:cleanEnv.SystemRoot,env:cleanEnv,timeout:60000,maxBuffer:512*1024,signal,encoding:'utf8'}
 progress('checking-source',null)
 // Official Microsoft source, fixed edition, independently pinned installer URL and hash.
 const meta=await execute(exe,['show',...GODOT_ARGS,'--disable-interactivity'],opts)
 const shown=String(meta.stdout||'')
 if(!shown.includes(GODOT_URL)||!shown.toUpperCase().includes(GODOT_SHA))throw Error('source-verification-failed')
 signal.throwIfAborted();progress('installing',null)
 // No --accept-* , --force, --ignore-security-hash, custom manifest or elevation.
 // WinGet refuses interactive agreement when no console; use vendor manual path on failure.
 await execute(exe,['install',...GODOT_ARGS,'--scope','user','--disable-interactivity'],{...opts,timeout:600000})
}
function createDownloadCenter({inspect=inventory,disk=()=>null,eligible=()=>false,confirm=async()=>false,open=async()=>{},installCodex,installGodot:godot=installGodot,emit=()=>{},now=Date.now,uuid=crypto.randomUUID}={}){
 let plan=null,active=null,last=null,epoch=0
 const references=()=>require('./game-studio').state({}).catalog.map(x=>({id:'ref-'+x.id,name:x.title,description:x.note,url:x.url,kind:'reference'}))
 const view=()=>({catalog:inspect(),references:references(),freeBytes:disk(),eligible:eligible()===true,busy:!!active,queue:active?active.rows.map(x=>({...x})):last?.rows||[],queueState:active?'running':last?.state||'idle'})
 const publish=()=>{try{emit({kind:'download-center:change',downloadCenter:view()})}catch{}}
 const exact=(a,keys)=>{if(!a||typeof a!=='object'||Array.isArray(a)||Object.keys(a).length!==keys.length||keys.some(k=>!Object.hasOwn(a,k)))throw Error('Invalid download center request')}
 function prepare(ids){
  if(active||!eligible())throw Error('Download center unavailable')
  if(!Array.isArray(ids)||!ids.length||ids.length>CATALOG.length||new Set(ids).size!==ids.length||ids.some(x=>!get(x)))throw Error('Invalid selection')
  const catalog=inspect(),rows=ids.map(id=>catalog.find(c=>c.id===id)).filter(Boolean)
  const install=rows.filter(x=>x.status!=='detected'&&x.autoSupported&&((x.kind==='managed'&&typeof installCodex==='function')||x.kind==='winget'))
  const manual=rows.filter(x=>x.status!=='detected'&&!install.includes(x)),reserve=install.reduce((n,x)=>n+x.reserve,0),freeBytes=disk()
  if(install.length&&(!Number.isFinite(freeBytes)||freeBytes<reserve))throw Error('Not enough verified disk space')
  plan={id:uuid(),expiresAt:now()+120000,install,manual,reserve,freeBytes}
  return {planId:plan.id,expiresAt:plan.expiresAt,install:install.map(({id,name,version,source,reserve})=>({id,name,version,source,reserve})),manual:manual.map(({id,name,note})=>({id,name,note})),reserve,freeBytes}
 }
 function stop(){epoch++;plan=null;if(active){active.controller.abort();publish()}}
 async function runQueue(q){
  for(const row of q.rows){
   if(q.controller.signal.aborted||!eligible()){row.state='cancelled';publish();continue}
   if(inspect().find(x=>x.id===row.id)?.status==='detected'){row.state='already-detected';publish();continue}
   if(!Number.isFinite(disk())||disk()<row.reserve){row.state='storage-unavailable';publish();continue}
   const progress=(stage,percent)=>{if(q.controller.signal.aborted)return;row.state=stage;row.percent=Number.isFinite(percent)?Math.max(0,Math.min(100,Math.floor(percent))):null;publish()}
   try{
    if(row.id==='codex'){progress('installing',0);await installCodex(q.controller.signal,p=>progress('installing',p))}
    else if(row.id==='godot'){await godot({signal:q.controller.signal,progress})}
    else throw Error('unsupported')
    row.state=q.controller.signal.aborted?'cancel-requested':inspect().find(x=>x.id===row.id)?.status==='detected'?'detected-after-install':'installer-exited-unverified'
    row.percent=null
   }catch(e){row.state=q.controller.signal.aborted?'cancel-requested':'failed';row.reason=e?.message==='source-verification-failed'?'source-verification-failed':'manual-step-required';row.percent=null
    if(row.id==='codex'&&row.state==='failed'&&e instanceof cliRuntime.CliError)row.message=e.message
   }
   publish()
  }
  last={rows:q.rows,state:q.controller.signal.aborted?'cancelled-check-system':'finished'};active=null;publish()
 }
 async function handle(op,a={}){
  if(op==='download-center:state'){exact(a,[]);return view()}
  if(op==='download-center:prepare'){exact(a,['ids']);return prepare(a.ids)}
  if(op==='download-center:cancel'){exact(a,[]);stop();return view()}
  if(op==='download-center:open'){
   exact(a,['id']);const c=get(a.id)||references().find(x=>x.id===a.id);if(!c||!eligible())throw Error('Unavailable')
   const allowed=await confirm({kind:'open',tool:c.name,url:c.url})
   if(allowed===true&&eligible())await open(c.url)
   return {opened:allowed===true&&eligible()}
  }
  if(op==='download-center:start'){
   exact(a,['planId']);const p=plan
   if(!p||p.id!==a.planId||p.expiresAt<=now()||active||!eligible()||!p.install.length)throw Error('Plan unavailable')
   const generation=epoch;plan=null
   if(await confirm({kind:'install',install:p.install.map(x=>({name:x.name,id:x.id,version:x.version,source:x.source,reserve:x.reserve})),manual:p.manual.map(x=>x.name),reserve:p.reserve,freeBytes:p.freeBytes})!==true||generation!==epoch||active||!eligible()||p.expiresAt<=now())return view()
   if(!Number.isFinite(disk())||disk()<p.reserve)throw Error('Disk changed')
   const q={controller:new AbortController(),rows:p.install.map(x=>({id:x.id,name:x.name,version:x.version,reserve:x.reserve,state:'queued',percent:null}))};active=q;last=null;publish()
   runQueue(q).catch(()=>{last={rows:q.rows,state:'uncertain'};active=null;publish()})
   return view()
  }
  throw Error('Unknown download center operation')
 }
 return {handle,stop,busy:()=>!!active}
}
module.exports={CATALOG,inventory,availableBytes,createDownloadCenter,installGodot,trustedWinget,wingetEnvironment,GODOT_ARGS,GODOT_SHA,GODOT_URL}
