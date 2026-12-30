'use strict'
// Chatik 1.8.7 profile-local planner. No external files, DB services, account rotation,
// in-memory-only proposals, or automatic replays. Persist adapter must be atomic.
const {randomUUID}=require('node:crypto')
const MAX_ENTRIES=500,MAX_EVENTS=5000,MAX_ATTEMPTS=40,MAX_STORE_BYTES=3_000_000,TTL=5*60*1000
const KINDS=new Set(['task','idea','note']), PRIORITIES=new Set(['low','normal','high']), STATES=new Set(['open','done','archived'])
const IDENT=/^[A-Za-z0-9_-]{1,128}$/
const need=(v,msg)=>{if(!v)throw Error(msg)}
const cloned=v=>structuredClone(v)
function text(v,max,required=false){need(typeof v==='string'&&v.length<=max&&!v.includes('\0')&&(!required||v.trim()),'Проверьте текст записи');return v.trim()}
function ident(v){need(typeof v==='string'&&IDENT.test(v),'Некорректный идентификатор');return v}
function date(v){if(v==='')return '';need(typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v),'Некорректная дата');const d=new Date(v+'T00:00:00Z');need(Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===v,'Некорректная дата');return v}
function localDate(ms){const d=new Date(ms);return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')}
function initial(profile){return {version:1,profile:ident(profile),entries:[],events:[]}}
function validStore(store,profile){need(store&&store.version===1&&store.profile===profile&&Array.isArray(store.entries)&&Array.isArray(store.events)&&store.entries.length<=MAX_ENTRIES&&store.events.length<=MAX_EVENTS,'Хранилище ежедневника повреждено или относится к другому профилю');return store}
function createPlanner({profile,read,write,scope,dispatch,authorized=()=>true,emit=()=>{},now=Date.now,id=randomUUID,dayKey=localDate}){
 ident(profile);const pending=new Map(),active=new Map()
 const requireAuth=()=>need(authorized()===true,'Ежедневник недоступен в текущем профиле')
 function state(){requireAuth();const current=read();return current==null?initial(profile):validStore(current,profile)}
 function mutate(fn){
  const next=cloned(state());const value=fn(next)
  need(Buffer.byteLength(JSON.stringify(next),'utf8')<=MAX_STORE_BYTES,'Ежедневник достиг 3 МБ; сохраните часть задач в отдельном проекте')
  write(next);try{emit({kind:'planner:change',profile})}catch{}
  return cloned(value)
 }
 function event(s,e,type,extra={}){
  const at=now(),item={id:id(),entryId:e.id,kind:e.kind,projectId:e.projectId||null,type,at,day:dayKey(at),...extra}
  s.events.push(item);if(s.events.length>MAX_EVENTS)s.events.splice(0,s.events.length-MAX_EVENTS)
 }
 const lookup=(s,id)=>{const entry=s.entries.find(x=>x.id===id);need(entry,'Запись не найдена');return entry}
 const running=e=>!!e.attempts?.some(a=>['starting','running'].includes(a.status))
 function editable(e,revision){need(e.revision===revision,'Запись изменена. Обновите ежедневник.');need(!running(e),'Дождитесь завершения активного поручения.')}
 function project(v){
  if(v==null||v==='')return null
  ident(v);const c=scope({projectId:v})
  need(c?.profile===profile&&c?.projectId===v&&c?.projectActive===true,'Проект недоступен в текущем профиле')
  return v
 }
 function fields(v,old={}){
  need(v&&typeof v==='object'&&!Array.isArray(v),'Некорректная запись')
  const kind=v.kind??old.kind??'task',priority=v.priority??old.priority??'normal'
  need(KINDS.has(kind)&&PRIORITIES.has(priority),'Неизвестный тип или приоритет')
  const projectId=Object.hasOwn(v,'projectId')?project(v.projectId):old.projectId??null
  return {kind,priority,projectId,title:text(v.title??old.title??'',220,true),body:text(v.body??old.body??'',40000),category:text(v.category??old.category??'',80),date:date(v.date??old.date??'')}
 }
 function add(v){return mutate(s=>{
  need(s.entries.length<MAX_ENTRIES,'Достигнут лимит записей')
  const e={id:id(),...fields(v),status:'open',revision:1,createdAt:now(),updatedAt:now(),attempts:[],completion:null}
  s.entries.unshift(e);event(s,e,'created');return e
 })}
 function edit(v){return mutate(s=>{
  const e=lookup(s,ident(v.id));editable(e,v.revision);need(e.status!=='archived','Восстановите архивную запись')
  const change=fields(v,e);need(change.kind===e.kind||e.status==='open','Сначала откройте завершённую задачу повторно')
  if(change.kind!==e.kind)need(!e.attempts.length,'Тип записи с историей поручений нельзя изменить')
  Object.assign(e,change);e.revision++;e.updatedAt=now();event(s,e,'edited');return e
 })}
 function statusChange(v,action){return mutate(s=>{
  const e=lookup(s,ident(v.id));editable(e,v.revision)
  if(action==='done'){
   need(e.kind==='task'&&e.status==='open','Можно завершить только открытую задачу')
   e.status='done';e.completion={kind:'manual',at:now(),day:dayKey(now()),note:text(v.note??'',2000)}
   event(s,e,'completed',{completionKind:'manual'})
  }else if(action==='reopen'){
   need(e.kind==='task'&&e.status==='done','Задача не завершена');e.status='open';e.completion=null;event(s,e,'reopened')
  }else if(action==='archive'){
   need(e.status!=='archived','Запись уже в архиве');e.preArchive=e.status;e.status='archived';event(s,e,'archived')
  }else if(action==='restore'){
   need(e.status==='archived','Запись не архивирована');e.status=e.preArchive==='done'?'done':'open';delete e.preArchive;event(s,e,'restored')
  }else throw Error('Неизвестное действие')
  e.revision++;e.updatedAt=now();return e
 })}
 function list(){const s=state();return {profile,entries:cloned(s.entries),events:cloned(s.events)}}
 function stats(days=14){
  need(Number.isInteger(days)&&days>=1&&days<=90,'Некорректный период')
  const s=state(),today=new Date(now()),series=[]
  for(let n=days-1;n>=0;n--){const d=new Date(today);d.setDate(today.getDate()-n);const k=dayKey(d.getTime());series.push({day:k,completed:s.events.filter(x=>x.type==='completed'&&x.day===k).length,reopened:s.events.filter(x=>x.type==='reopened'&&x.day===k).length})}
  const tasks=s.entries.filter(x=>x.kind==='task')
  return {profile,open:tasks.filter(x=>x.status==='open').length,done:tasks.filter(x=>x.status==='done').length,archived:tasks.filter(x=>x.status==='archived').length,ideas:s.entries.filter(x=>x.kind==='idea'&&x.status==='open').length,completionEvents:s.events.filter(x=>x.type==='completed').length,series}
 }
 function cleanProposal(v){
  need(v&&typeof v==='object'&&v.profile===profile,'Откройте нужный рабочий профиль')
  const ref={profile,projectId:ident(v.projectId),chatId:ident(v.chatId),agent:ident(v.agent),model:text(v.model,128,true),effort:text(v.effort,64,true),access:v.access}
  need(['read','write'].includes(ref.access),'Выберите фактический доступ')
  return {...ref,prompt:text(v.prompt,100000,true),autoClose:v.autoClose===true}
 }
 function checked(ref){
  const c=scope(ref)
  need(c&&c.profile===profile&&c.projectId===ref.projectId&&c.chatId===ref.chatId&&c.projectActive===true&&c.projectSelected===true&&c.chatAvailable===true&&c.agent===ref.agent&&c.model===ref.model&&c.effort===ref.effort&&c.access===ref.access&&c.authorized===true&&typeof c.root==='string'&&c.root&&typeof c.stamp==='string'&&c.stamp,'Папка, чат, агент, модель или права изменились; проверьте контекст')
  need(c.busy!==true,'Исходный чат или папка сейчас заняты')
  return c
 }
 function prepare(v){
  requireAuth();const s=state(),e=lookup(s,ident(v.id));editable(e,v.revision)
  need(e.kind==='task'&&e.status==='open','Делегировать можно открытую задачу')
  if(e.attempts.some(a=>['uncertain','waiting-quota'].includes(a.status)))need(v.reviewedPrior===true,'Проверьте предыдущий неопределённый результат перед новой отправкой')
  need(e.attempts.length<MAX_ATTEMPTS,'Слишком много попыток. Сохраните отдельную задачу.')
  const ref=cleanProposal(v);need(e.projectId===null||e.projectId===ref.projectId,'Выбран другой проект')
  const c=checked(ref),key=id(),expiresAt=now()+TTL
  for(const [k,p] of pending)if(p.expiresAt<=now())pending.delete(k)
  need(pending.size<20,'Закройте предыдущие предложения')
  const p={id:key,entryId:e.id,revision:e.revision,...ref,root:c.root,stamp:c.stamp,expiresAt}
  pending.set(key,p);const {stamp,...visible}=p;return cloned(visible)
 }
 function safeArtifacts(items){
  if(!Array.isArray(items))return []
  const out=[]
  for(const item of items.slice(0,20)){
   const rel=typeof item==='string'?item:item?.rel
   if(typeof rel!=='string'||!rel||rel.length>512||/^[\\/]|[\0\r\n:]|(?:^|[\\/])\.\.(?:[\\/]|$)/.test(rel))continue
   const normalized=rel.replace(/\\/g,'/').replace(/^\.\//,'')
   if(normalized.split('/').some(x=>!x||x==='.'||x==='..'||x.toLowerCase()==='.git'))continue
   if(!out.includes(normalized))out.push(normalized)
  }
  return out
 }
 function finish(entryId,attemptId,p,result,reconciled=false){
  return mutate(s=>{
   const e=lookup(s,entryId),attempt=e.attempts.find(a=>a.id===attemptId)
   need(attempt&&(['starting','running'].includes(attempt.status)||reconciled&&['uncertain','waiting-quota'].includes(attempt.status)),'Поручение больше не активно')
   const exact=result?.turnId===attempt.turnId&&result?.chatId===p.chatId&&result?.projectId===p.projectId&&result?.profile===profile
   const confirmed=exact&&result.verified===true&&result.status==='completed'&&!result.error
   const code=confirmed?'result':exact&&['failed','cancelled','waiting-quota'].includes(result.status)?result.status:'uncertain'
   const summary=exact&&typeof result?.summary==='string'?result.summary.slice(0,4000):code==='uncertain'?'Исход не подтверждён. Проверьте исходный чат перед новой отправкой.':''
   const artifacts=confirmed?safeArtifacts(result.artifacts):[]
   Object.assign(attempt,{status:code,finishedAt:now(),summary,artifacts,verified:confirmed})
   event(s,e,'delegation-result',{attemptId,status:code,turnId:attempt.turnId})
   if(confirmed&&p.autoClose&&(summary.trim()||artifacts.length)&&e.status==='open'){
    e.status='done';e.completion={kind:'agent',attemptId,at:now(),day:dayKey(now())};event(s,e,'completed',{completionKind:'agent',attemptId})
   }
   e.updatedAt=now();e.revision++
   return e
  })
 }
 async function start(v){
  requireAuth();need(v.consent===true,'Подтвердите отправку поручения')
  const proposal=pending.get(ident(v.proposalId));need(proposal&&now()<proposal.expiresAt,'Предложение устарело. Откройте его заново')
  pending.delete(v.proposalId)
  const p=proposal,c=checked(p)
  need(c.root===p.root&&c.stamp===p.stamp,'Контекст изменился. Подтвердите новое предложение')
  const attempt={id:id(),turnId:id(),profile,projectId:p.projectId,root:p.root,chatId:p.chatId,agent:p.agent,model:p.model,effort:p.effort,access:p.access,prompt:p.prompt,autoClose:p.autoClose,status:'starting',createdAt:now(),verified:false,artifacts:[]}
  mutate(s=>{
   const e=lookup(s,p.entryId);editable(e,p.revision)
   need(e.status==='open'&&e.kind==='task'&&e.attempts.length<MAX_ATTEMPTS,'Задача больше недоступна')
   e.attempts.push(attempt);e.revision++;e.updatedAt=now();event(s,e,'delegation-starting',{attemptId:attempt.id,turnId:attempt.turnId});return e
  })
  // Durable starting is committed before the provider may see the prompt.
  active.set(attempt.id,{entryId:p.entryId,turnId:attempt.turnId,chatId:p.chatId})
  try{
   const markRunning=()=>mutate(s=>{
    const e=lookup(s,p.entryId),a=e.attempts.find(x=>x.id===attempt.id)
    if(a?.status==='starting'){a.status='running';a.startedAt=now();e.updatedAt=now();e.revision++;event(s,e,'delegation-running',{attemptId:a.id,turnId:a.turnId})}
    return e
   })
   const result=await dispatch({...p,entryId:p.entryId,attemptId:attempt.id,turnId:attempt.turnId,onStarted:markRunning})
   return finish(p.entryId,attempt.id,p,result)
  }catch(err){
   // A throw can occur after transmission. Never infer no work or automatically retry.
   try{return finish(p.entryId,attempt.id,p,{summary:'Исход поручения не подтверждён. Проверьте исходный чат перед новой отправкой.'})}
   catch{throw Error('Не удалось записать результат. Проверьте исходный чат; повторный запуск запрещён.')}
  }finally{active.delete(attempt.id)}
 }
 // Main-only bridge from the trusted recovery ledger, never a renderer IPC operation.
 function reconcile({entryId,attemptId,result}){
  requireAuth()
  const e=lookup(state(),ident(entryId)),a=e.attempts.find(x=>x.id===attemptId)
  if(!a||!['uncertain','waiting-quota'].includes(a.status)||result?.verified!==true||result.status!=='completed'||result.error||
     result.profile!==profile||result.projectId!==a.projectId||result.chatId!==a.chatId||result.turnId!==a.turnId)return false
  return finish(entryId,a.id,{projectId:a.projectId,chatId:a.chatId,autoClose:a.autoClose},result,true)
 }
 function confirmResult(v){return mutate(s=>{
  const e=lookup(s,ident(v.id));editable(e,v.revision);need(e.status==='open'&&e.kind==='task','Задача не открыта')
  const attempt=e.attempts.find(a=>a.id===v.attemptId)
  need(v.consent===true&&attempt?.verified===true&&attempt.status==='result','Сначала проверьте подтверждённый результат')
  e.status='done';e.completion={kind:'agent-reviewed',attemptId:attempt.id,at:now(),day:dayKey(now())}
  e.updatedAt=now();e.revision++;event(s,e,'completed',{completionKind:'agent-reviewed',attemptId:attempt.id});return e
 })}
 function recover(){
  const s=state(),lost=s.entries.some(e=>e.attempts?.some(a=>['starting','running'].includes(a.status)))
  if(!lost)return false
  need(active.size===0,'Нельзя восстанавливать во время отправки')
  return mutate(next=>{
   for(const e of next.entries)for(const a of e.attempts||[])if(['starting','running'].includes(a.status)){
    a.status='uncertain';a.finishedAt=now();a.verified=false;a.summary='Приложение было закрыто до подтверждения результата. Проверьте чат. Автоповтора нет.'
    e.revision++;e.updatedAt=now();event(next,e,'delegation-recovery',{attemptId:a.id,turnId:a.turnId,status:'uncertain'})
   }
   return true
  })
 }
 async function handle(op,v={}){
  requireAuth()
  switch(op){
  case 'planner:list':return list()
  case 'planner:stats':return stats(v.days??14)
  case 'planner:add':return add(v)
  case 'planner:edit':return edit(v)
  case 'planner:done':return statusChange(v,'done')
  case 'planner:reopen':return statusChange(v,'reopen')
  case 'planner:archive':return statusChange(v,'archive')
  case 'planner:restore':return statusChange(v,'restore')
  case 'planner:prepare':return prepare(v)
  case 'planner:discard-proposal':pending.delete(ident(v.proposalId));return {ok:true}
  case 'planner:start':return start(v)
  case 'planner:confirm-result':return confirmResult(v)
  default:throw Error('Неизвестная операция ежедневника')
  }
 }
 return {handle,recover,reconcile,clearProposals:()=>pending.clear(),active:()=>active.size}
}
module.exports={createPlanner,initial,validStore,localDate}
