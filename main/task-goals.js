'use strict'
// A goal is a local, user-owned acceptance checklist. It is not a permission,
// command, provider assertion or automatic completion receipt. Workspace save
// encrypts the complete journal; this module has no network or filesystem I/O.
const crypto=require('node:crypto')
const MAX_ROWS=120,MAX_STEPS=12,MAX_DECISIONS=16,VERSION=1
const DECISION_KINDS=new Set(['clarification','waiting_approval','blocked','review_required','paused'])
const DECISION_STATES=new Set(['open','answered','dismissed','archived'])
const KEYS=['profile','projectId','root','chatId']
function text(v,n){if(typeof v!=='string'||!v.trim()||v.length>n||/[\x00-\x1f\x7f]/.test(v))throw Error('Проверьте текст цели и критериев.');return v.trim()}
function scopeOf(v){return Object.fromEntries(KEYS.map(k=>[k,text(v?.[k],k==='root'?4096:256)]))}
const same=(a,b)=>KEYS.every(k=>a?.[k]===b?.[k])
const clone=v=>JSON.parse(JSON.stringify(v))
const pendingDecision=row=>row?.decisions?.find(d=>d.state==='open')||null
function decisionsValid(v){return v===undefined||Array.isArray(v)&&v.length<=MAX_DECISIONS&&v.every(d=>d&&typeof d.id==='string'&&DECISION_KINDS.has(d.kind)&&DECISION_STATES.has(d.state))&&v.filter(d=>d.state==='open').length<=1}
const digest=v=>crypto.createHash('sha256').update(v).digest('hex')
// Only join a verified terminal recovery receipt to its exact local chat and
// immutable assistant result. Never infer success from text, elapsed time or UI.
function verifiedReceipt(scope,goal,ch,journal){
 if(!goal||goal.status==='archived'||!same(scope,goal)||!ch||ch.id!==scope.chatId||ch.projectId!==scope.projectId||ch.root!==scope.root||!Array.isArray(ch.messages)||!Array.isArray(journal))return null
 const candidates=journal.filter(r=>same(r,scope)&&r.status==='completed'&&r.updatedAt>=goal.createdAt&&r.threadId&&r.threadId===ch.codexThread&&r.accountIdentity&&r.providerTurnId&&typeof r.resultHash==='string').sort((a,b)=>b.updatedAt-a.updatedAt)
 for(const row of candidates){
  const localTurnId=row.lastContinuation?.localTurnId??(row.attempts?.length===0?row.turnId:null),m=ch.messages[row.assistantMessageIndex],prompt=ch.messages[row.messageIndex]
  if(!localTurnId||m?.role!=='assistant'||m.turnId!==localTurnId||m.error||m.cancelled||typeof m.text!=='string'||digest(m.text)!==row.resultHash||prompt?.role!=='user'||typeof prompt.text!=='string'||digest(prompt.text)!==row.promptHash)continue
  return {recordId:row.id,localTurnId,assistantMessageIndex:row.assistantMessageIndex,resultHash:row.resultHash,completedAt:row.updatedAt}
 }
 return null
}
function createGoals({read,write,now=Date.now,uuid=crypto.randomUUID}){
 if(typeof read!=='function'||typeof write!=='function')throw Error('Хранилище цели недоступно.')
 function rows(){const v=read();if(!Array.isArray(v)||v.length>MAX_ROWS||v.some(x=>x.version!==VERSION||!Array.isArray(x.steps)||x.steps.length<1||x.steps.length>MAX_STEPS||!decisionsValid(x.decisions)))throw Error('Журнал целей недоступен.');return v}
 function current(scope){const s=scopeOf(scope);return rows().filter(r=>same(r,s)).at(-1)||null}
 function get(scope){return clone(current(scope))}
 function add(scope,{title,criteria}){
  const s=scopeOf(scope),all=rows(),old=current(s)
  if(old&&old.status!=='archived')throw Error('Сначала завершите или архивируйте предыдущую цель.')
  if(all.length>=MAX_ROWS)throw Error('Достигнут предел локального журнала целей.')
  if(!Array.isArray(criteria)||criteria.length<1||criteria.length>MAX_STEPS)throw Error('Укажите от 1 до 12 критериев.')
  const labels=criteria.map(x=>text(x,200));if(new Set(labels).size!==labels.length)throw Error('Критерии не должны повторяться.')
  const at=now(),row={version:VERSION,...s,id:uuid(),revision:uuid(),title:text(title,240),steps:labels.map(label=>({id:uuid(),label,confirmedAt:null})),status:'active',decisions:[],createdAt:at,updatedAt:at}
  write([...all,row]);return clone(row)
 }
 function mutate(scope,v,action,evidence){
  const row=current(scope);if(!row||row.status==='archived'||v?.id!==row.id||v?.revision!==row.revision)throw Error('Цель изменилась. Откройте свежую карточку.')
  if(v.consent!==true)throw Error('Требуется подтверждение пользователя.')
  const at=now(),next=clone(row)
  const hold=pendingDecision(next)
  if(action==='archive'){
   next.status='archived';if(hold){hold.state='archived';hold.resolvedAt=at;hold.resolution='Цель архивирована пользователем.'}
  }else if(action==='decision-open'){
   if(next.status!=='active'||hold)throw Error('Сначала завершите открытое уточнение или снова откройте критерий.')
   if(!DECISION_KINDS.has(v.kind))throw Error('Неверный вид ожидания.')
   next.decisions??=[];if(next.decisions.length>=MAX_DECISIONS)throw Error('Достигнут предел вопросов этой цели. Архивируйте её явно и создайте новую при необходимости.')
   next.decisions.push({id:uuid(),kind:v.kind,state:'open',question:text(v.question,280),suggestion:v.suggestion?text(v.suggestion,280):null,createdAt:at})
  }else if(action==='decision-resolve'){
   if(!hold||hold.id!==v.decisionId||typeof v.dismiss!=='boolean')throw Error('Уточнение изменилось. Откройте свежую карточку.')
   // This is a local release of the goal hold, never authorization to execute a tool.
   hold.state=v.dismiss?'dismissed':'answered';hold.resolvedAt=at;hold.resolution=v.dismiss?'Ожидание снято пользователем без ответа.':text(v.answer,500)
  }else if(action==='confirm'){
   if(hold)throw Error('Сначала ответьте на открытое уточнение цели или явно снимите ожидание.')
   if(typeof v.confirmed!=='boolean')throw Error('Неверное состояние критерия.')
   const step=next.steps.find(s=>s.id===v.stepId);if(!step)throw Error('Критерий не найден.')
   step.confirmedAt=v.confirmed?at:null
   if(v.useVerifiedResult===true){if(!v.confirmed||!evidence||typeof evidence.localTurnId!=='string'||!Number.isInteger(evidence.assistantMessageIndex)||!/^[a-f0-9]{64}$/.test(evidence.resultHash)||!Number.isFinite(evidence.completedAt)||evidence.completedAt<row.createdAt)throw Error('Нет подтверждённого результата в текущем чате.');step.evidence=clone(evidence)}else delete step.evidence
   next.status=next.steps.every(s=>s.confirmedAt!==null)?'completed':'active'
  }else throw Error('Неизвестный шаг цели.')
  next.revision=uuid();next.updatedAt=at
  write(rows().map(r=>r.id===row.id&&same(r,row)?next:r));return clone(next)
 }
 return {get,add,confirm:(s,v,evidence)=>mutate(s,v,'confirm',evidence),archive:(s,v)=>mutate(s,v,'archive'),openDecision:(s,v)=>mutate(s,v,'decision-open'),resolveDecision:(s,v)=>mutate(s,v,'decision-resolve'),gate:s=>{const row=current(s),hold=row?.status!=='archived'&&pendingDecision(row);return {revision:row?.revision||null,blocked:!!hold,reason:hold?'Цель ожидает решения. Ответьте или явно снимите ожидание в карточке цели.':null}}}
}
module.exports={createGoals,same,verifiedReceipt,pendingDecision}
