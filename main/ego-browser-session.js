'use strict'
// A narrow browser session for one primary Chatik profile.
// Vendor MCP can execute local Node code. Never publish raw tools/config to agents or renderer.
const crypto=require('node:crypto'),fs=require('node:fs'),{client,executable,ERROR}=require('./ego-mcp-client')
const DIRECT='external-direct',DEFAULT='Default',SPACE=/^sp_[a-f0-9]{32}$/
const PREFIX='CHATIK_EGO_RESULT='
const safeText=(v,max)=>typeof v==='string'&&v.length<=max&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(v)
function localDevice(text){
 const lines=typeof text==='string'?text.trim().split('\n'):[]
 if(lines.length!==2||lines[0]!=='scheduling_mode=fallback devices=1')throw Error('Не подтверждено единственное локальное устройство Ego.')
 const line=lines[1],id=/^- id=([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}) name="Local Ego Lite" online=true enabled=true /.exec(line)?.[1]
 const match=/ profiles=(\[.*\]) last_seen_at=null$/.exec(line)
 if(!id||!match||!line.includes(' os=windows '))throw Error('Не подтвержден локальный Ego Browser.')
 let profiles
 try{profiles=JSON.parse(match[1])}catch{throw Error(ERROR)}
 if(!Array.isArray(profiles)||profiles.length!==1||profiles[0]?.id!==DEFAULT)throw Error('Доступен только один явно выбранный профиль Ego Default. Изоляция нескольких профилей не подтверждена.')
 return {id,profile:DEFAULT}
}
function checkSpace(text,device){
 const line=typeof text==='string'?text.split('\n')[0]:''
 const space=/^space_id=(sp_[a-f0-9]{32}) /.exec(line)?.[1]
 const id=/ device_id=([^ ]+) /.exec(line)?.[1]
 if(!space||id!==device.id||!line.includes(' device_name="Local Ego Lite" ')||!line.includes(' scheduling_mode=fallback ')||!text.includes(' hostname="localhost" '))throw Error('Сеанс не подтверждён как локальный.')
 return space
}
function publicURL(value){
 if(typeof value!=='string'||value.length>1500||/[\x00-\x20\x7f]/.test(value)||!/^https:\/\//i.test(value))throw Error('Введите точный публичный HTTPS-адрес.')
 let u
 try{u=new URL(value)}catch{throw Error('Некорректный HTTPS-адрес.')}
 // User explicitly chooses URL; reject literal local addresses, IPs, credentials and ports.
 const host=u.hostname.toLowerCase()
 if(u.protocol!=='https:'||u.username||u.password||u.port||!host.includes('.')||/^\d+(?:\.\d+)*$/.test(host)||!/^([a-z0-9-]+\.)+[a-z0-9-]{2,63}$/.test(host)||/(?:^|\.)(?:localhost|local|internal|test|invalid|onion|lan|home|corp)$/.test(host))throw Error('Локальные адреса, IP, нестандартные порты и логины не разрешены.')
 return u.href
}
// Every code_run string is a fixed template. User URL is a quoted JSON value.
const ownPage='const task=await useTaskSpace(EGO_CLOUD_TASK_SPACE_NAME);\nconst tabs=await task.tabs();\nif(tabs.length!==1||tabs[0].label!=="p1"||tabs[0].openedBy==="unknown")throw Error("TaskSpace ownership changed");\nconst page=task.page("p1");'
const result=(object)=>'console.log("CHATIK_EGO_RESULT="+JSON.stringify('+object+'));'
const expected=url=>'const expected='+JSON.stringify(url)+';'
const sameURL='if(new URL(await page.url()).href!==expected)throw Error("Unexpected destination");'
const templates={
 create:()=> 'const task=await createTaskSpace(EGO_CLOUD_TASK_SPACE_NAME);\nconst tabs=await task.tabs();\nif(tabs.length!==1||tabs[0].label!=="p1"||tabs[0].openedBy==="unknown")throw Error("TaskSpace ownership changed");\n'+result('{kind:"ready"}'),
 navigate:url=>ownPage+'\n'+expected(url)+'\nawait page.goto(expected);\n'+sameURL+'\n'+result('{kind:"navigated",url:expected}'),
 read:url=>ownPage+'\n'+expected(url)+'\n'+sameURL+'\nconst title=String(await page.title()).slice(0,200),snapshot=String(await page.snapshot()).slice(0,4000);\n'+sameURL+'\n'+result('{kind:"read",url:expected,title,snapshot}'),
 finish:()=>ownPage+'\nawait task.finish({keep:[]});\n'+result('{kind:"finished"}')
}
function runMeta(text){
 const line=typeof text==='string'?text.split('\n')[0]:''
 const id=/\brun_id=(run_[a-f0-9]{32})\b/.exec(line)?.[1],space=/\bspace_id=(sp_[a-f0-9]{32})\b/.exec(line)?.[1]
 const status=/\bstatus=([a-z_]+)\b/.exec(line)?.[1],exit=/\bexit_code=(-?\d+)\b/.exec(line)?.[1]
 if(!id||!status)throw Error(ERROR)
 return {id,space,status,exit:exit===undefined?null:Number(exit)}
}
function payload(text,kind,url){
 const matches=String(text).split('\n').filter(l=>l.startsWith(PREFIX))
 if(matches.length!==1)throw Error(ERROR)
 let p
 try{p=JSON.parse(matches[0].slice(PREFIX.length))}catch{throw Error(ERROR)}
 if(p?.kind!==kind||(url!==undefined&&p.url!==url))throw Error(ERROR)
 if(kind==='read'){
  if(!safeText(p.title,200)||!safeText(p.snapshot,4000))throw Error(ERROR)
  return {url,title:p.title,snapshot:p.snapshot,untrusted:true}
 }
 return kind==='navigated'?{url}:true
}
const installInfo=Object.freeze({download:'https://lite.ego.app/download',guide:'https://lite.ego.app/document/en/docs/windows/quick-start'})
function installedLocal(){try{return process.platform==='win32'&&fs.statSync(executable()).isFile()}catch{return false}}
function session({authorized=()=>false,profileId=()=>null,makeClient=()=>client(),detect=installedLocal,now=Date.now,uuid=crypto.randomUUID}={}){
 let transport=null,space=null,scope=null,currentURL=null,phase='disconnected',busy=null,generation=0,version=null,log=[],selected=false,closing=null,cleanupConfirmed=null
 const legal=()=>authorized()===true&&profileId()==='primary'
 const current=token=>legal()&&token===generation&&scope==='primary'
 const journal=(event,outcome)=>{log.push({event,outcome,at:now()});if(log.length>24)log.shift()}
 function state(){
  const alive=phase==='connected'&&legal()&&(typeof transport?.isOpen!=='function'||transport.isOpen())
  return {state:phase==='connected'&&!alive?'connection-lost':phase,connected:alive,busy:!!busy,eligible:legal(),installed:detect()===true,installInfo:{...installInfo},profile:selected?DEFAULT:null,route:selected?DIRECT:null,protectedRoute:false,
   version,cleanupConfirmed,operations:['navigate','read','disconnect'],unsupported:['arbitrary-code','click','fill','upload','publish','payments','secondary-profiles'],journal:log.slice()}
 }
 async function run(kind,url,token,cleanup=false){
  if(!transport||!SPACE.test(space||'')||(!cleanup&&!current(token)))throw Error(ERROR)
  const code=templates[kind](url),args={space_id:space,code,wait_ms:0,timeout_ms:20000,screenshot_mode:'metadata_only',inline_downloads:false}
  let text=(await transport.call('code_run',args,10000))[0],meta=runMeta(text),id=meta.id
  if(meta.space&&meta.space!==space)throw Error(ERROR)
  // Stop revokes user-facing authority immediately. Kill only our own run handle.
  for(let n=0;meta.status==='running'&&n<6;n++){
   if(!cleanup&&!current(token)){await transport.call('code_kill',{run_id:id},10000).catch(()=>{});throw Error('Сеанс отозван.')}
   const polled=(await transport.call('code_poll',{run_id:id,wait_ms:4000,screenshot_mode:'metadata_only',inline_downloads:false},8000))[0]
   const m=runMeta(polled)
   if(m.id!==id||(m.space&&m.space!==space))throw Error(ERROR)
   text=polled;meta=m
  }
  if(meta.status==='running'){await transport.call('code_kill',{run_id:id},10000).catch(()=>{});throw Error(ERROR)}
  if(meta.status!=='completed'||meta.exit!==0||(!cleanup&&!current(token)))throw Error(ERROR)
  const resultKind={create:'ready',navigate:'navigated',read:'read',finish:'finished'}[kind]
  return payload(text,resultKind,url)
 }
 function exclusive(fn){
  if(busy)throw Error('Сеанс Ego занят. Сначала остановите текущую операцию.')
  const job=Promise.resolve().then(fn);busy=job
  return job.finally(()=>{if(busy===job)busy=null})
 }
 async function release(cleanup=true){
  if(cleanup&&space&&transport){try{await run('finish',undefined,generation,true);cleanupConfirmed=true}catch{cleanupConfirmed=false}}
  try{transport?.close()}catch{};transport=null;space=null;scope=null;currentURL=null;selected=false;phase='disconnected'
 }
 async function discover(){
  if(!legal()||phase!=='disconnected')throw Error('Ego доступен только в основном авторизованном профиле.')
  const token=generation
  return exclusive(async()=>{
   const c=makeClient()
   try{const info=await c.initialize();localDevice((await c.call('device_list',{}))[0]);if(!legal()||token!==generation)throw Error(ERROR);version=info.version;return {available:true,profile:DEFAULT,route:DIRECT,protectedRoute:false,version,warning:'Внешний Ego Browser. Отдельные вкладки, но общие cookies выбранного профиля.'}}
   finally{c.close()}
  })
 }
 async function connect(args){
  if(!legal()||phase!=='disconnected'||args?.profile!==DEFAULT||args?.route!==DIRECT||args?.confirmed!==true||Object.keys(args).some(k=>!['profile','route','confirmed'].includes(k)))throw Error('Нужно явно выбрать локальный Ego Default и подтвердить внешний маршрут.')
  if(busy||closing)throw Error('Сеанс Ego занят.')
  const token=++generation;scope='primary';phase='connecting';selected=true;cleanupConfirmed=null
  return exclusive(async()=>{
   try{
    if(!current(token))throw Error(ERROR)
    transport=makeClient();const info=await transport.initialize();version=info.version
    const device=localDevice((await transport.call('device_list',{}))[0])
    if(!current(token))throw Error(ERROR)
    const result=await transport.call('space_open',{name:'Chatik dedicated '+uuid(),device_id:device.id,include_skill:true},30000)
    space=checkSpace(result[0],device)
    if(!result[1]?.includes('createTaskSpace')||!current(token))throw Error(ERROR)
    await run('create',undefined,token)
    if(!current(token))throw Error(ERROR)
    phase='connected';journal('connect','ok')
   }catch{journal('connect','failed');await release();throw Error(ERROR)}
  }).then(state)
 }
 function navigate(args){
  if(!state().connected||args?.confirmed!==true||Object.keys(args).some(k=>!['url','confirmed'].includes(k)))throw Error('Подтвердите точный публичный адрес в Ego.')
  const url=publicURL(args.url),token=generation
  return exclusive(async()=>{currentURL=null
   try{await run('navigate',url,token);currentURL=url;journal('navigate','ok');return {ok:true,url}}
   catch{journal('navigate','failed');throw Error('Не удалось подтвердить точный адрес. Проверьте Ego Browser.')}
  })
 }
 function read(args={}){
  if(!state().connected||!currentURL||Object.keys(args).length)throw Error('Сначала подтвердите и откройте публичную страницу.')
  const token=generation,url=currentURL
  return exclusive(async()=>{
   try{const result=await run('read',url,token);journal('read','ok');return result}
   catch{journal('read','failed');currentURL=null;throw Error('Не удалось подтвердить страницу для чтения.')}
  })
 }
 function disconnect(){
  if(closing)return closing
  generation++;phase='stopping';currentURL=null
  // Active bounded script sees revocation before exposing any result. No new operation may run.
  closing=(async()=>{if(busy)try{await busy}catch{}
   await release();journal('disconnect',cleanupConfirmed===false?'revoked-cleanup-unverified':'ok');return state()
  })().finally(()=>{closing=null});return closing
 }
 return {state,discover,connect,navigate,read,disconnect,reset:disconnect}
}
module.exports={session,localDevice,checkSpace,publicURL,runMeta,payload,DIRECT,DEFAULT}

