const fs=require('fs'),path=require('path'),crypto=require('crypto')
const {spawn,execFile}=require('child_process'),run=require('util').promisify(execFile)
const {pipeline}=require('stream/promises')
const {createInterface}=require('readline')
const agents=require('./agents'),dolphin=require('./dolphin')
const runtime=require('./codex-runtime')
const {version,vendor,managedName,fileStore,CliError,environment}=runtime
const bytes=173135347
const url='https://registry.npmjs.org/@openai/codex/-/codex-'+version+'-win32-x64.tgz'
const digest='d2lvL89PG2IqUOoF66EeGOUP9swhXcXDrjcEUqf0oEwa6jUWbGGpi6pnZWugr4UsqsHNcPgMlA5JnHINRH6g0Q=='
const bindings=new WeakMap()
function binary(base,env){
 // Legacy local developer harnesses call binary(base) without a launch context.
 // The app always supplies the environment that passed this profile's status check.
 if(!env){
  const found=runtime.candidates({base,env:process.env}).find(r=>fs.existsSync(r.bin))
  if(found)return found.bin
  throw new CliError('missing')
 }
 const bound=bindings.get(env)
 if(!bound||bound.base!==base||env.CODEX_HOME!==environment(base,{}).CODEX_HOME)throw new CliError('changed')
 return runtime.checked(bound)
}
async function status(base,env,{root=base,execute=run,signal}={}){
 let row
 bindings.delete(env)
 try{row=await runtime.resolve(base,env,{root,execute,signal})}
 catch(e){
  signal?.throwIfAborted()
  const err=runtime.failure(e)
  return {installed:false,signed:false,reason:err.code,message:err.message,canInstall:process.platform==='win32'&&process.arch==='x64'&&!['home','timeout','changed'].includes(err.code)}
 }
 const info={installed:true,managed:row.managed,source:row.source,version:row.version,signed:false}
 try{
  const result=await execute(runtime.checked(row),[...fileStore,'login','status'],{env:row.env,cwd:base,windowsHide:true,shell:false,timeout:12000,maxBuffer:65536,signal})
  signal?.throwIfAborted()
  // Require CLI confirmation and a regular local file, never an inherited key or keyring.
  if(!/^[ \t]*Logged in (?:using|with) ChatGPT\b/im.test(result.stdout+'\n'+result.stderr))throw new CliError('auth')
  if(!fs.existsSync(path.join(environment(base,{}).CODEX_HOME,'auth.json')))throw new CliError('auth')
  runtime.checked(row)
  if(env&&env!==process.env&&env.CODEX_HOME===row.env.CODEX_HOME){
   Object.assign(env,row.env)
   bindings.set(env,{base,bin:row.bin,stamp:row.stamp,stamps:row.stamps})
  }
  info.signed=true
 }catch(e){
  signal?.throwIfAborted()
  if(e.code===1&&/^\s*Not logged in\s*$/im.test(e.stdout+'\n'+e.stderr))return info
  const err=runtime.failure(e,'auth')
  info.reason=err.code;info.message=err.message
 }
 return info
}
function installLock(root){
 const file=path.join(root,managedName+'.lock')
 const claim=()=>fs.writeFileSync(file,String(process.pid),{flag:'wx',mode:0o600})
 try{claim()}catch(e){
  if(e.code!=='EEXIST')throw e
  const stat=fs.lstatSync(file)
  if(!stat.isFile()||stat.size>12)throw new CliError('busy')
  const pid=Number(fs.readFileSync(file,'utf8'))
  if(!Number.isSafeInteger(pid)||pid<1)throw new CliError('busy')
  try{process.kill(pid,0);throw new CliError('busy')}catch(err){if(err.code!=='ESRCH')throw new CliError('busy')}
  fs.unlinkSync(file);claim()
 }
 return ()=>fs.unlinkSync(file)
}
async function install(base,signal,progress,download,{root=base,env={},execute=run}={}){
 if(process.platform!=='win32'||process.arch!=='x64')throw Error('Для установки нужна Windows x64')
 signal.throwIfAborted()
 let tmp,release,stage='install'
 try{
  runtime.rootOf(base,root)
  if(!runtime.plainDir(root)||!runtime.plainDir(base))throw new CliError('home')
  release=installLock(root)
  try{await runtime.resolve(base,env,{root,signal,execute});return}
  catch(e){if(!['missing','incompatible','invalid','failed','permission','unsafe','damaged','untrusted'].includes(e.code))throw e}
  signal.throwIfAborted()
  tmp=fs.mkdtempSync(path.join(root,'cli-download-'))
  const archive=path.join(tmp,'cli.tgz')
  stage='download'
  const response=await download(url,{redirect:'error',signal})
  if(!response.ok||!response.body)throw new CliError(stage)
  let size=0,last=-1
  const hash=crypto.createHash('sha512')
  await pipeline(response.body,async function*(source){
   for await(const chunk of source){
    size+=chunk.length
    if(size>bytes)throw new CliError('integrity')
    hash.update(chunk)
    const percent=Math.floor(100*size/bytes)
    if(last!==percent){last=percent;progress(percent)}
    yield chunk
   }
  },fs.createWriteStream(archive,{flags:'wx'}),{signal})
  if(size!==bytes||hash.digest('base64')!==digest)throw new CliError('integrity')
  stage='extract'
  const tar=path.join(process.env.SystemRoot,'System32','tar.exe')
  await run(tar,['-xf',archive,'-C',tmp],{cwd:tmp,windowsHide:true,shell:false,timeout:180000,signal,env:{SystemRoot:process.env.SystemRoot}})
  fs.unlinkSync(archive)
  const bin=path.join(tmp,vendor,'bin','codex.exe')
  await runtime.probe({bin,managed:true,tools:path.join(tmp,vendor,'codex-path')},base,env,{signal,execute})
  signal.throwIfAborted()
  stage='install'
  // Legacy 2.1 packages and every profile home stay untouched. Keep a damaged
  // 2.2 package for inspection, and publish the verified replacement atomically.
  const dest=path.join(root,managedName),backup=dest+'.damaged-'+crypto.randomUUID()
  const prior=fs.existsSync(dest)
  if(prior){
   if(!runtime.plainDir(dest))throw new CliError('unsafe')
   fs.renameSync(dest,backup)
  }
  try{fs.renameSync(tmp,dest)}catch(e){if(prior)fs.renameSync(backup,dest);throw e}
  await runtime.resolve(base,env,{root,signal,execute})
 }catch(e){
  signal.throwIfAborted()
  throw runtime.failure(e,stage)
 }finally{
  try{if(tmp&&fs.existsSync(tmp))await fs.promises.rm(tmp,{recursive:true,force:true,maxRetries:3})}
  finally{release?.()}
 }
}
function login({bin,cwd,env,device,signal,open,progress,launch=spawn}){
 const child=launch(bin,['-c','cli_auth_credentials_store="file"','app-server','--listen','stdio://'],{cwd,env,windowsHide:true,shell:false})
 child.stderr.resume()
 child.stdin.on('error',()=>{})
 const send=(method,params,id)=>{if(child.stdin.writable)child.stdin.write(JSON.stringify({method,params,id})+'\n')}
 return new Promise((resolve,reject)=>{
  let ended=false,loginId,attempted=false
  const timer=setTimeout(()=>finish('Время ожидания входа истекло'),600000)
  function finish(msg){
   if(ended)return
   ended=true;clearTimeout(timer);signal.removeEventListener('abort',cancel)
   if(msg&&loginId)send('account/login/cancel',{loginId},3)
   const complete=()=>msg?reject(Error(msg)):resolve()
   if(child.exitCode!=null||child.signalCode!=null||!child.pid){child.stdin.end();child.kill();complete();return}
   const release=setTimeout(complete,3000)
   child.once('close',()=>{clearTimeout(release);complete()})
   child.stdin.end();child.kill()
  }
  function cancel(){finish('Вход отменён')}
  signal.addEventListener('abort',cancel,{once:true})
  child.once('error',()=>finish('Не удалось запустить Codex CLI'))
  child.once('close',()=>finish('Codex CLI завершился до подтверждения входа'))
  if(signal.aborted)return cancel()
  createInterface({input:child.stdout}).on('line',async line=>{
   if(ended)return
   let m
   try{m=JSON.parse(line)}catch{return}
   if(!m||typeof m!=='object')return
   if(m.error&&[1,2].includes(m.id))return finish('Codex не начал вход. Проверьте сеть или выберите другой способ входа.')
   if(m.id===1&&!attempted){
    attempted=true;send('initialized',{});send('account/login/start',{type:device?'chatgptDeviceCode':'chatgpt'},2)
   }else if(m.id===2&&!loginId&&attempted){
    const r=m.result
    if(!r||typeof r.loginId!=='string'||!r.loginId||r.type!==(device?'chatgptDeviceCode':'chatgpt'))return finish('Неожиданный ответ CLI')
    loginId=r.loginId
    const address=device?r.verificationUrl:r.authUrl
    if(!dolphin.validCodex(address,device)||device&&!/^[A-Z0-9-]{5,24}$/i.test(r.userCode||''))return finish('Codex вернул неизвестный адрес входа')
    progress(device?r.userCode:'')
    try{await open(address)}catch{finish('Не удалось открыть вкладку в выбранном браузере. Проверьте профиль и повторите вход.')}
   }else if(m.method==='account/login/completed'&&loginId&&m.params?.loginId===loginId){
    finish(m.params.success===true?'':'Вход не подтверждён. Повторите попытку или выберите вход по коду.')
   }
  })
  send('initialize',{clientInfo:{name:'nestdesk',title:'NestDesk',version:'1.8.7'}},1)
 })
}
function windowsOf(snapshot){
 return ['primary','secondary'].flatMap(kind=>{
  const w=snapshot?.[kind]
  if(!Number.isFinite(w?.usedPercent)||w.usedPercent<0||w.usedPercent>100)return []
  const mins=w.windowDurationMins
  const label=mins===300?'5 часов':mins===10080?'7 дней':Number.isInteger(mins)&&mins>0?mins+' мин':kind==='primary'?'Основной':'Дополнительный'
  return [{kind,label,percent:w.usedPercent,until:Number.isFinite(w.resetsAt)?1000*w.resetsAt:0}]
 })
}
async function query(base,env,models,signal,timeout=24000,probe=null,root=base,ownerQuota=null,ownerExecution=null){
 const row=await runtime.resolve(base,env,{root,signal})
 signal.throwIfAborted()
 if(ownerExecution&&(row.env.HTTPS_PROXY!==env.HTTPS_PROXY||row.env.CODEX_HOME!==path.join(base,'codex-home')||!ownerExecution.scope()))throw Error('Owner proof scope changed')
 const child=spawn(runtime.checked(row),[...fileStore,'app-server','--listen','stdio://'],{cwd:base,env:row.env,windowsHide:true,shell:false})
 return queryOnChild(child,models,signal,timeout,probe,ownerQuota,ownerExecution)
}
// Mock fixture can exercise the exact protocol loop without spawning a CLI.
function queryOnChild(child,models,signal,timeout,probe=null,ownerQuota=null,ownerExecution=null){
 child.stderr.resume()
 return new Promise((resolve,reject)=>{
  let ended=false,allModels=[],seenCursors=new Set(),schedulerAccount=null,remoteProof=null
  // Only the existing idle quota-refresh owner may supply this capability.
  // Optional proof uses this one existing child, not a second CLI or login.
  const ownerSession=Object.freeze({}),proofPending=new Map()
  let proofSeq=100,proofInvalid=false,proofStarted=false,legacyReadCompleted=false,legacyRaw
  const optional=!!(!models&&!probe&&ownerQuota&&typeof ownerQuota.scope==='function'&&typeof ownerQuota.publish==='function')
  const execution=!!(!models&&!probe&&!ownerQuota&&ownerExecution&&typeof ownerExecution.scope==='function')
  const ownerScope=()=>{try{const s=(optional||execution)&&!ended&&!proofInvalid&&!signal.aborted&&(execution?ownerExecution:ownerQuota).scope();return s?{...s,session:ownerSession}:null}catch{return null}}
  const cancel=()=>finish()
  const pipeClosed=()=>legacyReadCompleted&&!signal.aborted?finish(windowsOf(legacyRaw?.rateLimits)):cancel()
  const timer=setTimeout(pipeClosed,timeout)
  function finish(data){
   if(ended)return
   ended=true;clearTimeout(timer);signal.removeEventListener('abort',cancel)
   for(const pending of proofPending.values())pending.reject(Error('Quota pipe closed'))
   proofPending.clear()
   child.stdin.end();child.kill()
   if(data)resolve(data);else reject(Error('Нет ответа Codex. Проверьте вход и соединение.'))
  }
  signal.addEventListener('abort',cancel,{once:true})
  child.stdin.on('error',pipeClosed);child.on('error',pipeClosed);child.on('close',pipeClosed)
  const send=(method,params,id)=>child.stdin.write(JSON.stringify({method,params,id})+'\n')
  function proofRpc(pipe,method,params,abort){
   return new Promise((resolve,reject)=>{
    if(ended||signal.aborted||abort?.aborted||pipe!==ownerSession||!child.stdin.writable)return reject(Error('Quota pipe unavailable'))
    const id=++proofSeq
    const discard=()=>{const p=proofPending.get(id);if(p){proofPending.delete(id);p.reject(Error('Quota proof cancelled'))}}
    const settle=(fn)=>(value)=>{abort?.removeEventListener('abort',discard);fn(value)}
    proofPending.set(id,{resolve:settle(resolve),reject:settle(reject)})
    abort?.addEventListener('abort',discard,{once:true})
    if(abort?.aborted)return discard()
    try{send(method,params,id)}catch{discard()}
   })
  }
  async function observeIdle(){
   if(proofStarted)return
   proofStarted=true
   try{
    const result=await require('./owner-quota-idle-29').readIdleQuota29({scope:ownerScope,session:ownerSession,request:proofRpc,
     // The original legacy request on the same initialized child, only when
     // the optional strict read has not sent the shared rate-limit request.
     legacyRead:()=>proofRpc(ownerSession,'account/rateLimits/read',{},signal),
     onLegacyRaw:raw=>{legacyRaw=raw;legacyReadCompleted=true}})
    if(ended)return
    if(result.view&&result.ownerProof&&ownerScope())try{ownerQuota.publish(result.view,result.ownerProof)}catch{}
    finish(windowsOf(result.raw?.rateLimits))
   }catch{if(!ended){if(legacyReadCompleted&&!signal.aborted)finish(windowsOf(legacyRaw?.rateLimits));else cancel()}}
  }
  async function observeExecution(){
   if(proofStarted)return
   proofStarted=true
   try{
    const proof=await require('./owner-execution-proof-29').readExecutionProof29({scope:ownerScope,session:ownerSession,request:proofRpc,signal,timeoutMs:10000})
    if(!ended&&ownerScope())finish(proof);else cancel()
   }catch{cancel()}
  }
  createInterface({input:child.stdout}).on('line',line=>{
   if(ended)return
   let m
   try{m=JSON.parse(line)}catch{return}
   if((optional||execution)&&m?.method&&(m.method==='account/updated'||m.method==='account/login/completed'||m.id!==undefined)){
    proofInvalid=true
    if(execution)return cancel()
   }
   // Ignore late optional replies after their short deadline; an optional
   // proof error never enters the legacy generic error handler.
   if((optional||execution)&&Number.isInteger(m?.id)&&m.id>100){
    const p=proofPending.get(m.id)
    if(p){proofPending.delete(m.id);if(m.error||!Object.hasOwn(m,'result'))p.reject(Error('Quota RPC failed'));else p.resolve(m.result)}
    return
   }
   if(m?.error)return cancel()
   if(m?.id===1){send('initialized',{});if(execution){if(!ownerScope())return cancel();observeExecution()}else if(optional){if(!ownerScope())return cancel();observeIdle()}else send(models==='schedule'?'account/read':models?'model/list':'account/rateLimits/read',models==='schedule'?{refreshToken:false}:{},2)}
   if(m?.id===2){
    if(models==='schedule'){
     schedulerAccount=m.result?.account
     if(schedulerAccount?.type!=='chatgpt'||typeof schedulerAccount.email!=='string')return cancel()
     if(probe){send('thread/read',{threadId:probe.threadId,includeTurns:true},4);return}
     send('account/rateLimits/read',{},3);return
    }
    if(models){
     const rows=m.result?.data
     if(!Array.isArray(rows))return cancel()
     allModels.push(...rows.filter(x=>!x.hidden&&typeof x.model==='string').map(x=>({model:x.model,name:x.displayName||x.model,efforts:Array.isArray(x.supportedReasoningEfforts)?x.supportedReasoningEfforts.map(e=>e?.reasoningEffort).filter(e=>agents.efforts.includes(e)):[],defaultEffort:agents.efforts.includes(x.defaultReasoningEffort)?x.defaultReasoningEffort:''})))
     const cursor=m.result?.nextCursor
     if(typeof cursor==='string'&&cursor&&!seenCursors.has(cursor)&&seenCursors.size<30){seenCursors.add(cursor);send('model/list',{cursor},2);return}
     finish([...new Map(allModels.map(x=>[x.model,x])).values()])
    }else finish(windowsOf(m.result?.rateLimits))
   }
   if(m?.id===4&&probe){
    const t=m.result?.thread, turns=t?.turns
    if(t?.id!==probe.threadId||typeof t.cwd!=='string'||(()=>{try{return path.relative(fs.realpathSync.native(probe.root),fs.realpathSync.native(t.cwd))!==''}catch{return true}})()||!Array.isArray(turns))return cancel()
    const hit=turns.filter(x=>x.id===probe.providerTurnId)
    if(hit.length!==1||turns.at(-1)?.id!==probe.providerTurnId)return cancel()
    const status={completed:'completed',interrupted:'cancelled',failed:'failed',inProgress:'running'}[hit[0].status]
    if(!status)return cancel()
    const identity=require('./scheduled').snapshotOf(schedulerAccount,[],Date.now(),false)?.identity
    if(!identity||identity!==probe.accountIdentity)return cancel()
    remoteProof={verified:true,threadId:t.id,turnId:hit[0].id,status}
    send('account/read',{refreshToken:false},5);return
   }
   if(m?.id===5&&probe){
    const identity=require('./scheduled').snapshotOf(m.result?.account,[],Date.now(),false)?.identity
    if(identity!==probe.accountIdentity||!remoteProof)return cancel()
    finish(remoteProof);return
   }
   if(m?.id===3&&models==='schedule'){
    const snapshot=m.result?.rateLimits
    if(!snapshot)return cancel()
    const rows=windowsOf(snapshot).map(r=>({...r,durationMins:snapshot[r.kind]?.windowDurationMins}))
    const verified=require('./scheduled').snapshotOf(schedulerAccount,rows,Date.now(),require('./provider-quota').codexSnapshot(snapshot)?.blocked===true)
    schedulerAccount=null
    if(!verified)return cancel()
    finish(verified)
   }
  })
  if(ownerExecution!==null&&!execution)return cancel()
  send('initialize',{clientInfo:{name:'nestdesk',title:'NestDesk',version:'1.8.7'}},1)
 })
}
// The renderer cannot request this operation directly; workspace supplies the
// current guarded project/chat binding. No account output or CLI path returned.
function capabilityFileStamp(home,name,required){
 const file=path.join(home,name),s=fs.lstatSync(file,{bigint:true,throwIfNoEntry:false})
 if(!s){if(required)throw Error('Аккаунт не подтверждён.');return 'absent'}
 if(!s.isFile()||s.nlink!==1n||path.relative(fs.realpathSync.native(file),file)!=='')throw Error('Хранилище Runtime изменилось.')
 return [s.dev,s.ino,s.size,s.mtimeNs,s.ctimeNs].join('/')
}
async function capabilityProbe(base,env,{root,execute,launch,signal,isAuthorized,args,currentEnv}){
 const cap=require('./runtime-capabilities')
 let version=null
 const unavailable=()=>cap.unknown({runtimeVersion:version,reason:'CLI, исходный контекст или аккаунт не подтверждены.'})
 try{
  if(typeof args.stillBound!=='function'||!cap.validModel(args.model)||!path.isAbsolute(args.root)||args.threadId!==null&&!cap.validThread(args.threadId)||!args.stillBound()||!isAuthorized())return unavailable()
  const row=await runtime.resolve(base,env,{root,execute,signal})
  signal.throwIfAborted();version=row.version
  const home=row.env.CODEX_HOME,auth=capabilityFileStamp(home,'auth.json',true),config=capabilityFileStamp(home,'config.toml',false)
  const stillBound=()=>{try{return !signal.aborted&&isAuthorized()&&args.stillBound()&&currentEnv().HTTPS_PROXY===env.HTTPS_PROXY&&runtime.checked(row)===row.bin&&capabilityFileStamp(home,'auth.json',true)===auth&&capabilityFileStamp(home,'config.toml',false)===config}catch{return false}}
  if(!stillBound())return unavailable()
  const child=launch(runtime.checked(row),[...fileStore,'app-server','--listen','stdio://'],{cwd:base,env:row.env,windowsHide:true,shell:false})
  const result=await cap.probeAppServer({child,signal,home,root:args.root,threadId:args.threadId,selectedModel:args.model,runtimeVersion:row.version,stillBound})
  return stillBound()?result:unavailable()
 }catch{return unavailable()}
}
const OWNER_QUOTA_29=Symbol('owner-quota-29'),OWNER_EXECUTION_29=Symbol('owner-execution-29')
function controller({base,root=base,prepareLogin,env,inform,isAuthorized,download,execute=run,launch=spawn}){
 let active,pending,opening=false,activeKind='',activeDone=null,modelsCache=[],modelsProxy='',modelsUntil=0
 const stop=()=>active?.abort()
 async function cancelLimits(){if(activeKind==='codex:limits'&&active){const done=activeDone;active.abort();await done}}
 async function handle(op,a){
  if(op==='codex:cancel'){stop();return}
  if(op==='codex:status')return status(base,env(),{root,execute})
  if(op==='codex:copy'||op==='codex:reopen'){
   if(!pending||active?.signal.aborted||!isAuthorized())throw Error('Сначала начните вход в Codex')
   if(op==='codex:copy'){
    require('electron').clipboard.writeText(pending.address)
    return true
   }
   return pending.show()
  }
  if(active)throw Error('Дождитесь завершения операции Codex')
  const ctrl=active=new AbortController(),signal=ctrl.signal
  activeKind=op;let resolveActive;activeDone=new Promise(r=>resolveActive=r)
  const notify=data=>{if(!signal.aborted&&isAuthorized())inform({kind:'codex',...data})}
  const timer=setTimeout(stop,720000)
  try{
   if(op==='codex:capabilities')return await capabilityProbe(base,env(),{root,execute,launch,signal,isAuthorized,args:a,currentEnv:env})
   if(op==='codex:recovery-probe'){
    return await query(base,env(),'schedule',signal,24000,a,root)
   }
   if(op==='codex:limits'&&a?.[OWNER_EXECUTION_29]){
    const cap=a[OWNER_EXECUTION_29]
    if(!isAuthorized()||typeof cap.scope!=='function'||!cap.scope())throw Error('Owner proof unavailable')
    return await query(base,env(),false,signal,12000,null,root,null,cap)
   }
   if(op==='codex:limits'||op==='codex:models'||op==='codex:schedule-snapshot'){
    if(op==='codex:models'){modelsCache=[];modelsProxy='';modelsUntil=0}
    const e=env(),rows=await query(base,e,op==='codex:schedule-snapshot'?'schedule':op==='codex:models',signal,a?.taskMeter===true&&['codex:limits','codex:schedule-snapshot'].includes(op)?6000:24000,null,root,op==='codex:limits'?a?.[OWNER_QUOTA_29]:null)
    if(op==='codex:models'){modelsCache=rows;modelsProxy=e.HTTPS_PROXY;modelsUntil=Date.now()+600000}
    return rows
   }
   if(['codex:login','codex:logout'].includes(op)){modelsCache=[];modelsProxy='';modelsUntil=0}
   if(op==='codex:install'){
    try{await install(base,signal,percent=>notify({percent}),download,{root,env:env(),execute})}
    catch(e){throw signal.aborted?Error('Установка отменена'):runtime.failure(e,'install')}
   }else if(op==='codex:logout'){
    // Explicit, app-scoped CODEX_HOME, never the system ~/.codex.
    const row=await runtime.resolve(base,env(),{root,signal,execute})
    try{await execute(runtime.checked(row),[...fileStore,'logout'],{cwd:base,env:row.env,windowsHide:true,shell:false,timeout:12000,signal})}
    catch(e){throw runtime.failure(e,'logout')}
   }else if(op==='codex:login'){
    const row=await runtime.resolve(base,env(),{root,signal,execute}),childEnv=row.env
    const showLogin=await prepareLogin()
    const check=()=>{signal.throwIfAborted();if(!isAuthorized()||env().HTTPS_PROXY!==childEnv.HTTPS_PROXY||environment(base,{}).CODEX_HOME!==childEnv.CODEX_HOME)throw Error('Сеанс изменился')}
    check()
    await login({bin:runtime.checked(row),cwd:base,env:childEnv,device:a.device===true,signal,launch,
     open:async address=>{
      check()
      const show=async()=>{
       if(opening)return false
       check()
       opening=true
       try{
        notify({tab:'opening'})
        await showLogin(address,'codex',signal)
        if(active===ctrl)notify({tab:'opened'})
        return true
       }catch{
        if(active===ctrl)notify({tab:'manual'})
        return false
       }finally{if(active===ctrl)opening=false}
      }
      pending={address,show}
      await show()
     },
     progress:code=>notify({code})})
   }else throw Error('Нет такой операции Codex')
   signal.throwIfAborted()
   const result=await status(base,env(),{root,execute,signal})
   if(op==='codex:install'&&!result.installed)throw Error(result.message)
   if(op==='codex:logout'&&(result.signed||result.reason))throw new CliError('logout')
   return result
  }finally{clearTimeout(timer);active=null;pending=null;opening=false;activeKind='';activeDone=null;resolveActive()}
 }
 function selection(model,effort){
  if(!model){if(effort)throw Error('Для выбора глубины сначала выберите модель Codex');return {model:'',effort:''}}
  if(modelsProxy!==env().HTTPS_PROXY||Date.now()>modelsUntil)throw Error('Обновите список моделей Codex')
  const row=modelsCache.find(x=>x.model===model)
  if(!row||effort&&!row.efforts.includes(effort))throw Error('Выберите доступную модель и уровень рассуждения')
  return {model,effort}
 }
 return {handle,readOwnerQuota:capability=>handle('codex:limits',{taskMeter:true,[OWNER_QUOTA_29]:capability}),readOwnerExecutionProof:capability=>{if(!capability||typeof capability.scope!=='function'||!isAuthorized())throw Error('Owner proof unavailable');return handle('codex:limits',{[OWNER_EXECUTION_29]:capability})},stop,cancelLimits,selection,stale:()=>modelsProxy!==env().HTTPS_PROXY||Date.now()>modelsUntil,busy:()=>!!active}
}
module.exports={windowsOf,install,login,status,environment,binary,controller,queryOnChild}
