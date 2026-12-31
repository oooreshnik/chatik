'use strict'
// Read-only, point-in-time capability observation, not permission to execute.
// Tested protocol: Codex app-server 0.180.0 (official source linked in docs).
// No account IDs, paths, thread IDs, goals, provider errors or model catalog
// contents escape main. Native execution is intentionally not exposed here.
const path=require('node:path'),fs=require('node:fs'),crypto=require('node:crypto')
const {StringDecoder}=require('node:string_decoder')
const {snapshotOf}=require('./scheduled')
const SCHEMA=1,TTL=30000,MAX_PAGES=20,MAX_ROWS=2000,MAX_BYTES=2*1024*1024
const methods=new Set(['initialize','account/read','config/read','model/list','experimentalFeature/list','thread/read','thread/goal/get'])
const goalStatuses=new Set(['active','paused','blocked','usageLimited','budgetLimited','complete'])
function plain(v){return v!==null&&typeof v==='object'&&!Array.isArray(v)}
function validModel(v){return typeof v==='string'&&v.length<=256&&(v===''||/^[A-Za-z0-9][A-Za-z0-9._:/-]*$/.test(v))}
function validThread(v){return typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v)}
function safeVersion(v){return typeof v==='string'&&/^\d{1,5}\.\d{1,5}\.\d{1,5}(?:[-+][\w.-]{1,60})?$/.test(v)?v:null}
function canonicalSame(a,b){
 try{return typeof a==='string'&&typeof b==='string'&&path.isAbsolute(a)&&path.isAbsolute(b)&&path.relative(fs.realpathSync.native(a),fs.realpathSync.native(b))===''}catch{return false}
}
const status=(state,reason,execution)=>({state,reason,execution})
const goal=(state,reason)=>status(state,reason,'local-checklist')
const persistence=(state,reason)=>status(state,reason,'manual-confirmed-recovery')
function unknown({runtimeVersion=null,now=Date.now,reason='Runtime не подтвердил возможности.'}={}){
 const checkedAt=now()
 return {schemaVersion:SCHEMA,provider:'codex',runtimeVersion:safeVersion(runtimeVersion),model:null,checkedAt,expiresAt:checkedAt+TTL,accountVerified:false,goal:goal('unknown',reason),persistence:persistence('unknown',reason)}
}
function identity(response){
 if(!plain(response)||!plain(response.account))return null
 const a=response.account,base=snapshotOf(a,[],0,false)?.identity
 if(!base||a.email.length>500||typeof a.workspaceName==='string'&&a.workspaceName.length>200||
  response.userId!==undefined&&response.userId!==null&&(typeof response.userId!=='string'||response.userId.length>256)||
  a.planType!==undefined&&typeof a.planType!=='string')return null
 // Additional server fields strengthen observation of a changed active session.
 // Hash only in memory. Never return this digest to the renderer or logs.
 return crypto.createHash('sha256').update(JSON.stringify([base,response.userId??null,a.planType??null])).digest('hex')
}
class RpcRejected extends Error{constructor(){super('Runtime отклонил запрос проверки.')}}
async function catalog(request,method,params){
 const rows=[],seen=new Set();let cursor
 for(let page=0;page<MAX_PAGES;page++){
  const result=await request(method,cursor?{...params,cursor}:params)
  if(!plain(result)||!Array.isArray(result.data)||result.data.length+rows.length>MAX_ROWS||result.data.some(x=>!plain(x)))throw Error('Некорректный каталог Runtime.')
  rows.push(...result.data)
  const next=result.nextCursor
  if(next===null||next===undefined||next==='')return rows
  if(typeof next!=='string'||next.length>1024||seen.has(next))throw Error('Некорректная страница каталога Runtime.')
  seen.add(next);cursor=next
 }
 throw Error('Каталог Runtime слишком большой.')
}
async function inspect({request,root,threadId=null,selectedModel='',runtimeVersion,stillBound=()=>true,now=Date.now,samePath=canonicalSame}){
 if(!validModel(selectedModel)||!path.isAbsolute(root)||threadId!==null&&!validThread(threadId))throw Error('Некорректный контекст проверки Runtime.')
 const unavailable=reason=>unknown({runtimeVersion,now,reason})
 if(!safeVersion(runtimeVersion))return unavailable('Версия CLI не подтверждена.')
 const check=()=>{if(!stillBound())throw Error('Контекст проверки Runtime изменился.')}
 const call=async(method,params)=>{check();const result=await request(method,params);check();return result}
 let account
 try{account=identity(await call('account/read',{refreshToken:false}));if(!account)return unavailable('Текущий аккаунт ChatGPT не подтверждён.')}
 catch{check();return unavailable('Текущий аккаунт ChatGPT не подтверждён.')}
 let config
 try{config=(await call('config/read',{includeLayers:false,excludeOrigins:true,cwd:root}))?.config}catch{check()}
 // Confirm effective provider in the project's config. Null from the pinned
 // schema is the built-in OpenAI default. A missing field is not evidence.
 if(!plain(config)||!Object.hasOwn(config,'model_provider')||![null,'openai'].includes(config.model_provider))return unavailable('Провайдер OpenAI для текущего проекта не подтверждён.')
 if(config.features!==undefined&&config.features!==null&&!plain(config.features))return unavailable('Конфигурация Runtime не подтверждена.')
 let rows
 try{rows=await catalog(call,'model/list',{modelProvider:'openai',includeHidden:false,limit:100})}catch{check();return unavailable('Runtime не сообщил полный каталог моделей.')}
 // Exact selected model, or actual explicit config/default. No inference from
 // display name, model family, version number or prior result.
 if(!selectedModel&&config.model!==null&&config.model!==undefined&&!validModel(config.model))return unavailable('Настроенная модель Runtime не подтверждена.')
 const wanted=selectedModel||(validModel(config.model)&&config.model?config.model:null)
 const candidates=rows.filter(x=>x.hidden===false&&validModel(x.model)&&x.model&&(wanted?x.model===wanted:x.isDefault===true))
 const selected=candidates.length===1&&rows.filter(x=>x.model===candidates[0].model).length===1?candidates[0]:null
 if(!selected)return unavailable('Выбранная модель не подтверждена текущим каталогом.')
 const efforts=selected.supportedReasoningEfforts
 const effortList=Array.isArray(efforts)&&efforts.length>0&&efforts.length<=50&&efforts.every(e=>plain(e)&&typeof e.reasoningEffort==='string')
 const persistent=effortList?efforts.some(x=>x.reasoningEffort==='persistent')?persistence('observed','Выбранная модель заявила persistent в каталоге. В этой сборке запуск не подключён.'):persistence('not-advertised','Выбранная модель не заявила persistent в каталоге.'):persistence('unknown','Runtime не сообщил корректные уровни выбранной модели.')
 let nativeGoal=goal('unknown','Runtime не подтвердил нативный Goal.')
 try{
  const features=await catalog(call,'experimentalFeature/list',{names:['goals'],limit:20})
  const matches=features.filter(x=>x.name==='goals')
  if(!matches.length||matches.length===1&&(matches[0].enabled===false||config.features?.goals===false||['removed','deprecated'].includes(matches[0].stage)))nativeGoal=goal('not-advertised','Флаг Goals не объявлен активным в текущем Runtime.')
  else if(matches.length===1&&matches[0].enabled===true&&['beta','stable'].includes(matches[0].stage)){
   if(!threadId)nativeGoal=goal('requires-thread','Флаг Goals активен. Для подтверждения откройте существующий чат Codex.')
   else{
    // Do not load, resume or start a thread to discover capabilities.
    const t=(await call('thread/read',{threadId,includeTurns:false}))?.thread
    if(t?.id===threadId&&t.modelProvider==='openai'&&t.model===selected.model&&t.ephemeral===false&&samePath(t.cwd,root)){
     const result=await call('thread/goal/get',{threadId})
     const g=result?.goal
     if(plain(result)&&Object.hasOwn(result,'goal')&&(g===null||plain(g)&&g.threadId===threadId&&goalStatuses.has(g.status)))nativeGoal=goal('observed','Runtime подтвердил чтение Goal этого разговора. Изменение и запуск нативной цели не подключены.')
    }
   }
  }
 }catch{check()}
 // Same account must answer after the model and thread reads; stale proof or
 // account-change notification must never restore a positive result.
 let after
 try{after=identity(await call('account/read',{refreshToken:false}))}catch{check()}
 check()
 if(!after||after!==account)return unavailable('Аккаунт изменился или не подтвердился повторно.')
 const checkedAt=now()
 return {schemaVersion:SCHEMA,provider:'codex',runtimeVersion:safeVersion(runtimeVersion),model:selected.model,checkedAt,expiresAt:checkedAt+TTL,accountVerified:true,goal:nativeGoal,persistence:persistent}
}
async function probeAppServer({child,signal,home,root,threadId,selectedModel,runtimeVersion,stillBound=()=>true,timeout=24000,now=Date.now,samePath=canonicalSame}){
 if(!child?.stdin||!child?.stdout)throw Error('Не удалось запустить Runtime.')
 const pending=new Map(),decoder=new StringDecoder('utf8')
 let total=0,buffer='',seq=0,closed=false,failed=false,timer
 const stop=()=>{if(closed)return;closed=true;clearTimeout(timer);signal?.removeEventListener('abort',abort);for(const {reject} of pending.values())reject(Error('Проверка Runtime завершена.'));pending.clear();child.stdout.off('data',data);try{child.stdin.end()}catch{};try{child.kill()}catch{}}
 function fail(){failed=true;stop()}
 function abort(){fail()}
 function data(chunk){
  if(closed)return
  try{
   total+=Buffer.byteLength(chunk)
   if(total>MAX_BYTES)return fail()
   buffer+=decoder.write(Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk))
   if(buffer.length>MAX_BYTES)return fail()
   let end
   while(!closed&&(end=buffer.indexOf('\n'))!==-1){
    const line=buffer.slice(0,end).trim();buffer=buffer.slice(end+1)
    if(!line)continue
    const m=JSON.parse(line)
    // Any server request would need an action; this connection is read-only.
    if(!plain(m)||m.method&&m.id!==undefined||m.method==='account/updated'||m.method==='account/login/completed')return fail()
    if(m.method)continue
    const p=pending.get(m.id)
    if(!p||!(Object.hasOwn(m,'result')!==Object.hasOwn(m,'error')))return fail()
    pending.delete(m.id)
    if(m.error)p.reject(new RpcRejected());else p.resolve(m.result)
   }
  }catch{fail()}
 }
 function send(message){if(closed||!child.stdin.writable)throw Error('Проверка Runtime недоступна.');child.stdin.write(JSON.stringify(message)+'\n')}
 function rpc(method,params){
  if(!methods.has(method))throw Error('Недопустимый запрос Runtime.')
  return new Promise((resolve,reject)=>{
   const id=++seq
   try{pending.set(id,{resolve,reject});send({id,method,params})}catch{pending.delete(id);reject(Error('Проверка Runtime недоступна.'))}
  })
 }
 const effective=()=>!failed&&!signal?.aborted&&stillBound()
 timer=setTimeout(fail,timeout);timer.unref?.()
 child.stderr?.resume();child.stdin.on('error',fail);child.on('error',fail);child.on('close',fail);child.stdout.on('data',data)
 signal?.addEventListener('abort',abort,{once:true})
 try{
  if(!effective())throw Error('Контекст проверки изменился.')
  const init=await rpc('initialize',{clientInfo:{name:'chatik',title:'Chatik',version:'2.7.0'}})
  if(!plain(init)||typeof init.userAgent!=='string'||!samePath(init.codexHome,home))throw Error('Неверное хранилище Runtime.')
  send({method:'initialized',params:{}})
  return await inspect({request:rpc,root,threadId,selectedModel,runtimeVersion,stillBound:effective,now,samePath})
 }catch{
  return unknown({runtimeVersion,now,reason:'Проверка Runtime прервана или не подтверждена.'})
 }finally{stop()}
}
module.exports={SCHEMA,TTL,validModel,validThread,canonicalSame,unknown,inspect,probeAppServer}
