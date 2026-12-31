'use strict'
// 1.8.6 draft. Callbacks read/write an encrypted, profile-local transaction.
// No network or provider launch exists here without a trusted injected adapter.
const crypto=require('node:crypto')
const MAX_ROWS=100,MAX_STEPS=150,MAX_ATTEMPTS=24
const TERMINAL=new Set(['completed','cancelled','error'])
const INFLIGHT=new Set(['dispatching','running','awaiting-approval','provider-finished','continuation-claimed'])
const RESUMABLE=new Set(['waiting-quota','uncertain','not-started','review-required'])
const STEP_KINDS=new Set(['reading','editing','checking','tool','approval','responding','checkpoint','result'])
const providerIds=/^[A-Za-z0-9._:-]{1,256}$/
const hash=/^[a-f0-9]{64}$/i
const finite=(v,min=0)=>Number.isFinite(v)&&v>=min
const clone=v=>JSON.parse(JSON.stringify(v))
const fail=(code,message)=>Object.assign(Error(message),{code})
const expect=(v,code,msg)=>{if(!v)throw fail(code,msg)}
const text=(v,max,label,empty=false)=>{expect(typeof v==='string'&&v.length<=max&&!v.includes('\0')&&(empty||v.trim()),'field','Некорректное поле: '+label);return v}
const id=(v,label)=>text(v,256,label)
const pId=(v,label)=>{expect(typeof v==='string'&&providerIds.test(v),'id','Некорректный ID '+label);return v}
const sha=(v,label)=>{expect(typeof v==='string'&&hash.test(v),'hash','Нет контрольной суммы '+label);return v.toLowerCase()}
const pathRef=v=>typeof v==='string'&&v.length>0&&v.length<=2048&&!/^[\\/]|[:\0\r\n]/.test(v)&&v.split(/[\\/]/).every(x=>x&&x!=='.'&&x!=='..')
function scopeOf(v){
 expect(v&&typeof v==='object','scope','Контекст задачи недоступен.')
 expect(['codex','claude','light'].includes(v.provider),'provider','Неизвестный провайдер.')
 expect(['read','write'].includes(v.access),'access','Неизвестные права задачи.')
 return {profile:id(v.profile,'profile'),projectId:id(v.projectId,'project'),root:text(v.root,4096,'root'),chatId:id(v.chatId,'chat'),
  workMode:text(v.workMode||'code',64,'mode'),provider:v.provider,agent:text(v.agent,128,'agent'),
  model:text(v.model||'',128,'model',true),effort:text(v.effort||'',64,'effort',true),access:v.access,
  economy:v.economy===true,skipWorkspaceContext:v.skipWorkspaceContext===true}
}
function sameScope(a,b){try{const x=scopeOf(b);return Object.keys(x).every(k=>x[k]===a[k])}catch{return false}}
function checkpoint(v){
 if(v==null)return null
 expect(v&&typeof v==='object'&&typeof v.key==='string'&&/^[a-f0-9-]{36}$/i.test(v.key),'checkpoint','Недействительная контрольная точка.')
 return {key:v.key,partial:v.partial===true,count:Math.max(0,Math.min(3500,Number(v.count)||0)),createdAt:finite(v.createdAt,1)?v.createdAt:0}
}
function quotaOf(v,identity){
 expect(v?.kind==='provider-limit'&&v.verified===true&&v.terminal===true&&v.windowMins===300&&finite(v.resetAt,1),'quota','Провайдер не подтвердил терминальное исчерпание 5-часового лимита.')
 expect(identity&&v.identity===identity,'account','Аккаунт лимита не совпадает с исходным.')
 return {windowMins:300,resetAt:v.resetAt,identity}
}
function snapshotReady(s,quota,identity,now){
 if(!s||s.identity!==identity||!finite(s.checkedAt,1)||Math.abs(now-s.checkedAt)>120000||s.blocked!==false)return false
 if(!quota)return true
 const five=Array.isArray(s.rows)?s.rows.find(r=>r?.durationMins===300):null
 return !!five&&finite(five.until,1)&&five.until>quota.resetAt&&five.until>now&&finite(five.percent)&&five.percent<100
}
function remoteState(v,row){
 if(!v||v.verified!==true||v.threadId!==row.threadId||v.turnId!==row.providerTurnId)return 'unknown'
 return ['running','completed','failed','cancelled'].includes(v.status)?v.status:'unknown'
}
function tailMatches(row,ch,{allowClaim=false}={}){
 if(!Array.isArray(ch?.messages)||!Number.isInteger(row?.messageIndex)||row.messageIndex<0||ch.messages[row.messageIndex]?.role!=='user')return false
 const latest=row.lastContinuation
 if(!latest){
  const firstClaim=allowClaim&&row.status==='continuation-claimed'&&typeof row.claim==='string'&&row.claim&&row.attempts?.length===1&&row.attempts[0]?.id===row.claim
  return Array.isArray(row.attempts)&&(row.attempts.length===0||!!firstClaim)&&ch.messages.length===row.messageIndex+2
 }
 if(!Number.isInteger(latest.assistantMessageIndex)||latest.assistantMessageIndex<=row.messageIndex+1||ch.messages.length!==latest.assistantMessageIndex+1)return false
 const m=ch.messages[latest.assistantMessageIndex]
 return !!m&&m.role==='assistant'&&typeof m.text==='string'&&typeof latest.localTurnId==='string'&&m.turnId===latest.localTurnId&&crypto.createHash('sha256').update(m.text).digest('hex')===latest.resultHash
}
// The trusted eligibility stamp comes from the main-process assessment, never
// renderer input. Keep it with the durable claim and recheck at each transport boundary.
function claimEligibilityMatches(row,resumed,scope){
 const stamp=resumed?.eligibilityStamp,attempt=row?.attempts?.at(-1)
 return typeof stamp==='string'&&stamp.length>0&&scope?.ok===true&&scope.stamp===stamp&&row?.claim===resumed.attemptId&&attempt?.id===row.claim&&attempt.eligibilityStamp===stamp
}
function publicRow(x){
 const {accountIdentity,threadId,providerTurnId,quota,claim,attempts,lastContinuation,...safe}=x
 return {...clone(safe),hasThread:!!threadId,hasProviderTurn:!!providerTurnId,quotaResetAt:quota?.resetAt||0,attemptCount:attempts.length}
}
function createRecovery({read,write,profile,eligible,snapshot,inspectRemote,dispatch,emit=()=>{},now=Date.now,uuid=crypto.randomUUID}){
 expect(typeof read==='function'&&typeof write==='function'&&typeof eligible==='function','storage','Хранилище восстановления недоступно.')
 const activeChecks=new Set()
 const rows=()=>{const r=read();expect(Array.isArray(r),'storage','Повреждён журнал восстановления.');return r}
 const find=key=>{const x=rows().find(r=>r.profile===profile&&r.id===key);expect(x,'missing','Задача восстановления не найдена.');return x}
 const list=()=>rows().filter(x=>x.profile===profile).map(publicRow)
 function persist(rowsV){write(rowsV);emit({kind:'recovery:change'})}
 function update(row,patch){const current=find(row.id);expect(current.revision===row.revision,'stale','Состояние задачи уже изменилось.');const next={...current,...patch,revision:uuid(),updatedAt:now()};persist(rows().map(x=>x.id===row.id&&x.profile===profile?next:x));return next}
 function prepare(v){
  const scope=scopeOf(v)
  expect(scope.profile===profile,'scope','Другой рабочий профиль.')
  const all=rows(),own=all.filter(x=>x.profile===profile),terminal=own.filter(x=>TERMINAL.has(x.status)||x.status==='abandoned').sort((a,b)=>a.updatedAt-b.updatedAt),drop=new Set(terminal.slice(0,Math.max(0,own.length-MAX_ROWS+1)).map(x=>x.id)),retained=all.filter(x=>x.profile!==profile||!drop.has(x.id))
  expect(retained.filter(x=>x.profile===profile).length<MAX_ROWS,'capacity','Журнал заполнен; очистите завершённые записи.')
  expect(!rows().some(x=>x.profile===profile&&x.chatId===scope.chatId&&!TERMINAL.has(x.status)&&x.status!=='abandoned'),'busy','Сначала проверьте незавершённую задачу этого чата.')
  expect(Number.isInteger(v.messageIndex)&&v.messageIndex>=0,'context','Точное исходное сообщение не найдено.')
  const row={...scope,id:uuid(),turnId:id(v.turnId,'turn'),label:text(v.label||'Задача агента',160,'label'),
   messageIndex:v.messageIndex,promptHash:sha(v.promptHash,'prompt'),accountIdentity:v.accountIdentity?sha(v.accountIdentity,'account'):null,
   threadId:v.threadId?pId(v.threadId,'thread'):null,providerTurnId:null,scheduledId:v.scheduledId?id(v.scheduledId,'schedule'):null,
   scopeStamp:v.scopeStamp?sha(v.scopeStamp,'scope'):null,checkpointBefore:checkpoint(v.checkpointBefore),checkpointAfter:null,status:'prepared',steps:[],attempts:[],uncertainEffects:false,
   createdAt:now(),updatedAt:now(),revision:uuid(),claim:null,message:'Задача сохранена до отправки.'}
  persist([...retained,row]);return publicRow(row)
 }
 function beforeDispatch(key){
  const row=find(key);expect(row.status==='prepared','state','Запуск уже отмечен.')
  return publicRow(update(row,{status:'dispatching',message:'Отправка началась; при сбое исход необходимо проверить.'}))
 }
 function session(key,threadId){
  const row=find(key);expect(INFLIGHT.has(row.status),'state','Сессия не относится к активному запуску.')
  const thread=pId(threadId,'thread')
  expect(!row.threadId||row.threadId===thread,'thread','Провайдер вернул другой контекст.')
  return publicRow(update(row,{threadId:thread,status:'running',message:'Провайдер подтвердил исходный поток.'}))
 }
 function providerTurn(key,turnId){
  const row=find(key);expect(row.status==='running'||row.status==='awaiting-approval','state','Нет активной подтверждённой сессии.')
  const turn=pId(turnId,'turn')
  expect(!row.providerTurnId||row.providerTurnId===turn,'turn','Провайдер вернул другой turn.')
  return publicRow(update(row,{providerTurnId:turn}))
 }
 function step(key,v){
  const row=find(key);if(!INFLIGHT.has(row.status))return publicRow(row)
  expect(STEP_KINDS.has(v?.kind),'step','Неизвестное состояние шага.')
  const ev={kind:v.kind,at:now(),confirmed:v.confirmed===true}
  if(v.file!==undefined){expect(pathRef(v.file),'path','Неверный относительный путь.');ev.file=v.file}
  if(v.hash!==undefined)ev.hash=sha(v.hash,'file')
  // Only typed step metadata, never raw command, tool arguments, tokens, or secret.
  const prev=row.steps.at(-1),duplicate=prev&&prev.kind===ev.kind&&prev.file===ev.file&&prev.hash===ev.hash&&prev.confirmed===ev.confirmed&&ev.at-prev.at<2000
  if(duplicate&&(!v.externalEffect||row.uncertainEffects))return publicRow(row)
  return publicRow(update(row,{status:v.kind==='approval'?'awaiting-approval':'running',steps:[...row.steps,ev].slice(-MAX_STEPS),uncertainEffects:row.uncertainEffects||v.externalEffect===true}))
 }
 function observeQuota(key,rows){
  const row=find(key);if(!INFLIGHT.has(row.status)||!row.accountIdentity)return publicRow(row)
  const points=require('./parachute').preLimit(row.parachutePoints,rows,now())
  if(points===row.parachutePoints||!points)return publicRow(row)
  return publicRow(update(row,{parachutePoints:points}))
 }
 function interruptedByQuota(key,evidence){
  const row=find(key);expect(INFLIGHT.has(row.status),'state','Запуск не активен.')
  const quota=quotaOf(evidence,row.accountIdentity)
  return publicRow(update(row,{status:'waiting-quota',quota,message:'Подтверждён лимит провайдера. Продолжение только после новой проверки и согласия.'}))
 }
 function providerFinished(key,v){
  const row=find(key);expect(INFLIGHT.has(row.status),'state','Запуск не активен.')
  if(v?.terminal===true&&v.status==='completed'&&v.threadId===row.threadId&&v.turnId===row.providerTurnId)
   return publicRow(update(row,{status:'provider-finished',message:'Провайдер завершил turn; сохраняются результат и контрольная точка.'}))
  if(v?.terminal===true&&['failed','cancelled'].includes(v.status)&&v.threadId===row.threadId&&v.turnId===row.providerTurnId)
   return publicRow(update(row,{status:v.status==='cancelled'?'cancelled':'review-required',message:'Провайдер подтвердил завершение без успешного результата.'}))
  return publicRow(update(row,{status:'uncertain',message:'Точный итог запроса не подтверждён. Не повторяйте автоматически.'}))
 }
 function finish(key,v){
  const row=find(key);expect(row.status==='provider-finished','state','Нет подтверждённого успешного результата.')
  expect(Number.isInteger(v?.assistantMessageIndex)&&v.assistantMessageIndex===row.messageIndex+1,'context','Результат не привязан к исходному сообщению.')
  return publicRow(update(row,{status:'completed',assistantMessageIndex:v.assistantMessageIndex,resultHash:sha(v.resultHash,'result'),checkpointAfter:checkpoint(v.checkpointAfter),claim:null,message:'Результат и доступная контрольная точка сохранены.'}))
 }
 function recover(){
  let changed=false
  const next=rows().map(x=>{
   if(x.profile!==profile)return x
   if(x.status==='prepared'){changed=true;return {...x,status:'not-started',revision:uuid(),updatedAt:now(),message:'Сохранено, но отправка не была отмечена. Требуется явное решение пользователя.'}}
   if(INFLIGHT.has(x.status)){changed=true;return {...x,status:'uncertain',revision:uuid(),updatedAt:now(),message:'Программа закрылась при незавершённой операции. Исход требуется проверить. Автоповтора нет.'}}
   return x
  })
  if(changed)persist(next)
  return list()
 }
 function eligibility(row){
  const c=eligible({...row})
  if(!c||c.ok!==true||!sameScope(row,c.scope)||c.promptHash!==row.promptHash||c.messageIndex!==row.messageIndex)return {ok:false,reason:c?.message||'Проект, чат, режим, права, модель или исходное сообщение изменились.'}
  if(c.busy)return {ok:false,reason:'В исходном чате или папке выполняется другая задача.'}
  if(row.scheduledId&&(!c.schedule||c.schedule.id!==row.scheduledId||!['uncertain','error','cancelled'].includes(c.schedule.status)))return {ok:false,reason:'Исходное запланированное сообщение ещё активно или уже завершено. Повтор запрещён.'}
  return {ok:true,stamp:c.stamp}
 }
 function continuationPrompt(row){return ['Продолжи незавершённое исходное поручение из этого же диалога, с сохранённым контекстом.',
  'Не повторяй прежние команды, публикации, отправки, платежи или другие внешние действия. Сначала проверь текущие файлы, сохранённый результат и видимые шаги.',
  'Если исход какого-либо действия неизвестен, остановись и запроси подтверждение. Работай только с недостающими шагами в исходном проекте.',
  'Идентификатор записи восстановления: '+row.id].join('\n')}
 async function assess(key){
  const row=find(key)
  if(!RESUMABLE.has(row.status))return {ready:false,reason:'Нет незавершённой задачи для продолжения.',row:publicRow(row)}
  if(row.claim)return {ready:false,reason:'Предыдущее продолжение могло быть отправлено. Требуется ручная сверка нового turn; повтор запрещён.',manualInspect:true,row:publicRow(row)}
  const c=eligibility(row);if(!c.ok)return {ready:false,reason:c.reason,row:publicRow(row)}
  if(row.status==='not-started')return {ready:false,reason:'Отправка не была отмечена. Можно вручную подготовить новый запрос; автоповтора нет.',manualInspect:true,row:publicRow(row)}
  if(!row.accountIdentity||!row.threadId||!row.providerTurnId||typeof inspectRemote!=='function'||typeof snapshot!=='function')
   return {ready:false,reason:'Не подтверждён исходный аккаунт или удалённый разговор. Доступна только явная проверка текущих результатов.',manualInspect:true,row:publicRow(row)}
  let s,remote
  try{s=await snapshot(row);if(!snapshotReady(s,row.quota,row.accountIdentity,now()))return {ready:false,reason:row.quota?'Восстановление исходного 5-часового окна ещё не подтверждено.':'Нет свежего подтверждения исходного аккаунта и доступного лимита.',row:publicRow(row)};remote=await inspectRemote(row)}
  catch{return {ready:false,reason:'Не удалось безопасно проверить исходный разговор и лимит.',row:publicRow(row)}}
  const live=find(key),again=eligibility(live)
  if(live.revision!==row.revision||!again.ok||again.stamp!==c.stamp)return {ready:false,reason:'Контекст изменился во время проверки.',row:publicRow(live)}
  const remoteStatus=remoteState(remote,row)
  if(remoteStatus==='running')return {ready:false,reason:'Исходный turn ещё выполняется у провайдера. Повтор запрещён.',row:publicRow(row)}
  if(remoteStatus==='completed')return {ready:false,reason:'Исходный turn уже завершён у провайдера. Проверьте и импортируйте результат, не отправляя повтор.',remoteCompleted:true,row:publicRow(row)}
  if(!['failed','cancelled'].includes(remoteStatus))return {ready:false,reason:'Исходный результат неясен; не повторяем внешние действия. Требуется ручная проверка.',manualInspect:true,row:publicRow(row)}
  if(!row.quota)return {ready:false,reason:'Исход остановки не является подтверждённым исчерпанием лимита. Нужна ручная проверка перед новым запросом.',manualInspect:true,row:publicRow(row)}
  return {ready:true,reason:'Аккаунт, исходный turn и обновление окна подтверждены. Будет новый turn в том же проверенном thread, а не повтор исходного промпта.',requiresReview:!!(row.uncertainEffects||row.checkpointBefore?.partial||row.access==='write'&&!row.checkpointBefore),row:publicRow(row),scopeStamp:c.stamp}
 }
 async function continueTask(v){
  expect(v?.consent===true,'consent','Продолжение требует отдельного подтверждения.')
  const key=id(v.id,'recovery')
  expect(!activeChecks.has(key),'busy','Проверка или продолжение уже запущены.')
  activeChecks.add(key)
  try{
   const current=find(key);expect(v.revision===current.revision,'stale','Состояние изменилось. Откройте свежую карточку.')
   const ready=await assess(key);expect(ready.ready,'blocked',ready.reason)
   expect(!ready.requiresReview||v.reviewedExternal===true,'review','Проверьте уже выполненные изменения и возможные внешние эффекты.')
   const row=find(key),context=eligibility(row)
   expect(row.revision===current.revision&&context.ok&&typeof context.stamp==='string'&&context.stamp.length>0&&context.stamp===ready.scopeStamp,'stale','Контекст изменился перед продолжением.')
   expect(row.attempts.length<MAX_ATTEMPTS,'capacity','Достигнут предел записей продолжения; нужна ручная проверка.')
   // Durably claim BEFORE transport. A restart of this state is uncertain;
   // never repeat the same continuation when transport outcome is unknown.
   const attempt={id:uuid(),at:now(),originalTurnId:row.providerTurnId,eligibilityStamp:context.stamp},claim=attempt.id
   const claimed=update(row,{status:'continuation-claimed',claim,attempts:[...row.attempts,attempt],message:'Подтверждённое продолжение отмечено перед отправкой.'})
   let outcome
   try{outcome=await dispatch({...scopeOf(claimed),recoveryId:key,attemptId:claim,eligibilityStamp:attempt.eligibilityStamp,threadId:claimed.threadId,originalTurnId:claimed.providerTurnId,promptHash:claimed.promptHash,messageIndex:claimed.messageIndex,scheduledId:claimed.scheduledId,prompt:continuationPrompt(claimed)})}
   catch(e){const x=find(key);if(x.claim===claim)update(x,{status:'uncertain',message:'Выход/ошибка после отметки отправки. Проверяйте исход; автоповтор запрещён.'});throw fail('uncertain','Не удалось подтвердить итог продолжения. Не запускайте повтор автоматически.')}
   const x=find(key)
   expect(x.claim===claim,'stale','Продолжение уже обработано.')
   if(outcome?.threadId!==claimed.threadId||!providerIds.test(outcome?.turnId||'')||outcome.turnId===claimed.providerTurnId||outcome.terminal!==true){return publicRow(update(x,{status:'uncertain',message:'Провайдер не подтвердил новый turn в исходном разговоре. Требуется проверка.'}))}
   // A second interruption must bind the exact appended local assistant reply.
   // Legacy continuations without this proof are never eligible for a retry.
   const expectedAssistantIndex=(claimed.lastContinuation?.assistantMessageIndex??(claimed.messageIndex+1))+2
   const receipt=typeof outcome.localTurnId==='string'&&providerIds.test(outcome.localTurnId)&&outcome.localTurnId!==claimed.turnId&&outcome.localTurnId!==claimed.lastContinuation?.localTurnId&&hash.test(outcome.resultHash||'')&&outcome.assistantMessageIndex===expectedAssistantIndex?{localTurnId:outcome.localTurnId,assistantMessageIndex:outcome.assistantMessageIndex,resultHash:outcome.resultHash}:null
   if(outcome.status==='quota'){
    let quota;try{quota=quotaOf(outcome.quotaEvidence,x.accountIdentity)}catch{return publicRow(update(x,{status:'uncertain',message:'Не подтверждена причина остановки нового turn.'}))}
    if(!receipt)return publicRow(update(x,{status:'uncertain',providerTurnId:outcome.turnId,message:'Повторная остановка без подтверждённого локального результата; нужен ручной разбор.'}))
    return publicRow(update(x,{status:'waiting-quota',providerTurnId:outcome.turnId,quota,lastContinuation:receipt,claim:null,message:'Продолжение снова достигло подтверждённого лимита. Последний локальный ответ сохранён.'}))
   }
   if(outcome.status==='completed'&&receipt){
    return publicRow(update(x,{status:'completed',providerTurnId:outcome.turnId,assistantMessageIndex:outcome.assistantMessageIndex,resultHash:outcome.resultHash,lastContinuation:receipt,checkpointAfter:checkpoint(outcome.checkpointAfter),claim:null,message:'Продолжение завершено, подтверждён результат в исходном проекте.'}))
   }
   return publicRow(update(x,{status:'uncertain',providerTurnId:outcome.turnId,message:'Новый turn имеет подтверждённый ID, но полный локальный итог не подтверждён.'}))
  }finally{activeChecks.delete(key)}
 }
 function abandon(key,v){const row=find(key);expect(v?.consent===true&&v.revision===row.revision&&RESUMABLE.has(row.status),'consent','Нужно подтвердить закрытие записи.');return publicRow(update(row,{status:'abandoned',message:'Пользователь решил не продолжать эту запись. Файлы и история не удалены.'}))}
 function remove(key){const row=find(key);expect(TERMINAL.has(row.status)||row.status==='abandoned','active','Незавершённая запись не удаляется без явного решения.');persist(rows().filter(x=>x.id!==row.id||x.profile!==row.profile));return true}
 return {prepare,beforeDispatch,session,providerTurn,step,observeQuota,interruptedByQuota,providerFinished,finish,recover,list,assess,continueTask,abandon,remove}
}
module.exports={createRecovery,scopeOf,sameScope,snapshotReady,remoteState,pathRef,tailMatches,claimEligibilityMatches}
