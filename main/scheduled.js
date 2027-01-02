'use strict'
// Explicit, profile-local, at-most-once scheduled messages. No automatic account or project switching.
const crypto=require('node:crypto')
const WAIT=new Set(['planned','waiting-limit','waiting-network','waiting-context','waiting-busy'])
const ACTIVE=new Set([...WAIT,'paused'])
const MAX=100, POLL=60000, DAY=86400000, MAX_RECEIPTS=32
const requestId=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v)
const dueOf=r=>r.trigger==='quota'&&Number.isSafeInteger(r.resetAt)&&r.resetAt>0?r.resetAt+(Number.isInteger(r.offsetMinutes)?r.offsetMinutes:0)*60000:r.trigger==='quota'?NaN:r.dueAt
const windowKey=r=>['primary','secondary'].includes(r?.kind)&&Number.isInteger(r.durationMins)&&r.durationMins>0?r.kind+':'+r.durationMins:null
const clean=(v,n)=>typeof v==='string'?v.slice(0,n):''
function fiveHour(rows){
 return Array.isArray(rows)?rows.find(x=>x?.durationMins===300&&Number.isFinite(x.percent)&&x.percent>=0&&x.percent<=100&&Number.isFinite(x.until)&&x.until>0)||null:null
}
function snapshotOf(account,rows,now=Date.now(),blocked=false){
 if(account?.type!=='chatgpt'||typeof account.email!=='string'||!account.email.trim()||account.email.length>500)return null
 const identity=crypto.createHash('sha256').update('chatik-schedule-v1\0'+account.email.trim().toLowerCase()+'\0'+clean(account.workspaceName,200)).digest('hex')
 const valid=Array.isArray(rows)?rows.filter(x=>x&&Number.isFinite(x.percent)&&x.percent>=0&&x.percent<=100).map(x=>({kind:clean(x.kind,32),durationMins:Number(x.durationMins)||0,percent:x.percent,until:Number(x.until)||0})):null
 return valid?{identity,rows:valid,checkedAt:now,blocked:blocked===true}:null
}
// The outer scheduler and actual task entry use the same fail-closed proof.
// A successful initial check must not authorize dispatch after account/window changes.
function checkScheduleQuota(row,s,now=Date.now()){
 if(!s||typeof s.identity!=='string'||s.identity!==row.identity)return 'paused'
 if(typeof s.blocked!=='boolean'||!Number.isFinite(s.checkedAt)||Math.abs(now-s.checkedAt)>120000||!Array.isArray(s.rows)||!s.rows.length)return 'waiting-network'
 const current5=fiveHour(s.rows)
 if(row.trigger==='quota'&&(!current5||!Number.isSafeInteger(row.resetAt)||row.resetAt<=0||current5.until<=row.resetAt||current5.until<=now||current5.percent>=100))return 'waiting-limit'
 if(row.trigger==='quota'&&Array.isArray(row.requiredWindows)&&row.requiredWindows.some(k=>!s.rows.some(x=>windowKey(x)===k)))return 'waiting-network'
 if(s.blocked||s.rows.some(x=>!Number.isFinite(x.percent)||x.percent<0||x.percent>=100))return 'waiting-limit'
 return 'ready'
}
// Trusted local composer IPC boundary. The modern renderer sends a request
// receipt, offset and missed-time policy even for an ordinary timer. Never allow
// renderer-owned claims, profile overrides or Command Center strictReceipt.
async function handleComposerSchedule({scheduler,authorized,canMutate},op,v={}){
 if(typeof authorized!=='function'||authorized()!==true)throw Error('Расписание доступно только в локальном режиме Pro.')
 if(!v||typeof v!=='object'||Array.isArray(v))throw Error('Некорректный запрос расписания.')
 const only=keys=>Object.keys(v).every(k=>keys.includes(k))
 if(op==='scheduled:list'){
  if(!only([]))throw Error('Некорректный список расписания.')
  return scheduler.handle(op)
 }
 if(op==='scheduled:cancel'||op==='scheduled:delete'){
  if(!only(op==='scheduled:cancel'?['id','revision']:['id'])||typeof v.id!=='string'||!v.id)throw Error('Некорректная запись расписания.')
  const row=scheduler.list().find(row=>row.id===v.id)
  if(op==='scheduled:cancel'&&(row?.strictReceipt===true||row?.receiptRequired===true)&&v.revision!==row.revision)throw Error('Расписание изменилось. Обновите список.')
  return scheduler.handle(op,v)
 }
 if(op!=='scheduled:create'&&op!=='scheduled:edit')throw Error('Неизвестная команда расписания.')
 if(typeof canMutate!=='function'||canMutate()!==true)throw Error('Для планирования нужен вход в локальный Codex текущего профиля.')
 const keys=['id','revision','root','projectId','chatId','agent','model','effort','access','prompt','trigger','dueAt','offsetMinutes','missedPolicy','requestId','receiptRequired','economy','skipWorkspaceContext','consent']
 if(!only(keys)||v.consent!==true)throw Error('Проверьте поля и подтвердите автоматическую отправку.')
 // Existing legacy timer/quota calls without newer fields remain valid.
 // New composer operations require a durable request ID; the main process
 // pins receiptRequired, even if a compromised renderer asks for false.
 const modern=v.requestId!==undefined||v.trigger==='queue'||v.offsetMinutes!==undefined||v.missedPolicy!==undefined||v.receiptRequired!==undefined
 if(modern&&(!requestId(v.requestId)||v.receiptRequired===false))throw Error('Не удалось подтвердить ID запроса расписания. Проверьте список.')
 if(v.trigger==='timer'&&!Number.isSafeInteger(v.dueAt))throw Error('Выберите будущую дату и время.')
 if(v.offsetMinutes!==undefined&&(!Number.isInteger(v.offsetMinutes)||v.offsetMinutes<0||v.offsetMinutes>180||v.trigger!=='quota'&&v.offsetMinutes!==0))throw Error('Смещение от сброса: 0–180 минут.')
 if(op==='scheduled:create'){
  if(v.id!==undefined||v.revision!==undefined)throw Error('Некорректная новая запись расписания.')
 }else{
  const old=scheduler.list().find(row=>row.id===v.id)
  if(!old||old.strictReceipt===true)throw Error('Редактирование записи недоступно; проверьте список в Командном центре.')
  if((modern||old.receiptRequired===true)&&(!requestId(v.requestId)||typeof v.revision!=='string'||!v.revision))throw Error('Обновите ревизию и ID запроса расписания.')
  if(['root','projectId','chatId','agent','model','effort','access'].some(k=>v[k]!==old[k]))throw Error('Исходный чат, модель или права изменены. Создайте новое расписание.')
 }
 return scheduler.handle(op,{...v,...(modern?{receiptRequired:true}:{})})
}
function createScheduler({read,write,profile,eligible,snapshot,createSnapshot,deliver,emit=()=>{},now=Date.now,id=crypto.randomUUID}){
 let busy=false,fetchedAt=-Infinity,epoch=0
 const rows=()=>{const value=read();if(!Array.isArray(value))throw Error('Хранилище расписания недоступно.');return value}
 const visible=r=>{const {identity,requestReceipts,...safe}=r;return safe}
 const list=()=>rows().filter(r=>r.profile===profile).map(visible)
 function persist(next){write(next);emit({kind:'scheduled:change'})}
 function update(row,patch){const next=rows().map(x=>x.id===row.id&&x.profile===profile?{...x,...patch,updatedAt:now()}:x);persist(next);return next.find(x=>x.id===row.id&&x.profile===profile)}
 function state(row,status,message){if(row.status!==status||row.message!==message)update(row,{status,message})}
 function recover(){let changed=false;const next=rows().map(x=>{
  if(x.profile===profile&&x.status==='starting'){changed=true;return {...x,status:'uncertain',message:'Приложение было закрыто во время запуска. Проверьте чат. Автоповтора нет.',updatedAt:now()}}
  if(x.profile===profile&&WAIT.has(x.status)&&x.missedPolicy==='pause'&&Number.isFinite(dueOf(x))&&now()>=dueOf(x)){changed=true;return {...x,status:'paused',message:'Время запуска прошло, пока приложение было закрыто. Подтвердите новое расписание вручную.',updatedAt:now()}}
  return x
 });if(changed)persist(next)}
 function pauseAll(reason='Режим или аккаунт изменился. Возобновите вручную.'){
  epoch++;const old=rows(),next=old.map(x=>x.profile===profile&&WAIT.has(x.status)?{...x,status:'paused',message:reason,updatedAt:now()}:x)
  if(next.some((x,i)=>x!==old[i]))persist(next)
 }
 async function checkedSnapshot(draft=null){
  const s=draft&&typeof createSnapshot==='function'?await createSnapshot(draft):await snapshot()
  const bindingOnly=!!draft&&draft.trigger!=='quota'&&s?.bindingOnly===true
  if(!s||typeof s.identity!=='string'||!/^[a-f0-9]{64}$/.test(s.identity)||!Array.isArray(s.rows)||typeof s.blocked!=='boolean'||!Number.isFinite(s.checkedAt)||s.checkedAt>now()+120000||!bindingOnly&&Math.abs(now()-s.checkedAt)>120000)throw Error('Провайдер не подтвердил текущий аккаунт и квоту.')
  // Cached identity is only permission binding at creation. Actual due launch always gets a fresh live snapshot.
  return s
 }
 function validDraft(v,{replay=false}={}){
  if(v?.consent!==true)throw Error('Подтвердите автоматическую отправку этого промпта.')
  const prompt=typeof v.prompt==='string'?v.prompt.trim():''
  if(!prompt||prompt.length>100000)throw Error('Промпт должен содержать 1–100 000 символов.')
  const root=clean(v.root,4096),projectId=clean(v.projectId,256),chatId=clean(v.chatId,256),agent=clean(v.agent,128),model=clean(v.model,128),effort=clean(v.effort,64)
  if(!root||!projectId||!chatId||!agent||!model||!effort||!['read','write'].includes(v.access))throw Error('Выберите существующий чат, модель, глубину и права.')
  if(!['timer','quota','queue'].includes(v.trigger))throw Error('Выберите условие запуска.')
  const dueAt=v.dueAt
  if(v.trigger==='timer'&&(!Number.isSafeInteger(dueAt)||!replay&&(dueAt<=now()||dueAt>now()+365*DAY)))throw Error('Выберите будущую дату не далее чем на год.')
  const offsetMinutes=v.trigger==='quota'?(v.offsetMinutes??0):0
  if(!Number.isInteger(offsetMinutes)||offsetMinutes<0||offsetMinutes>180)throw Error('Смещение от сброса: 0–180 минут.')
  const missedPolicy=v.missedPolicy??'run-when-open'
  if(!['pause','run-when-open'].includes(missedPolicy))throw Error('Выберите политику пропущенного запуска.')
  if(v.requestId!==undefined&&!requestId(v.requestId))throw Error('Некорректный ID запроса.')
  return {root,projectId,chatId,agent,model,effort,access:v.access,prompt,trigger:v.trigger,dueAt:v.trigger==='timer'?Math.floor(dueAt):v.trigger==='queue'?now():0,offsetMinutes,missedPolicy,strictReceipt:v.strictReceipt===true,...(v.receiptRequired===true?{receiptRequired:true}:{}),economy:v.economy===true,skipWorkspaceContext:v.skipWorkspaceContext===true}
 }
 async function create(v,replaceId,validate=()=>{}){
  const receiptId=requestId(v?.requestId)?v.requestId:null,prior=receiptId?rows().find(x=>x.profile===profile&&x.requestReceipts?.some(y=>y.id===receiptId)):null
  const draft=validDraft(v,{replay:!!prior}),generation=epoch
  const hash=crypto.createHash('sha256').update(JSON.stringify({...draft,dueAt:draft.trigger==='queue'?0:draft.dueAt})).digest('hex')
  if(prior){const r=prior.requestReceipts.find(y=>y.id===receiptId);if(r.hash!==hash||replaceId&&prior.id!==replaceId)throw Error('ID запроса уже использован для другой задачи.');return visible(prior)}
  const before=replaceId?rows().find(x=>x.id===replaceId&&x.profile===profile):null
  if(replaceId&&(!before||!ACTIVE.has(before.status)||v.revision!==undefined&&v.revision!==before.revision))throw Error('Расписание изменилось. Обновите список.')
  if(rows().filter(x=>x.profile===profile).length>=MAX&&!replaceId)throw Error('До 100 сохранённых сообщений. Удалите завершённые.')
  const context=eligible(draft,true);if(context?.ok!==true)throw Error(context?.message||'Контекст задачи недоступен.')
  const s=await checkedSnapshot(draft)
  validate()
  if(epoch!==generation)throw Error('Рабочий режим изменился. Повторите подтверждение.')
  if(draft.trigger==='timer'&&draft.dueAt<=now())throw Error('Время запуска уже прошло. Выберите новое время.')
  const again=eligible(draft,true);if(again?.ok!==true||again.stamp!==context.stamp)throw Error(again?.message||'Контекст задачи изменился.')
  if(replaceId){const old=rows().find(x=>x.id===replaceId&&x.profile===profile);if(!old||!ACTIVE.has(old.status)||old.revision!==before.revision)throw Error('Расписание изменилось. Обновите список.')}
  if(receiptId&&rows().some(x=>x.profile===profile&&x.requestReceipts?.some(y=>y.id===receiptId)))throw Error('Запрос уже обработан. Обновите список.')
  const five=fiveHour(s.rows)
  if(draft.trigger==='quota'&&(!five||five.until<=now()))throw Error('Провайдер не сообщил будущий фактический сброс 5-часового лимита. Выберите таймер.')
  const receipts=[...(before?.requestReceipts||[]),...(receiptId?[{id:receiptId,hash}]:[])];if(receipts.length>MAX_RECEIPTS)throw Error('Слишком много изменений расписания. Создайте новое вручную.')
  const row={...draft,scopeStamp:clean(context.stamp,128),id:replaceId||id(),profile,identity:s.identity,resetAt:draft.trigger==='quota'?five.until:0,requiredWindows:draft.trigger==='quota'?[...new Set(s.rows.map(windowKey).filter(Boolean))]:[],revision:id(),createdAt:before?.createdAt??now(),updatedAt:now(),status:'planned',requestReceipts:receipts,message:draft.trigger==='quota'?'Ожидает подтверждённого восстановления 5-часовой квоты и выбранного смещения.':draft.trigger==='queue'?'В очереди: ожидает свободного исходного контекста и свежей квоты.':'Ожидает времени запуска.'}
  persist([...rows().filter(x=>x.profile!==profile||x.id!==replaceId),row]);return visible(row)
 }
 async function handle(op,v={},validate){
  if(op==='scheduled:list')return list()
  if(op==='scheduled:create')return create(v,null,validate)
  const row=rows().find(x=>x.id===v.id&&x.profile===profile)
  if(!row)throw Error('Сообщение не найдено.')
  if(op==='scheduled:edit'){if(row.strictReceipt===true&&v.strictReceipt!==true)throw Error('Изменяйте это расписание в Командном центре.');return create({...v,receiptRequired:row.receiptRequired===true||v.receiptRequired===true},row.id,validate)}
  if(op==='scheduled:cancel'){if(!ACTIVE.has(row.status)||v.revision!==undefined&&v.revision!==row.revision)throw Error('Запуск уже состоялся или расписание изменилось.');return visible(update(row,{status:'cancelled',message:'Отменено пользователем.'}))}
  if(op==='scheduled:delete'){if(row.strictReceipt===true)throw Error('История подтверждённого расписания сохранена.');if(row.status==='starting')throw Error('Сообщение запускается.');persist(rows().filter(x=>x.profile!==profile||x.id!==row.id));return {ok:true}}
  throw Error('Неизвестная команда расписания.')
 }
 async function tick(){
  if(busy)return false
  let candidates=rows().filter(r=>r.profile===profile&&WAIT.has(r.status)&&Number.isFinite(dueOf(r))&&now()>=dueOf(r)).sort((a,b)=>dueOf(a)-dueOf(b)||a.createdAt-b.createdAt)
  if(!candidates.length)return false
  busy=true;const generation=epoch
  try{
   const ready=[]
   for(const r of candidates){
    const c=eligible(r,false)
    if(c?.ok===true)ready.push(r)
    else state(r,c?.fatal?'error':(c?.status||'waiting-context'),c?.message||'Исходный контекст недоступен.')
   }
   if(!ready.length||now()-fetchedAt<POLL)return false
   fetchedAt=now()
   let s
   try{s=await checkedSnapshot()}catch{if(generation===epoch)for(const r of ready){const current=rows().find(x=>x.id===r.id&&x.profile===profile&&x.revision===r.revision);if(current&&WAIT.has(current.status))state(current,'waiting-network','Ожидает свежего ответа Codex о квоте.')}return false}
   if(generation!==epoch)return false
   for(const r of ready){
    let current=rows().find(x=>x.id===r.id&&x.profile===profile)
    if(!current||!WAIT.has(current.status)||current.revision!==r.revision)continue
    const proof=checkScheduleQuota(current,s,now())
    if(proof!=='ready'){state(current,proof,proof==='paused'?'Аккаунт Codex изменился. Создайте новое расписание вручную.':proof==='waiting-limit'?'Лимит ещё не восстановлен или провайдер блокирует запуск.':'Провайдер не подтвердил все необходимые окна квоты.');continue}
    const context=eligible(current,false)
    if(context?.ok!==true){state(current,context?.fatal?'error':(context?.status||'waiting-context'),context?.message||'Контекст изменился.');continue}
    if(current.scopeStamp&&current.scopeStamp!==context.stamp){state(current,'paused','Исходный контекст изменился. Требуется новое подтверждение.');continue}
    if(generation!==epoch)return false
    // Save claim BEFORE sending. If process dies at any later point, recover() marks uncertain.
    current=update(current,{status:'starting',message:'Отправляется в исходный чат.',startedAt:now()})
    emit({kind:'scheduled:starting',id:current.id,chatId:current.chatId,root:current.root})
    try{
     const result=await deliver({...current})
     if(generation!==epoch||!rows().some(x=>x.id===current.id&&x.profile===profile&&x.revision===current.revision&&x.status==='starting'))return true
     const exact=result?.scheduledId===current.id&&result?.profile===profile&&result?.chatId===current.chatId
     const typed=exact&&['completed','failed','cancelled','uncertain'].includes(result.status)
     const chat=typed?result.chat:result,reply=chat?.messages?.at(-1)
     if(current.strictReceipt||current.receiptRequired){
      const completed=typed&&result.verified===true&&result.status==='completed'&&chat?.id===current.chatId&&reply?.role==='assistant'&&!reply.error&&!reply.cancelled
      const failed=typed&&['failed','cancelled'].includes(result.status)
      update(current,{status:completed?'completed':failed?'error':'uncertain',message:completed?'Задача выполнена: подтверждён итог.':failed?'Задача завершилась с ошибкой или отменена. Автоповтора нет.':'Итог запуска не подтверждён. Проверьте чат. Автоповтора нет.',finishedAt:now()})
     }else if(!reply||reply.role!=='assistant')update(current,{status:'uncertain',message:'Не подтверждён итог запуска. Проверьте чат.',finishedAt:now()})
     else update(current,{status:reply.error||reply.cancelled?'error':'completed',message:reply.error||reply.cancelled?'Задача завершилась с ошибкой или отменена. Автоповтора нет.':'Задача выполнена.',finishedAt:now()})
     emit({kind:'scheduled:result',id:current.id,chatId:current.chatId,root:current.root,chat:(current.strictReceipt||current.receiptRequired)&&!typed?null:chat||null,verified:(current.strictReceipt||current.receiptRequired)?typed&&result.verified===true&&result.status==='completed'&&reply?.role==='assistant'&&!reply.error&&!reply.cancelled:reply?.role==='assistant'&&!reply.error&&!reply.cancelled})
    }catch{if(generation===epoch&&rows().some(x=>x.id===current.id&&x.profile===profile&&x.revision===current.revision&&x.status==='starting')){update(current,{status:'uncertain',message:'Запуск не подтверждён; проверьте чат. Автоповтора нет.',finishedAt:now()});emit({kind:'scheduled:result',id:current.id,chatId:current.chatId,root:current.root,chat:null})}}
    return true // Never dispatch more than one from a single provider snapshot.
   }
   return false
  }finally{busy=false}
 }
 return {handle,tick,recover,pauseAll,list,busy:()=>busy}
}
module.exports={createScheduler,fiveHour,snapshotOf,dueOf,checkScheduleQuota,handleComposerSchedule}
