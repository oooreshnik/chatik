'use strict'
// A secondary working profile is a separate Electron process with its own userData.
// Registry contains metadata only. Primary process is the only registry writer.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const identityContract=require('./profile-identity-contract')
const PRIMARY='primary', LIMIT=5
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const required=(condition,message)=>{if(!condition)throw Error(message)}
const isId=id=>id===PRIMARY||typeof id==='string'&&UUID.test(id)
function name(value){required(typeof value==='string'&&value.trim()&&value.trim().length<=60&&!/[\x00-\x1f\x7f]/.test(value),'Название профиля: до 60 символов');return value.trim()}
function parseProfile(argv){
 const arg=argv.filter(x=>typeof x==='string'&&x.startsWith('--chatik-profile'))
 if(!arg.length)return PRIMARY
 required(arg.length===1&&arg[0].startsWith('--chatik-profile='),'Неверный профиль')
 const id=arg[0].slice('--chatik-profile='.length)
 required(isId(id),'Неверный профиль');return id
}
function activePro(license,now=Date.now()){
 return license?.plan==='pro'&&now<Date.parse(license.expires_at)
}
function realDir(dir){
 fs.mkdirSync(dir,{recursive:true})
 required(fs.lstatSync(dir).isDirectory()&&!fs.lstatSync(dir).isSymbolicLink(),'Небезопасный путь профиля')
 const res=fs.realpathSync.native(dir),normalized=path.resolve(dir)
 required(process.platform==='win32'?res.toLowerCase()===normalized.toLowerCase():res===normalized,'Небезопасный путь профиля')
 return res
}
function write(file,object){
 const tmp=file+'.'+crypto.randomUUID()+'.tmp'
 fs.writeFileSync(tmp,JSON.stringify(object),{flag:'wx',mode:0o600})
 try{fs.renameSync(tmp,file)}finally{fs.rmSync(tmp,{force:true})}
}
function validEntry(p){try{identityContract.validateRecord(p);return p&&isId(p.id)&&typeof p.name==='string'&&p.name.trim()&&p.name.length<=60&&['active','archived'].includes(p.status)&&Number.isFinite(p.createdAt)}catch{return false}}
function publicProfile({routeBinding,...profile}){return profile}
function registry(base,{now=Date.now,alive=pid=>{try{process.kill(pid,0);return true}catch(e){return e.code==='EPERM'}},launch=()=>{throw Error('Запуск недоступен')}}={}){
 const root=fs.existsSync(base)?fs.realpathSync.native(base):path.resolve(base),metadata=path.join(root,'working-profiles-v1.json'),primary={id:PRIMARY,name:'Основной',status:'active',createdAt:0}
 const pending=new Map()
 function load(){
  let data
  try{
   const stat=fs.lstatSync(metadata)
   required(stat.isFile()&&!stat.isSymbolicLink()&&stat.size<65536,'Неверный реестр профилей')
   data=JSON.parse(fs.readFileSync(metadata,'utf8'))
  }catch(e){if(e.code==='ENOENT')return [primary];throw e}
  required(data?.version===1&&Array.isArray(data.profiles)&&data.profiles.length>=1&&data.profiles.length<=LIMIT&&data.profiles.every(validEntry),'Неверный реестр профилей')
  required(data.profiles.filter(p=>p.id===PRIMARY&&p.status==='active').length===1&&new Set(data.profiles.map(p=>p.id)).size===data.profiles.length,'Неверный реестр профилей')
  return data.profiles
 }
 function get(id){required(isId(id),'Неверный профиль');const p=load().find(x=>x.id===id);required(p,'Профиль не найден');return p}
 function profileDir(id,{create=false}={}){
  if(id===PRIMARY)return root
  required(isId(id),'Неверный профиль')
  const container=path.join(root,'working-profiles-v1')
  const dir=path.join(container,id)
  if(create){realDir(root);realDir(container);realDir(dir)}
  else if(fs.existsSync(dir)){realDir(root);realDir(container);realDir(dir)}
  return dir
 }
 function markerState(id){
  try{
   const marker=path.join(profileDir(id),'working-profile-running.json')
   const stat=fs.lstatSync(marker)
   required(stat.isFile()&&!stat.isSymbolicLink()&&stat.nlink===1&&stat.size<1024,'Небезопасный маркер профиля')
   const data=JSON.parse(fs.readFileSync(marker,'utf8'))
   required(data?.id===id&&Number.isInteger(data.pid)&&data.pid>0,'Неверный маркер профиля')
   const releaseVersion=require('./release-contract').validVersion(data.releaseVersion)?data.releaseVersion:null
   return {running:alive(data.pid),releaseVersion}
  }catch(e){return {running:e.code!=='ENOENT',releaseVersion:null,uncertain:e.code!=='ENOENT'}} // fail closed for upgrade/archiving
 }
 function running(id){
  const pid=pending.get(id)
  if(pid&&alive(pid))return true
  if(pid)pending.delete(id)
  return markerState(id).running
 }
 // No write or credential read. An older client has no releaseVersion in its marker.
 function releaseConflicts(current,version){
  required(isId(current)&&require('./release-contract').validVersion(version),'Неверная версия профиля')
  return load().filter(p=>p.id!==current).flatMap(p=>{
   const state=markerState(p.id)
   if(!state.running||state.releaseVersion===version)return []
   return [{id:p.id,reason:state.uncertain?'uncertain':state.releaseVersion?'other-version':'legacy'}]
  })
 }
 function list(current){return load().map(p=>({...publicProfile(p),current:p.id===current,running:running(p.id)}))}
 function save(profiles){realDir(root);write(metadata,{version:1,profiles})}
 function start(id,current,showQueue=false){
  const p=get(id)
  required(p.status==='active','Сначала восстановите профиль')
  if(id===current)return {profile:publicProfile(p),alreadyCurrent:true}
  profileDir(id,{create:true})
  const child=launch(id,showQueue)
  if(Number.isInteger(child?.pid)&&child.pid>0)pending.set(id,child.pid)
  return {profile:publicProfile(p),launched:true}
 }
 function handle(op,a={},current=PRIMARY,entitled=()=>false){
  required(entitled()===true,'Нужна активная подписка Чатик Pro')
  if(op==='list')return {profiles:list(current),current,limit:LIMIT,manage:current===PRIMARY}
  if(op==='open')return start(a.id,current,a.showQueue===true)
  required(current===PRIMARY,'Управляйте профилями из основного окна')
  const profiles=load()
  if(op==='create'){
   required(profiles.length<LIMIT,'Лимит профилей: '+LIMIT)
   const identity=a.identity===undefined?null:identityContract.identity(a.identity)
   const provider=a.desiredProvider===undefined?null:require('./onboarding-environment').desiredProvider(a.desiredProvider)
   const id=a.routeBinding?a.id:crypto.randomUUID()
   required(isId(id)&&id!==PRIMARY&&!profiles.some(p=>p.id===id),'Этот профиль уже существует.')
   let routeBinding
   if(a.routeBinding){
    const {id:slot,country,region_policy,candidateId}=a.routeBinding
    required(require('./route').policy(region_policy),'Invalid route policy')
    required(isId(slot)&&slot!==PRIMARY&&require('./proxy-connection-check').country(country)&&!profiles.some(p=>p.routeBinding?.id===slot),'Маршрут уже назначен или недоступен.')
    required(candidateId===undefined||isId(candidateId)&&candidateId!==PRIMARY,'Неверный идентификатор прокси.')
    routeBinding={id:slot,country,...(candidateId?{candidateId}:{}),...(region_policy==='flexible'?{region_policy}:{})}
   }
   const p={id,name:name(a.name),...(routeBinding?{routeBinding}:{}),...(provider?{desiredProvider:provider}:{}),status:'active',createdAt:now(),...(identity?{identity}:{})}
   profileDir(p.id,{create:true});profiles.push(p);save(profiles);return publicProfile(p)
  }
  const p=profiles.find(x=>x.id===a.id);required(p,'Профиль не найден')
  if(op==='identity:update')Object.assign(p,identityContract.updateRecord(p,a,{current,entitled}))
  else if(op==='rename')p.name=name(a.name)
  else if(op==='archive'||op==='restore'){
   required(p.id!==PRIMARY,'Основной профиль нельзя архивировать')
   if(op==='archive')required(!running(p.id),'Сначала закройте окно этого профиля. Его работа не будет остановлена автоматически.')
   p.status=op==='archive'?'archived':'active'
  }else throw Error('Неизвестная операция')
  save(profiles);return publicProfile(p)
 }
 function begin(id,pid=process.pid,releaseVersion){
  const p=get(id);required(p.status==='active','Профиль архивирован')
  required(releaseVersion===undefined||require('./release-contract').validVersion(releaseVersion),'Неверная версия профиля')
  const marker=path.join(profileDir(id,{create:true}),'working-profile-running.json')
  write(marker,{id,pid,...(releaseVersion===undefined?{}:{releaseVersion})})
  return ()=>{
   try{const x=JSON.parse(fs.readFileSync(marker,'utf8'));if(x.id===id&&x.pid===pid)fs.unlinkSync(marker)}catch{}
  }
 }
 function secondaryActive(id){try{return get(id).status==='active'}catch{return false}}
 return {get,profileDir,handle,begin,secondaryActive,list,releaseConflicts,root}
}
function launchArgs(id,{packaged,root}){
 required(isId(id),'Неверный профиль')
 return [...(packaged?[]:[root]),'--chatik-profile='+id]
}
function launchEnv(env){
 return Object.fromEntries(Object.entries(env).filter(([k])=>!/^(NESTDESK_LOGIN_TARGET|ELECTRON_RUN_AS_NODE|CODEX_.*|OPENAI_.*|ANTHROPIC_.*|CLAUDE_CONFIG_DIR|GITHUB_TOKEN|GH_TOKEN|GH_CONFIG_DIR)$/i.test(k)))
}
function isolatedEnv(base,env){
 const e=launchEnv(env)
 e.CODEX_HOME=path.join(base,'codex-home')
 e.CLAUDE_CONFIG_DIR=path.join(base,'claude-config')
 e.GH_CONFIG_DIR=path.join(base,'gh-config')
 e.CHATIK_PROFILE_ISOLATED='1'
 return e
}
module.exports={PRIMARY,LIMIT,isId,parseProfile,activePro,registry,launchArgs,launchEnv,isolatedEnv}
