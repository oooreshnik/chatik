'use strict'
const crypto=require('node:crypto'),path=require('node:path'),{activeEvent}=require('./live-work-public')
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const stableId=v=>typeof v==='string'&&UUID.test(v)?v:crypto.randomUUID()
const detailTypes=new Set(['command','file','mcp','plan','context','model','warning','hook','web','agent','image-view','image-generation'])
const detailPhases=new Set(['started','updated','completed','failed'])
const detailActions=new Set(['read','write','edit','add','delete','rename','search','browse','open','close','openPage','findInPage','start','finish','spawn','wait','resume','compact','compaction','model-change','switch','request','response','call','update','completed','failed'])
const detailStatuses=new Set(['started','running','working','in_progress','inProgress','succeeded','stopped','pending','completed','failed','cancelled','error','success','approved','rejected','unavailable','unknown','interrupted','declined','blocked','skipped'])
const providerEvent=e=>['session','text','tool','plan','tokens','ask','steered'].includes(e?.kind)
function statusOf(e){
 if(e?.kind==='ask')return 'approval'
 if(e?.kind==='text')return 'responding'
 if(e?.kind==='cancel')return 'thinking'
 if(e?.kind==='tool'){
  const v=String(e.value||'')
  if(/^(?:read|list|search|glob|grep)\b/i.test(v))return 'reading'
  if(/^(?:edit|write|apply.patch|replace|patch)\b/i.test(v))return 'editing'
  return 'tool'
 }
 if(['plan','session','steered'].includes(e?.kind))return 'thinking'
 return null
}
function rootsOverlap(a,b){const x=path.resolve(a),y=path.resolve(b),rel=(f,t)=>{const r=path.relative(f,t);return r===''||(!path.isAbsolute(r)&&r!=='..'&&!r.startsWith('..'+path.sep))};return rel(x,y)||rel(y,x)}
function createChatActivity(emit,max=3){
 const active=new Map(),byChat=new Map()
 const scope=r=>({...r.context,provider:r.provider,label:r.label})
 const event=(r,phase,status)=>emit({kind:'agent-work',phase,...scope(r),status})
 function begin({profileId,projectId,chatId,turnId,root,executionRoot=root,write,provider,label,control,branch=false}){
  if(typeof chatId!=='string'||!chatId||typeof root!=='string'||!root||active.has(turnId)||byChat.has(chatId))throw Error('Этот чат уже выполняет задачу.')
  if(active.size>=max)throw Error('Достигнут предел одновременных задач.')
  // A workspace checkpoint cannot identify concurrent writes. A read and
  // a write in the same folder can also observe inconsistent files.
  // Git branch workers get their own folder before entering this registry.
  if([...active.values()].some(t=>rootsOverlap(t.executionRoot,executionRoot)&&(write||t.write)))throw Error('Рабочая папка занята. Повторите отправку, чтобы выбрать отдельную ветку или очередь.')
  const r={write:!!write,provider,label,control,branch,started:false,status:'preparing',action:'preparing',startedAt:Date.now(),updatedAt:Date.now()}
  const context=Object.freeze({profileId,projectId,chatId,turnId,root,executionRoot})
  for(const [key,value] of Object.entries({...context,context}))Object.defineProperty(r,key,{value,enumerable:true})
  active.set(turnId,r);byChat.set(chatId,turnId)
  return r
 }
 function cancelling(r){
  if(!r||active.get(r.turnId)!==r||r.ended||r.status==='stopping')return
  r.status='stopping';event(r,'status',r.status)
 }
 function progress(r,e){
  if(active.get(r.turnId)!==r||r.ended||r.status==='stopping')return false
  if(providerEvent(e))r.updatedAt=Date.now()
  if(!r.started&&providerEvent(e)){r.started=true;r.status=statusOf(e)||'thinking';r.action=r.status;event(r,'start',r.status)}
  else if(r.started){const next=statusOf(e);if(next&&next!==r.status){r.status=next;r.action=next;event(r,'status',next)}}
  return r.started
 }
 function detail(r,event){
  if(!r||active.get(r.turnId)!==r||r.ended||!event||!detailTypes.has(event.type)||!detailPhases.has(event.phase)||typeof event.itemId!=='string'||!(/^[a-zA-Z0-9._:-]{1,120}$/.test(event.itemId)))return
  const rows=r.details??=new Map(),old=rows.get(event.itemId)
  if(old&&['completed','failed'].includes(old.phase)||!old&&rows.size>=240)return
  const row={type:event.type,phase:event.phase,...(detailActions.has(event.action)?{action:event.action}:{}),...(detailStatuses.has(event.status)?{status:event.status}:{})}
  rows.delete(event.itemId);rows.set(event.itemId,row);r.action=event.type;r.updatedAt=Date.now()
 }
 function detailSummary(r){
  const rows=[...(r?.details?.values?.()||[])],activeRows=r&&!r.ended?rows.filter(activeEvent):[]
  return {events:rows.length,active:activeRows.length,current:activeRows.length?{...activeRows.at(-1)}:null,last:rows.length?{...rows.at(-1)}:null}
 }
 function finishProvider(r,status){if(!r||active.get(r.turnId)!==r||r.ended)return;r.ended=true;r.status=status;event(r,'end',status)}
 function end(r,status){
  if(!r||active.get(r.turnId)!==r)return
  finishProvider(r,status);active.delete(r.turnId);byChat.delete(r.chatId)
 }
 function get(chatId,turnId){
  if(turnId){const r=active.get(turnId);return r&&(!chatId||r.chatId===chatId)?r:null}
  const id=byChat.get(chatId);return id?active.get(id)||null:null
 }
 function pick(a={}){
  if(a.turnId||a.chatId)return get(a.chatId,a.turnId)
  return active.size===1?[...active.values()][0]:null
 }
 function items(){return [...active.values()]}
 return {begin,cancelling,progress,detail,detailSummary,finishProvider,end,pick,get,items,count:()=>active.size,first:()=>items().find(r=>!r.branch)?.control||null,hasControl:c=>items().some(r=>r.control===c),stopAll:()=>items().forEach(r=>{try{r.control.stop()}catch{}}),hasRoot:root=>items().some(r=>r.root===root)}
}
module.exports={stableId,createChatActivity,statusOf,providerEvent,rootsOverlap}
