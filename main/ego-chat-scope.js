'use strict'
// Chat-specific wrapper around the bounded vendor MCP. The renderer never chooses authority.
// One dedicated TaskSpace at a time: Ego Default cookies are shared, not Nest-isolated.
const {session,DIRECT,DEFAULT,publicURL}=require('./ego-browser-session')
const same=(a,b)=>!!a&&!!b&&['profileId','projectId','chatId','root','windowId','accountStamp'].every(k=>a[k]===b[k])
const sameEnvironment=(a,b)=>!!a&&!!b&&['profileId','projectId','root','windowId','accountStamp'].every(k=>a[k]===b[k])
const valid=s=>s&&s.profileId==='primary'&&['projectId','chatId','root','accountStamp'].every(k=>typeof s[k]==='string'&&s[k].length>0&&s[k].length<=4096)&&Number.isSafeInteger(s.windowId)&&s.windowId>0
const copy=s=>valid(s)?Object.freeze({profileId:s.profileId,projectId:s.projectId,chatId:s.chatId,root:s.root,windowId:s.windowId,accountStamp:s.accountStamp}):null
const need=(v,msg='Сессия Ego недоступна в этом чате.')=>{if(!v)throw Error(msg)}
const keys=(a,list)=>a&&typeof a==='object'&&!Array.isArray(a)&&Object.keys(a).every(k=>list.includes(k))
function createEgoChatScope({scope,confirm=async()=>false,makeSession=session,emit=()=>{},now=Date.now}={}){
 need(typeof scope==='function','Scope adapter required')
 let owner=null,controller=null,probe=null,pending=null,closing=null,revision=0,last=null
 const current=()=>copy(scope()),ownerCurrent=()=>same(owner,current())
 const notice=()=>{try{emit({kind:'ego:chat-state'})}catch{}}
 const update=()=>{const c=current();if(!same(c,last)){if(c||last)revision++;last=c}
  if(owner&&!sameEnvironment(owner,c)){void reset().catch(()=>{});return null}return c}
 const check=(c,t,authority=()=>true)=>need(same(c,current())&&t===revision&&!closing&&authority()===true,'Контекст Ego изменился. Операция не подтверждена.')
 const newController=()=>makeSession({authorized:()=>ownerCurrent()&&!closing,profileId:()=>owner?.profileId??null})
 function state(){
  const c=update(),mine=same(owner,c),base=(mine&&controller?controller:probe||makeSession({authorized:()=>!!c,profileId:()=>c?.profileId??null})).state()
  // Never expose another chat's journal, URL, text, ID, or tool status.
  if(!mine)return {...base,state:'disconnected',connected:false,busy:!!pending||!!owner||!!closing,eligible:!!c&&!owner&&!closing,version:null,profile:null,route:null,protectedRoute:false,journal:[],cleanupConfirmed:null,owned:false,otherChat:!!owner,operations:['discover','connect']}
  return {...base,eligible:!!c,owned:true,otherChat:false,connected:!!base.connected&&!closing,openAllowed:!!base.connected&&!closing}
 }
 async function exclusive(c,fn){
  need(!pending&&!closing,'Другая операция Ego ещё выполняется.')
  const t=revision;let task
  task=Promise.resolve().then(()=>{check(c,t);return fn(t)})
  pending=task;notice()
  try{return await task}finally{if(pending===task)pending=null;notice()}
 }
 async function discover(a={}){
  need(keys(a,[]));const c=update();need(c&&!owner)
  return exclusive(c,async t=>{const p=makeSession({authorized:()=>same(c,current())&&!closing,profileId:()=>c.profileId});probe=p
   try{const r=await p.discover();check(c,t);return r}finally{probe=null}})
 }
 async function connect(a={},authority=()=>true){
  need(keys(a,['profile','route','confirmed'])&&a.profile===DEFAULT&&a.route===DIRECT&&a.confirmed===true)
  const c=update();need(c&&!owner,'Закройте предыдущую сессию Ego в её чате.')
  return exclusive(c,async t=>{
   const accepted=await confirm({action:'connect',chatId:c.chatId,route:DIRECT})
   check(c,t,authority);need(accepted===true,'Подключение Ego отклонено.')
   owner=c;controller=newController();notice()
   try{const r=await controller.connect(a);check(c,t,authority);need(ownerCurrent()&&r.connected);return state()}
   catch(e){await cleanup();throw e}
  })
 }
 async function navigate(a={},source='ui',authority=()=>true){
  need(keys(a,['url','confirmed'])&&a.confirmed===true);const url=publicURL(a.url),c=update();need(same(c,owner)&&controller)
  return exclusive(c,async t=>{const accepted=await confirm({action:'open',url,chatId:c.chatId,source})
   check(c,t,authority);need(accepted===true,'Открытие страницы отклонено.')
   const r=await controller.navigate({url,confirmed:true});check(c,t,authority);need(ownerCurrent());return r})
 }
 async function read(a={},source='ui',authority=()=>true){
  need(keys(a,[]));const c=update();need(same(c,owner)&&controller)
  return exclusive(c,async t=>{
   // Explicit separate disclosure before transferring browser text to a model.
   if(source!=='ui'){const accepted=await confirm({action:'read',chatId:c.chatId,source});check(c,t,authority);need(accepted===true,'Передача текста страницы отклонена.')}
   const r=await controller.read({});check(c,t,authority);need(ownerCurrent()&&r?.untrusted===true);return {url:r.url,title:r.title,snapshot:r.snapshot,untrusted:true}
  })
 }
 async function cleanup(){
  const old=controller;controller=null;owner=null;notice()
  if(old)try{return await old.reset()}catch{return {state:'disconnected',connected:false,cleanupConfirmed:false}}
  return {state:'disconnected',connected:false}
 }
 function reset(){
  if(closing)return closing
  revision++;const old=controller
  // Immediately revoke, don't wait for an in-flight browser script before cancelling it.
  owner=null;controller=null;notice()
  closing=(async()=>{let result
   try{result=old?await old.reset():null}catch{result={cleanupConfirmed:false}}
   if(pending)try{await pending}catch{}
   return {state:'disconnected',connected:false,cleanupConfirmed:result?.cleanupConfirmed??null}
  })().finally(()=>{closing=null;notice()})
  return closing
 }
 function disconnect(a={}){need(keys(a,[]));const c=update();need(same(c,owner));return reset()}
 async function command({action,url,expectedScope,source='voice',authority}={}){
  const c=update();need(same(c,expectedScope)&&['voice','agent'].includes(source)&&typeof authority==='function'&&authority()===true)
  switch(action){
   case 'state':return state()
   case 'connect':return connect({profile:DEFAULT,route:DIRECT,confirmed:true},authority)
   case 'open':return navigate({url,confirmed:true},source,authority)
   case 'read':return read({},source,authority)
   case 'close':return disconnect({})
   default:throw Error('Действие Ego не поддерживается.')
  }
 }
 return {state,discover,connect,navigate,read,disconnect,reset,command,sync:()=>{update();notice()},active:()=>!!owner||!!pending||!!closing}
}
module.exports={createEgoChatScope,same,valid}
