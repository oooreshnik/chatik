'use strict';
// Command Center scheduling adapter. Native confirmation and exact local scope
// are injected by trusted workspace. Existing scheduler is the only executor.
const {dueOf}=require('./scheduled')
const ID=/^[A-Za-z0-9._:-]{1,128}$/
const EDITABLE=new Set(['planned','waiting-limit','waiting-network','waiting-context','waiting-busy','paused'])
const validId=v=>typeof v==='string'&&ID.test(v)
const validRequestId=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v)
const text=(v,max)=>typeof v==='string'&&v.trim()&&v.length<=max&&!v.includes('\0')
const need=(v,msg)=>{if(!v)throw Error(msg)}
const clean=(v,n=100)=>typeof v==='string'?v.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,' ').slice(0,n):''
function scheduleFields(v,now){
 need(v&&['queue','timer','quota'].includes(v.trigger),'Выберите очередь, время или подтверждённый сброс.')
 const dueAt=v.trigger==='timer'?v.dueAt:0,offsetMinutes=v.trigger==='quota'?(v.offsetMinutes??0):0
 need(v.trigger!=='timer'||Number.isSafeInteger(dueAt)&&dueAt>now&&dueAt<=now+365*86400000,'Выберите будущую дату.')
 need(Number.isInteger(offsetMinutes)&&offsetMinutes>=0&&offsetMinutes<=180,'Смещение 0–180 минут.')
 const missedPolicy=v.missedPolicy??'pause'
 need(['pause','run-when-open'].includes(missedPolicy),'Выберите политику пропущенного запуска.')
 return {trigger:v.trigger,dueAt,offsetMinutes,missedPolicy}
}
function normalizeCreate(input,profile,now){
 need(input&&input.targetProfileId===profile,'Расписание доступно только текущему профилю.')
 need(input.kind==='start'&&validId(input.projectId)&&validId(input.chatId)&&validRequestId(input.requestId),'Выберите существующий чат и запуск задачи.')
 need(['read','write'].includes(input.access)&&text(input.prompt,12000)&&text(input.model,128)&&text(input.effort,64),'Проверьте текст, модель, глубину и права.')
 return {targetProfileId:profile,projectId:input.projectId,chatId:input.chatId,kind:'start',agent:'codex',model:input.model,effort:input.effort,access:input.access,prompt:input.prompt.trim(),requestId:input.requestId,...scheduleFields(input,now)}
}
function publicRow(row,describe){
 const d=describe?.(row)||{}
 return {id:row.id,revision:row.revision,profileId:row.profile,projectId:row.projectId,chatId:row.chatId,
  projectName:clean(d.projectName)||'Исходный проект',chatTitle:clean(d.chatTitle)||'Исходный чат',
  promptPreview:clean(row.prompt,130),model:clean(row.model,128),effort:clean(row.effort,64),access:row.access,
  trigger:row.trigger,dueAt:row.dueAt,resetAt:row.resetAt,offsetMinutes:row.offsetMinutes||0,eligibleAt:dueOf(row),
  missedPolicy:row.missedPolicy||'run-when-open',status:row.status,message:clean(row.message,180),
  createdAt:row.createdAt,updatedAt:row.updatedAt,startedAt:row.startedAt??null,finishedAt:row.finishedAt??null,editable:EDITABLE.has(row.status)}
}
function createCommandSchedule({profile,scheduler,resolve,confirm,authorized,describe,now=Date.now}){
 need(validId(profile)&&scheduler&&typeof resolve==='function'&&typeof confirm==='function'&&typeof authorized==='function','Invalid command schedule adapter')
 let pending=false
 const auth=()=>need(authorized()===true,'Расписание недоступно в текущей области.')
 const rows=()=>{auth();return scheduler.list().filter(x=>x.profile===profile)}
 const get=(id,revision)=>{need(validId(id)&&validId(revision),'Проверьте запись и ревизию.');const r=rows().find(x=>x.id===id);need(r&&r.revision===revision&&EDITABLE.has(r.status),'Расписание изменилось; обновите список.');return r}
 function checked(draft){
  auth();const r=resolve(draft)
  need(r&&r.profile===profile&&r.projectId===draft.projectId&&r.chatId===draft.chatId&&r.access===draft.access&&r.model===draft.model&&r.effort===draft.effort&&typeof r.root==='string'&&r.root&&typeof r.stamp==='string'&&r.stamp,'Папка, чат, модель или права изменены.')
  return r
 }
 async function mutate(draft,old=null,validate=()=>{}){
  need(!pending,'Дождитесь текущего подтверждения.')
  pending=true
  try{
   const first=checked(draft)
   const ok=await confirm({profile,projectId:draft.projectId,chatId:draft.chatId,profileName:clean(first.profileName)||'Текущий профиль',projectName:clean(first.projectName),chatTitle:clean(first.chatTitle),
    agent:clean(draft.agent,128),model:draft.model,effort:draft.effort,access:draft.access,prompt:draft.prompt,trigger:draft.trigger,dueAt:draft.dueAt,offsetMinutes:draft.offsetMinutes,
    missedPolicy:draft.missedPolicy,editing:!!old})
   if(ok!==true)return {ok:false,state:'cancelled'}
   validate()
   const second=checked(draft)
   need(JSON.stringify([first.root,first.stamp,first.projectName,first.chatTitle])===JSON.stringify([second.root,second.stamp,second.projectName,second.chatTitle]),'Контекст изменился; подтвердите новое расписание.')
   if(old)get(old.id,old.revision)
   const row=await scheduler.handle(old?'scheduled:edit':'scheduled:create',{
    ...(old?{id:old.id,revision:old.revision}:{}),root:second.root,projectId:draft.projectId,chatId:draft.chatId,agent:draft.agent,
    model:draft.model,effort:draft.effort,access:draft.access,prompt:draft.prompt,trigger:draft.trigger,dueAt:draft.dueAt,
    offsetMinutes:draft.offsetMinutes,missedPolicy:draft.missedPolicy,requestId:draft.requestId,strictReceipt:true,
    economy:old?.economy===true,skipWorkspaceContext:old?.skipWorkspaceContext===true,consent:true
   },validate)
   return {ok:true,row:publicRow(row,describe)}
  }finally{pending=false}
 }
 async function handle(op,v={},validate){
  auth()
  if(op==='command-center:schedule-list')return {profileId:profile,rows:rows().map(x=>publicRow(x,describe)),available:true}
  if(op==='command-center:schedule-create')return mutate(normalizeCreate(v,profile,now()),null,validate)
  if(op==='command-center:schedule-edit'){
   const old=get(v.id,v.revision);need(validRequestId(v.requestId),'Некорректный ID запроса.')
   const draft=normalizeCreate({targetProfileId:profile,kind:'start',projectId:old.projectId,chatId:old.chatId,access:old.access,
    model:old.model,effort:old.effort,prompt:old.prompt,requestId:v.requestId,...scheduleFields(v,now())},profile,now())
   // Existing composer jobs may use a configured local Codex agent. Editing
   // timing must preserve that exact agent rather than silently selecting Codex.
   return mutate({...draft,agent:old.agent},old)
  }
  if(op==='command-center:schedule-cancel'){
   const old=get(v.id,v.revision)
   const row=await scheduler.handle('scheduled:cancel',{id:old.id,revision:old.revision});return {ok:true,row:publicRow(row,describe)}
  }
  throw Error('Неизвестная команда расписания.')
 }
 return {handle,busy:()=>pending}
}
module.exports={createCommandSchedule,normalizeCreate,publicRow,scheduleFields}

