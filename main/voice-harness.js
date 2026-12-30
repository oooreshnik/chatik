'use strict'
// Compact, factual projection of one verified chat. No prompts, transcripts,
// filesystem paths, provider reasoning or secret configuration.
const SAFE_ID=/^[A-Za-z0-9._:-]{1,128}$/
const states=new Set(['preparing','thinking','reading','editing','checking','tool','approval','responding','running','working','queued','waiting','stopping','completed','cancelled','error','unknown'])
const EVENT=new Set(['command','file','mcp','plan','context','model','warning','hook','web','agent','image-view','image-generation'])
const PHASE=new Set(['started','updated','completed','failed'])
const RECOVERY=new Set(['waiting-quota','uncertain','not-started','review-required'])
const id=v=>typeof v==='string'&&SAFE_ID.test(v)?v:null
const time=v=>Number.isSafeInteger(v)&&v>0?v:null
const label=v=>typeof v==='string'?v.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,' ').slice(0,100):''
const state=v=>states.has(v)?v:'unknown'
const action=v=>EVENT.has(v)||states.has(v)?v:null
const provider=v=>['codex','claude','light','gemini'].includes(v)?v:null
function sameScope(a,b){return !!a&&!!b&&['profileId','projectId','chatId','root','sessionId','windowId','accountStamp'].every(k=>a[k]===b[k])}
function lastMessage(chat){return Array.isArray(chat?.messages)?chat.messages.findLast(m=>m?.role==='assistant'):null}
function makeSnapshot({scope,chat,task,recovery=[],pending=0,subagents,now=Date.now()}={}){
 if(!scope||!id(scope.profileId)||!id(scope.projectId)||!id(scope.chatId)||!chat||chat.id!==scope.chatId||chat.projectId!==scope.projectId||chat.root!==scope.root)return {bound:false,status:'unknown',reason:'selected-chat-required',task:null,canStop:false,canSteer:false,canContinue:false,observedAt:now}
 const live=task&&task.chatId===scope.chatId&&task.root===scope.root&&id(task.turnId)?task:null
 const last=lastMessage(chat),knownLast=last&&id(last.turnId)&&(last.elapsed!=null||last.cancelled===true||last.error)?last:null
 let status='idle',step=null,turnId=null,p=null,startedAt=null,updatedAt=null
 if(live){status=state(live.status);turnId=live.turnId;p=provider(live.provider);step=action(live.action)||action(live.status);startedAt=time(live.startedAt);updatedAt=time(live.updatedAt)}
 else if(knownLast){status=knownLast.cancelled?'cancelled':knownLast.error?'error':'completed';turnId=knownLast.turnId;p=provider(knownLast.provider);updatedAt=time(chat.time)}
 const recent=(Array.isArray(chat.liveWork)?chat.liveWork:[]).filter(row=>row.chatId===scope.chatId&&row.root===scope.root&&row.turnId===turnId&&EVENT.has(row.event?.type)&&PHASE.has(row.event?.phase)).slice(-4).map(row=>({type:row.event.type,phase:row.event.phase,...(Number.isSafeInteger(row.event.completedCount)&&Number.isSafeInteger(row.event.totalCount)&&row.event.completedCount>=0&&row.event.completedCount<=row.event.totalCount?{completed:row.event.completedCount,total:row.event.totalCount}:{})}))
 const recover=(Array.isArray(recovery)?recovery:[]).filter(r=>r?.profile===scope.profileId&&r.projectId===scope.projectId&&r.chatId===scope.chatId&&r.root===scope.root&&id(r.id)&&id(r.revision)&&RECOVERY.has(r.status)).slice(-3).map(r=>({id:r.id,revision:r.revision,status:r.status}))
 const children=Array.isArray(subagents)?subagents.filter(x=>x?.parentTurnId===turnId&&(!x.chatId||x.chatId===scope.chatId)&&id(x.id)).slice(0,12).map(x=>({id:x.id,status:state(x.status),role:id(x.role),providerStarted:x.providerStarted===true,terminalVerified:x.terminalVerified===true})):null
 return {bound:true,profileId:scope.profileId,projectId:scope.projectId,chatId:scope.chatId,status,task:turnId?{id:turnId,provider:p,active:!!live&&!live.ended,status,step,startedAt,updatedAt}:null,recent,pending:Math.max(0,Math.min(4,Number.isSafeInteger(pending)?pending:0)),...(children?{subagents:children}:{}),recovery:recover,canStop:!!live&&!live.ended&&typeof live.control?.stop==='function',canSteer:!!live&&!live.ended&&live.provider==='codex'&&live.started===true&&typeof live.control?.steer==='function',canContinue:false,canReviewContinue:!live&&recover.length===1,observedAt:now}
}
const statusText={idle:'В этом чате сейчас нет активной задачи.',preparing:'Задача готовится к запуску.',thinking:'Агент сейчас работает.',reading:'Агент читает данные.',editing:'Агент вносит изменения.',checking:'Агент проводит проверку.',tool:'Агент работает с инструментом.',approval:'Задача ждёт подтверждения.',responding:'Агент формирует ответ.',running:'Задача выполняется.',working:'Задача выполняется.',queued:'Задача в очереди.',waiting:'Задача ожидает.',stopping:'Запрошена остановка.',completed:'Последняя задача завершена.',cancelled:'Последняя задача остановлена.',error:'Последняя задача завершилась ошибкой.',unknown:'Состояние задачи не подтверждено.'}
function summary(s){if(!s?.bound)return 'Чат не выбран или связь с ним не подтверждена.';return statusText[s.status]||statusText.unknown}
function greeting(s,nonce=''){
 const index=[...String(nonce)].reduce((n,c)=>n+c.charCodeAt(0),0)%3
 const hello=['Привет, я на связи.','Я здесь, слушаю.','Рад тебя слышать, я на связи.'][index]
 return {hello,summary:summary(s),instruction:'Системное событие подключения. Поздоровайся коротко и естественно: '+hello+' Затем сообщи только этот проверенный статус: '+summary(s)+' Не представляйся заново, не перечисляй инструменты, не запускай никаких действий; дождись пользователя.'}
}
module.exports={makeSnapshot,sameScope,summary,greeting,SAFE_ID}
