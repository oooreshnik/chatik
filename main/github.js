'use strict'
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const exec=require('node:util').promisify(require('node:child_process').execFile)
const office='oooreshnik/NeuroOffice'
function repo(input){
 const id=typeof input==='string'&&input.trim().replace(/^https:\/\/github\.com\//i,'').replace(/\/$/,'').replace(/\.git$/i,'')
 if(!id||id.toLowerCase().endsWith('.git')||!/^([a-z0-9][a-z0-9-]{0,38})\/([a-z0-9_.-]{1,100})$/i.test(id)||id.endsWith('.')||id.includes('..')||id.split('/').some(s=>/^(con|nul|prn|aux|com\d|lpt\d)(\.|$)/i.test(s)))throw Error('Нужна ссылка https://github.com/владелец/проект')
 return id
}
const source=id=>'https://github.com/'+repo(id)+'.git'
function clean(env){
 const out={}
 for(const [k,v] of Object.entries(env))if(/^(path|systemroot|windir|comspec|localappdata|appdata|programfiles|programfiles\(x86\)|temp|tmp|userprofile|homedrive|homepath|https?_proxy|all_proxy|no_proxy|PATHEXT|username)$/i.test(k))out[k]=v
 return {...out,...(env.CHATIK_PROFILE_ISOLATED==='1'?{CHATIK_PROFILE_ISOLATED:'1'}:{}),GIT_TERMINAL_PROMPT:'0',GCM_INTERACTIVE:'never',GIT_LFS_SKIP_SMUDGE:'1',GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:process.platform==='win32'?'NUL':'/dev/null'}
}
const gitBin=process.platform==='win32'?path.join(process.env.ProgramFiles,'Git','cmd','git.exe'):'git'
async function git(root,args,env,signal){
 const e=clean(env)
 if(!/^https?:\/\//.test(e.HTTPS_PROXY||''))throw Error('Для GitHub нужен прокси подписки')
 Object.assign(e,{GIT_CONFIG_COUNT:'1',GIT_CONFIG_KEY_0:'http.proxy',GIT_CONFIG_VALUE_0:e.HTTPS_PROXY})
 try{return (await exec(gitBin,['-c',e.CHATIK_PROFILE_ISOLATED==='1'?'credential.helper=':'credential.helper=manager','-c','core.hooksPath=NUL','-c','core.fsmonitor=false','-c','http.version=HTTP/1.1','-c','http.followRedirects=false','-c','protocol.allow=never','-c','protocol.https.allow=always','-c','core.quotePath=false',...args],{cwd:root,env:e,windowsHide:true,timeout:300000,maxBuffer:1024*1024,signal})).stdout.trimEnd()}
 catch(err){
  if(err.code==='ENOENT')throw Error('Установи Git for Windows с Git Credential Manager')
  if(signal?.aborted)throw Error('Остановлено')
  if(e.CHATIK_PROFILE_ISOLATED==='1'&&/authentication|credential|not found|username|403|401/i.test(err.stderr))throw Error('В дополнительном профиле приватный GitHub требует отдельно реализованной авторизации; системные учётные данные не используются.')
  if(/authentication|credential|not found|username|403|401/i.test(err.stderr))throw Error('Нет доступа. Проверь адрес и войди в GitHub через Git Credential Manager.')
  throw Error('Git не завершил операцию. Проверь прокси, права и состояние рабочей копии.')
 }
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
 const keys=(await git(root,['config','--file',file,'--no-includes','--name-only','--list'],env,signal)).split(/\r?\n/)
 if(keys.some(k=>! /^(core\.(repositoryformatversion|filemode|bare|logallrefupdates|symlinks|ignorecase|autocrlf|eol|longpaths)|remote\.origin\.(url|tagopt|fetch)|branch\.[a-z0-9._/-]+\.(remote|merge|rebase)|user\.(name|email)|extensions\.worktreeconfig)$/i.test(k)))throw Error('Нестандартные настройки рабочей копии. Проверь .git/config')
 const extension=keys.filter(k=>k.toLowerCase()==='extensions.worktreeconfig')
 if(extension.length>1)throw Error('Повторяющаяся настройка Git worktreeConfig.')
 if(extension.length===1){
  const value=await git(root,['config','--file',file,'--no-includes','--get-all','extensions.worktreeConfig'],env,signal)
  if(!/^(true|false)$/i.test(value))throw Error('Некорректная настройка Git worktreeConfig.')
 }
 // Recheck the audited exact local config before and after the effective
 // remote lookup; any additional current-worktree config fails closed.
 if(!verifiedConfig(root).raw.equals(raw))throw Error('Локальная конфигурация Git изменилась.')
 const remote=await git(root,['remote','get-url','origin'],env,signal)
 if(!verifiedConfig(root).raw.equals(raw))throw Error('Локальная конфигурация Git изменилась.')
 if(remote.toLowerCase()!==source(id).toLowerCase())throw Error('В этой папке другой origin. Файлы сохранены.')
}
async function checkout(documents,input,env,signal){
 const id=repo(input),[owner,name]=id.split('/')
 const base=dir(path.join(dir(path.join(documents,'Chatik GitHub')),owner)),root=path.join(base,name)
 if(!fs.existsSync(root)){
  const stage=fs.mkdtempSync(path.join(base,'.clone-'))
  try{
   await git(base,['clone','--depth=1','--no-tags','--',source(id),stage],env,signal)
   await verify(stage,id,env,signal)
   fs.renameSync(stage,root)
  }catch(e){if(path.dirname(stage)===base&&path.basename(stage).startsWith('.clone-'))fs.rmSync(stage,{recursive:true,force:true});throw e}
 }
 dir(root)
 await verify(root,id,env,signal)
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
async function prepare(root,id,env,signal,progress=()=>{}){
 if(id.toLowerCase()!==office.toLowerCase())throw Error('Автонастройка доступна для Нейроофиса')
 await verify(root,id,env,signal)
 const folder=path.join(root,'studio')
 if(!fs.existsSync(folder)||fs.lstatSync(folder).isSymbolicLink())throw Error('Не найдена папка студии')
 const {python,node,ffmpeg,npm}=bins()
 if(!node||!python||!ffmpeg||!fs.existsSync(path.join(path.dirname(ffmpeg),'ffprobe.exe'))||!fs.existsSync(npm))throw Error('Нужны Node 24+, npm, Python 3.12, FFmpeg и ffprobe')
 const child=studioEnv(root,clean(env))
 const run=async(bin,args,step,cwd=os.tmpdir())=>{
  progress(step)
  try{return (await exec(bin,args,{cwd,env:child,signal,windowsHide:true,timeout:240000,maxBuffer:2e6})).stdout}
  catch(e){throw Error(signal?.aborted?'Остановлено':step+' — ошибка. Проверь версии, доступ через прокси и свободное место.')}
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
  try{await run(python,['-I','-m','venv',venv],'Создаю окружение Python')}
  catch(e){
   if(fs.existsSync(venv)&&!fs.lstatSync(venv).isSymbolicLink())fs.renameSync(venv,path.join(folder,'.venv-incomplete-'+Date.now()))
   throw e
  }
 }
 dir(venv)
 const py=child.CHATIK_STUDIO_PYTHON
 if(!fs.existsSync(py)||path.relative(venv,fs.realpathSync.native(py)).startsWith('..'))throw Error('Проверь studio/.venv')
 const deps=await run(py,['-I','-c','import importlib.metadata as m;print({d.metadata["Name"].lower():d.version for d in m.distributions()}.get("numpy"));print({d.metadata["Name"].lower():d.version for d in m.distributions()}.get("pillow"))'],'Проверяю установленные пакеты')
 if(deps.trim().split(/\s+/).join(',')!=='2.3.5,13.0.0')await run(py,['-I','-m','pip','--isolated','install','--only-binary=:all:','--disable-pip-version-check','--no-input',...req],'Проверяю NumPy и Pillow')
 if(!fs.existsSync(modules)){
  const stage=fs.mkdtempSync(path.join(folder,'.modules-'))
  try{
   fs.writeFileSync(path.join(stage,'package.json'),JSON.stringify({private:true,dependencies:pkg.dependencies}))
   await run(node,[npm,'install','--no-audit','--ignore-scripts','--no-fund','--fetch-retries=1','--registry=https://registry.npmjs.org/'],'Устанавливаю Canvas и Three.js',stage)
   fs.renameSync(path.join(stage,'node_modules'),modules)
  }finally{if(path.dirname(stage)===folder&&path.basename(stage).startsWith('.modules-'))fs.rmSync(stage,{recursive:true,force:true})}
 }
 dir(modules)
 await run(node,['-e','require("@napi-rs/canvas");require("three");for(const [n,v] of Object.entries({three:"0.180.0","@napi-rs/canvas":"0.1.100"}))if(require("./node_modules/"+n+"/package.json").version!==v)process.exit(1)'],'Проверяю модули студии',folder)
 await run(py,['-I','-c','import numpy,PIL'],'Проверяю Python')
 return 'Motion Studio готова'
}
module.exports={repo,source,git,verify,checkout,prepare,studioEnv,office,bins}
