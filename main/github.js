'use strict'
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {spawn}=require('node:child_process')
const {StringDecoder}=require('node:string_decoder')
const office='oooreshnik/NeuroOffice'
function repo(input){
 const id=typeof input==='string'&&input.trim().replace(/^https:\/\/github\.com\//i,'').replace(/\/$/,'').replace(/\.git$/i,'')
 if(!id||id.toLowerCase().endsWith('.git')||!/^([a-z0-9][a-z0-9-]{0,38})\/([a-z0-9_.-]{1,100})$/i.test(id)||id.endsWith('.')||id.includes('..')||id.split('/').some(s=>/^(con|nul|prn|aux|com\d|lpt\d)(\.|$)/i.test(s)))throw Error('Нужна ссылка https://github.com/владелец/проект')
 return id
}
const source=id=>'https://github.com/'+repo(id)+'.git'
function clean(env){
 const out={}
 for(const [k,v] of Object.entries(env))if(/^(path|systemroot|windir|comspec|localappdata|appdata|programfiles|programfiles\(x86\)|temp|tmp|userprofile|homedrive|homepath|PATHEXT|username)$/i.test(k))out[k]=v
 // Canonical route only; do not inherit lowercase no_proxy (libcurl may
 // prefer it to uppercase), alternative proxies or a direct fallback.
 const assigned=env.HTTPS_PROXY
 if(typeof assigned==='string'&&/^https?:\/\//.test(assigned))Object.assign(out,{HTTP_PROXY:assigned,HTTPS_PROXY:assigned,ALL_PROXY:assigned,NO_PROXY:'localhost,127.0.0.1,::1'})
 return {...out,...(env.CHATIK_PROFILE_ISOLATED==='1'?{CHATIK_PROFILE_ISOLATED:'1'}:{}),GIT_TERMINAL_PROMPT:'0',GCM_INTERACTIVE:'never',GIT_LFS_SKIP_SMUDGE:'1',GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:process.platform==='win32'?'NUL':'/dev/null'}
}
const gitBin=process.platform==='win32'?path.join(process.env.ProgramFiles,'Git','cmd','git.exe'):'git'
const CONNECT_MS=25000,CLONE_MS=180000,LOCAL_MS=12000
// A child may exit (or be killed by execFile's timeout) while a credential helper
// still owns the output pipes. Bound the promise independently of the close event.
// Abort only the child tree we launched, not arbitrary Git processes.
function boundedExec(bin,args,{cwd,env,signal,timeout,maxBuffer=1024*1024,onStderr=()=>{}}){
 return new Promise((ok,no)=>{
  let child,timer,pipeTimer,done=false,exited=false,stdout=[],stderr=[],outBytes=0,errBytes=0
  const settle=(error,value)=>{
   if(done)return;done=true;clearTimeout(timer);clearTimeout(pipeTimer);signal?.removeEventListener('abort',abort)
   if(error)no(error);else ok(value)
  }
  const fail=(code,uncertain=false)=>Object.assign(Error(code),{code,uncertain})
  const stop=code=>{
   if(done)return
   // The promise settles even when a helper retained its pipe. Leave interrupted
   // clone staging untouched (see checkout); never race a possibly live writer.
   if(child&&Number.isInteger(child.pid)&&child.pid>0){
    if(process.platform==='win32'){
     // Once the leader exited, its PID may be reused; do not taskkill it.
     // Completion remains uncertain even if the earlier tree kill succeeded.
     if(!exited){try{const killer=spawn(path.join(process.env.SystemRoot||'C:\\Windows','System32','taskkill.exe'),['/PID',String(child.pid),'/T','/F'],{windowsHide:true,stdio:'ignore',env:{SystemRoot:process.env.SystemRoot||'C:\\Windows'}})
      const fallback=()=>{try{if(!exited)child.kill()}catch{}};killer.on('error',fallback);killer.on('exit',code=>{if(code!==0)fallback()});killer.unref()
     }catch{try{child.kill()}catch{}}}
    }else{try{process.kill(-child.pid,'SIGKILL')}catch{if(!exited)try{child.kill('SIGKILL')}catch{}}}
   }
   child?.stdout?.destroy();child?.stderr?.destroy();child?.unref()
   settle(fail(code,true))
  }
  const abort=()=>stop('ABORT_ERR')
  if(signal?.aborted)return settle(fail('ABORT_ERR'))
  try{child=spawn(bin,args,{cwd,env,windowsHide:true,shell:false,detached:process.platform!=='win32',stdio:['ignore','pipe','pipe']})}
  catch(e){settle(e);return}
  child.once('error',e=>settle(e));child.once('exit',()=>{exited=true;if(!done)pipeTimer=setTimeout(()=>stop('ETIMEDOUT'),1000)})
  const decoder=new StringDecoder('utf8')
  child.stdout.on('data',chunk=>{if(done)return;outBytes+=chunk.length;if(outBytes>maxBuffer)return stop('MAX_BUFFER');stdout.push(chunk)})
  child.stderr.on('data',chunk=>{if(done)return;errBytes+=chunk.length;if(errBytes>maxBuffer)return stop('MAX_BUFFER');stderr.push(chunk);try{onStderr(decoder.write(chunk))}catch{}})
  child.once('close',(code,sign)=>{
   if(done)return
   const out=Buffer.concat(stdout).toString('utf8'),err=Buffer.concat(stderr).toString('utf8')
   if(code!==0||sign)return settle(Object.assign(Error('Child failed'),{code,stderr:err}))
   settle(null,{stdout:out})
  })
  timer=setTimeout(()=>stop('ETIMEDOUT'),timeout)
  signal?.addEventListener('abort',abort,{once:true})
  if(signal?.aborted)abort()
 })
}
function gitFailure(err,env,signal,operation){
 let message
 const raw=String(err.stderr||'')
 if(signal?.aborted||err.code==='ABORT_ERR')message='Подключение остановлено.'
 else if(err.code==='ENOENT')message='Git не найден. Установите Git for Windows с Git Credential Manager.'
 else if(err.code==='ETIMEDOUT'||/operation (?:too slow|timed out)|connection timed out|failed to connect.*timed out/i.test(raw))message='GitHub не ответил вовремя. Проверьте доступность GitHub через назначенный прокси и повторите. Прямое подключение не используется.'
 else if(err.code==='MAX_BUFFER')message='Ответ Git слишком большой. Попробуйте открыть рабочую копию вручную.'
 else if(/proxy authentication|proxy.*407|CONNECT tunnel failed.*407/i.test(raw))message='Прокси отклонил авторизацию (407). Проверьте назначенный маршрут профиля.'
 else if(/SSL certificate problem|certificate verify|SSL connection|schannel|TLS|SEC_E_/i.test(raw))message='GitHub: не удалось проверить TLS. Проверьте сертификаты и назначенный прокси; проверка TLS не отключается.'
 else if(/resolve (?:host|proxy)|failed to connect|couldn't connect|connection reset|network is unreachable|CONNECT tunnel failed|proxy CONNECT/i.test(raw))message='GitHub недоступен через назначенный прокси. Проверьте соединение и повторите.'
 else if(/authentication|credential|repository not found|could not read username|terminal prompts disabled|403|401/i.test(raw))message=env.CHATIK_PROFILE_ISOLATED==='1'?'Нет доступа к репозиторию. В дополнительном профиле закрытый GitHub требует собственной авторизации, которая пока недоступна; системные учётные данные не используются. Проверьте адрес и публичность репозитория.':'Нет доступа к репозиторию. Проверьте адрес и права в GitHub; для закрытого репозитория заранее войдите через Git Credential Manager в основном профиле.'
 else message='Git не завершил операцию. Проверьте прокси, права и состояние рабочей копии.'
 if(operation==='push'&&(err.uncertain||signal?.aborted))message='Результат отправки не подтверждён. Сначала проверьте ветку на GitHub; не повторяйте отправку автоматически.'
 return Object.assign(Error(message),{uncertain:err.uncertain===true,kind:err.code==='ETIMEDOUT'?'timeout':signal?.aborted?'cancelled':'failed'})
}
async function git(root,args,env,signal,{timeout=300000,progress=()=>{},runner=boundedExec}={}){
 const e=clean(env)
 if(!/^https?:\/\//.test(e.HTTPS_PROXY||''))throw Error('Для GitHub нужен прокси подписки')
 // Enforce the assigned route on explicit HTTPS GitHub requests. Repository
 // verification still rejects URL rewrites/includes/settings; this does not
 // replace filesystem/account isolation against concurrent local config edits.
 Object.assign(e,{NO_PROXY:'localhost,127.0.0.1,::1',GIT_CEILING_DIRECTORIES:path.dirname(path.resolve(root)),GIT_CONFIG_COUNT:'2',GIT_CONFIG_KEY_0:'http.proxy',GIT_CONFIG_VALUE_0:e.HTTPS_PROXY,GIT_CONFIG_KEY_1:'http.sslVerify',GIT_CONFIG_VALUE_1:'true'})
 const explicit=args.find(v=>typeof v==='string'&&/^https:\/\/github\.com\//i.test(v)&&(()=>{try{return source(v).toLowerCase()===v.toLowerCase()}catch{return false}})())
 if(explicit){
  // URL-specific settings can outrank a generic http.proxy. Keep exact
  // override values in environment (never place proxy secrets on argv).
  Object.assign(e,{GIT_CONFIG_COUNT:'5',GIT_CONFIG_KEY_2:'http.'+explicit+'.proxy',GIT_CONFIG_VALUE_2:e.HTTPS_PROXY,GIT_CONFIG_KEY_3:'http.'+explicit+'.sslVerify',GIT_CONFIG_VALUE_3:'true',GIT_CONFIG_KEY_4:'http.'+explicit+'.followRedirects',GIT_CONFIG_VALUE_4:'false'})
 }
 let last=-1,tail=''
 const onStderr=value=>{
  if(args[0]!=='clone')return
  // Only render parsed numeric progress; raw git/helper output may contain secrets.
  tail=(tail+value).slice(-2000)
  for(const match of tail.matchAll(/(?:Receiving objects|Resolving deltas|Updating files):\s*(\d{1,3})%/g)){
   const n=Number(match[1]);if(n>=0&&n<=100&&n>last){last=n;progress('Скачиваю репозиторий · '+n+'% (макс. 3 мин)')}
  }
 }
 try{
  return (await runner(gitBin,['-c','credential.helper=',...(e.CHATIK_PROFILE_ISOLATED==='1'?[]:['-c','credential.helper=manager']),'-c','core.hooksPath=NUL','-c','core.fsmonitor=false','-c','http.version=HTTP/1.1','-c','http.followRedirects=false','-c','http.lowSpeedLimit=1','-c','http.lowSpeedTime=20','-c','protocol.allow=never','-c','protocol.https.allow=always','-c','core.quotePath=false',...args],{cwd:root,env:e,timeout,maxBuffer:1024*1024,signal,onStderr})).stdout.trimEnd()
 }catch(err){throw gitFailure(err,e,signal,args[0])}
}
function dir(p){
 if(!fs.existsSync(p))fs.mkdirSync(p)
 const s=fs.lstatSync(p)
 if(!s.isDirectory()||s.isSymbolicLink())throw Error('Путь проекта занят или содержит ссылку')
 return p
}
// Inspect the exact main checkout configuration before querying Git. A linked
// worktree's .git pointer or a commondir changes the effective config and is
// not an authorized main checkout. Merely having linked worktrees is fine.
function verifiedConfig(root){
 const dot=path.join(root,'.git'),file=path.join(dot,'config')
 const same=p=>{const a=path.resolve(p),b=fs.realpathSync.native(p);return process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b}
 let raw
 try{
  const r=fs.lstatSync(root),d=fs.lstatSync(dot),c=fs.lstatSync(file)
  if(!r.isDirectory()||r.isSymbolicLink()||!d.isDirectory()||d.isSymbolicLink()||!c.isFile()||c.isSymbolicLink()||c.nlink!==1||c.size>65536||!same(root)||!same(dot)||!same(file))throw Error()
  raw=fs.readFileSync(file)
  if(raw.length>65536)throw Error()
 }catch{throw Error('Проверь каталог .git')}
 // The worktreeConfig extension makes this file effective in our main root.
 // Other worktrees' config files are intentionally not read or modified.
 if(['config.worktree','commondir','gitdir'].some(name=>fs.lstatSync(path.join(dot,name),{throwIfNoEntry:false})))throw Error('Дополнительная локальная конфигурация Git не проверена. Проверь .git/config.worktree.')
 return {file,raw}
}
async function verify(root,id,env,signal){
 const {file,raw}=verifiedConfig(root)
 if(/^\s*\[\s*(include|url\s|http|credential|filter)|^\s*(proxy|pushurl|sshcommand|uploadpack|receivepack)\s*=/im.test(raw.toString('utf8')))throw Error('Проверь локальную конфигурацию Git')
 const keys=(await git(root,['config','--file',file,'--no-includes','--name-only','--list'],env,signal,{timeout:LOCAL_MS})).split(/\r?\n/)
 if(keys.some(k=>! /^(core\.(repositoryformatversion|filemode|bare|logallrefupdates|symlinks|ignorecase|autocrlf|eol|longpaths)|remote\.origin\.(url|tagopt|fetch)|branch\.[a-z0-9._/-]+\.(remote|merge|rebase)|user\.(name|email)|extensions\.worktreeconfig)$/i.test(k)))throw Error('Нестандартные настройки рабочей копии. Проверь .git/config')
 const extension=keys.filter(k=>k.toLowerCase()==='extensions.worktreeconfig')
 if(extension.length>1)throw Error('Повторяющаяся настройка Git worktreeConfig.')
 if(extension.length===1){
  const value=await git(root,['config','--file',file,'--no-includes','--get-all','extensions.worktreeConfig'],env,signal,{timeout:LOCAL_MS})
  if(!/^(true|false)$/i.test(value))throw Error('Некорректная настройка Git worktreeConfig.')
 }
 // Recheck the audited exact local config before and after the effective
 // remote lookup; any additional current-worktree config fails closed.
 if(!verifiedConfig(root).raw.equals(raw))throw Error('Локальная конфигурация Git изменилась.')
 const remote=await git(root,['remote','get-url','origin'],env,signal,{timeout:LOCAL_MS})
 if(!verifiedConfig(root).raw.equals(raw))throw Error('Локальная конфигурация Git изменилась.')
 if(remote.toLowerCase()!==source(id).toLowerCase())throw Error('В этой папке другой origin. Файлы сохранены.')
}
async function checkout(documents,input,env,signal,progress=()=>{},runGit=git){
 const id=repo(input),[owner,name]=id.split('/')
 const base=dir(path.join(dir(path.join(documents,'Chatik GitHub')),owner)),root=path.join(base,name)
 const ensure=()=>{if(signal?.aborted)throw Error('Подключение остановлено.')}
 ensure()
 if(!fs.existsSync(root)){
  if(fs.lstatSync(path.join(base,'.git'),{throwIfNoEntry:false}))throw Error('Папка импорта не должна быть другой рабочей копией Git.')
  // Resolve route, HTTPS and repository access separately before allocating or cloning.
  progress('Проверяю GitHub и права через прокси (до 25 с)…')
  await runGit(base,['ls-remote','--symref',source(id),'HEAD'],env,signal,{timeout:CONNECT_MS})
  ensure();progress('Скачиваю репозиторий (макс. 3 мин)…');ensure()
  const stage=fs.mkdtempSync(path.join(base,'.clone-'))
  try{
   await runGit(base,['clone','--progress','--depth=1','--no-tags','--',source(id),stage],env,signal,{timeout:CLONE_MS,progress})
   ensure();progress('Проверяю рабочую копию…');ensure()
   await verify(stage,id,env,signal);ensure()
   fs.renameSync(stage,root)
  }catch(e){
   // A timed-out process tree may still be shutting down. Never remove a stage
   // it may be writing to; it is unregistered and won't be reused or mistaken for a repo.
   if(!e.uncertain&&!signal?.aborted&&path.dirname(stage)===base&&path.basename(stage).startsWith('.clone-'))fs.rmSync(stage,{recursive:true,force:true})
   if(e.uncertain||signal?.aborted)throw Object.assign(Error(e.message+' Незавершённая временная копия оставлена без регистрации.'),{uncertain:true})
   throw e
  }
 }else progress('Проверяю существующую рабочую копию (без скачивания)…')
 ensure();dir(root)
 await verify(root,id,env,signal);ensure()
 return {root:fs.realpathSync.native(root),id}
}
const runtime=path.join(os.homedir(),'.cache','codex-runtimes','codex-primary-runtime','dependencies')
function bins(){
 const find=(name,dirs)=>[...dirs,...(process.env.PATH||'').split(path.delimiter)].filter(d=>path.isAbsolute(d)).map(d=>path.join(d,name+'.exe')).find(f=>fs.existsSync(f))
 return {node:find('node',[path.join(runtime,'node','bin')]),python:find('python',[path.join(runtime,'python')]),ffmpeg:find('ffmpeg',['SF','ShortsFactory'].map(s=>path.join(os.homedir(),'Desktop',s,'tools','ffmpeg','ffmpeg-9.0.2-essentials_build','bin'))),npm:path.join(process.env.ProgramFiles||'','nodejs','node_modules','npm','bin','npm-cli.js')}
}
function studioEnv(root,env){
 const {node,ffmpeg}=bins(),key=Object.keys(env).find(k=>k.toLowerCase()==='path')||'PATH'
 const venv=path.join(root,'studio','.venv')
 return {...env,[key]:[node&&path.dirname(node),ffmpeg&&path.dirname(ffmpeg),env[key]].filter(Boolean).join(path.delimiter),PYTHONUTF8:'1',CHATIK_STUDIO_PYTHON:path.join(venv,'Scripts','python.exe')}
}
const studioPending='chatik-studio-preparation-pending'
const studioPendingMessage='Завершение прежней подготовки Motion Studio не подтверждено. Проверьте фоновые процессы и окружение Python; повторная подготовка заблокирована. Обычный чат и подключение без подготовки доступны.'
function studioMarker(root){return path.join(path.dirname(verifiedConfig(root).file),studioPending)}
function requireStudioIdle(root){const marker=studioMarker(root);if(fs.lstatSync(marker,{throwIfNoEntry:false}))throw Object.assign(Error(studioPendingMessage),{uncertain:true});return marker}
// In-place Python operations differ from unique clone/module staging: if their
// child tree may still be alive, never retry against the same .venv. Persist a
// small no-secret marker before starting; only a known finished operation
// removes its own exact regular marker. Crash/cancel leaves manual review.
async function studioMutation(root,operation,signal){
 if(signal?.aborted)throw Error('Остановлено')
 const marker=requireStudioIdle(root)
 let fd,stamp
 try{fd=fs.openSync(marker,'wx',0o600);fs.writeFileSync(fd,'Chatik Motion Studio: in-place Python preparation not yet confirmed.\n');stamp=fs.fstatSync(fd,{bigint:true})}
 catch{throw Object.assign(Error(studioPendingMessage),{uncertain:true})}
 finally{if(fd!==undefined)fs.closeSync(fd)}
 function release(){
  const current=fs.lstatSync(marker,{bigint:true,throwIfNoEntry:false})
  if(studioMarker(root)!==marker||!current?.isFile()||current.nlink!==1n||current.dev!==stamp.dev||current.ino!==stamp.ino||current.mtimeNs!==stamp.mtimeNs||current.size!==stamp.size)throw Object.assign(Error(studioPendingMessage),{uncertain:true})
  fs.unlinkSync(marker)
 }
 let value
 try{value=await operation()}
 catch(e){if(e.uncertain||signal?.aborted)throw Object.assign(Error(studioPendingMessage),{uncertain:true});release();throw e}
 if(signal?.aborted)throw Object.assign(Error(studioPendingMessage),{uncertain:true})
 release();return value
}
async function prepare(root,id,env,signal,progress=()=>{}){
 if(id.toLowerCase()!==office.toLowerCase())throw Error('Автонастройка доступна для Нейроофиса')
 await verify(root,id,env,signal)
 requireStudioIdle(root)
 const folder=path.join(root,'studio')
 if(!fs.existsSync(folder)||fs.lstatSync(folder).isSymbolicLink())throw Error('Не найдена папка студии')
 const {python,node,ffmpeg,npm}=bins()
 if(!node||!python||!ffmpeg||!fs.existsSync(path.join(path.dirname(ffmpeg),'ffprobe.exe'))||!fs.existsSync(npm))throw Error('Нужны Node 24+, npm, Python 3.12, FFmpeg и ffprobe')
 const child=studioEnv(root,clean(env))
 const run=async(bin,args,step,cwd=os.tmpdir())=>{
  progress(step+' (до 2 мин)…')
  try{return (await boundedExec(bin,args,{cwd,env:child,signal,timeout:120000,maxBuffer:2e6})).stdout}
  catch(e){throw Object.assign(Error(signal?.aborted?'Остановлено':step+(e.code==='ETIMEDOUT'?' — нет ответа за 2 мин.':' — ошибка.')+' Проверь версии, доступ через прокси и свободное место.'),{uncertain:e.uncertain===true})}
 }
 if(Number((await run(node,['-p','process.versions.node.split(".")[0]'],'Проверяю Node.js')).trim())<24)throw Error('Для студии нужен Node.js 24+')
 if(await git(root,['ls-files','--','studio/.venv','studio/node_modules'],env,signal))throw Error('В репозитории обнаружены вложенные окружения')
 for(const file of ['package.json','requirements.txt']){
  const entry=fs.lstatSync(path.join(folder,file))
  if(!entry.isFile()||entry.size>65536)throw Error('Проверь манифесты студии')
 }
 const pkg=JSON.parse(fs.readFileSync(path.join(folder,'package.json'),'utf8'))
 const req=fs.readFileSync(path.join(folder,'requirements.txt'),'utf8').trim().split(/\r?\n/).map(x=>x.trim())
 if(Object.keys(pkg.dependencies||{}).length!==2||pkg.dependencies.three!=='0.180.0'||pkg.dependencies['@napi-rs/canvas']!=='0.1.100'||req.join(',')!=='numpy==2.3.5,Pillow==13.0.0')throw Error('Зависимости студии изменились. Сначала проверь манифесты.')
 const venv=path.join(folder,'.venv'),modules=path.join(folder,'node_modules')
 if(!fs.existsSync(venv)){
  try{await studioMutation(root,()=>run(python,['-I','-m','venv',venv],'Создаю окружение Python'),signal)}
  catch(e){
   if(!e.uncertain&&!signal?.aborted&&fs.existsSync(venv)&&!fs.lstatSync(venv).isSymbolicLink())fs.renameSync(venv,path.join(folder,'.venv-incomplete-'+Date.now()))
   throw e
  }
 }
 dir(venv)
 const py=child.CHATIK_STUDIO_PYTHON
 if(!fs.existsSync(py)||path.relative(venv,fs.realpathSync.native(py)).startsWith('..'))throw Error('Проверь studio/.venv')
 const deps=await run(py,['-I','-c','import importlib.metadata as m;print({d.metadata["Name"].lower():d.version for d in m.distributions()}.get("numpy"));print({d.metadata["Name"].lower():d.version for d in m.distributions()}.get("pillow"))'],'Проверяю установленные пакеты')
 if(deps.trim().split(/\s+/).join(',')!=='2.3.5,13.0.0')await studioMutation(root,()=>run(py,['-I','-m','pip','--isolated','install','--only-binary=:all:','--disable-pip-version-check','--no-input',...req],'Проверяю NumPy и Pillow'),signal)
 if(!fs.existsSync(modules)){
  const stage=fs.mkdtempSync(path.join(folder,'.modules-'))
  let uncertain=false
  try{
   fs.writeFileSync(path.join(stage,'package.json'),JSON.stringify({private:true,dependencies:pkg.dependencies}))
   await run(node,[npm,'install','--no-audit','--ignore-scripts','--no-fund','--fetch-retries=1','--registry=https://registry.npmjs.org/'],'Устанавливаю Canvas и Three.js',stage)
   if(signal?.aborted)throw Error('Остановлено')
   fs.renameSync(path.join(stage,'node_modules'),modules)
  }catch(e){uncertain=e.uncertain===true;throw e}
  finally{if(!uncertain&&!signal?.aborted&&path.dirname(stage)===folder&&path.basename(stage).startsWith('.modules-'))fs.rmSync(stage,{recursive:true,force:true})}
 }
 dir(modules)
 await run(node,['-e','require("@napi-rs/canvas");require("three");for(const [n,v] of Object.entries({three:"0.180.0","@napi-rs/canvas":"0.1.100"}))if(require("./node_modules/"+n+"/package.json").version!==v)process.exit(1)'],'Проверяю модули студии',folder)
 await run(py,['-I','-c','import numpy,PIL'],'Проверяю Python')
 return 'Motion Studio готова'
}
module.exports={repo,source,git,verify,checkout,prepare,studioEnv,office,bins,boundedExec,studioMutation}
