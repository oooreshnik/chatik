'use strict'
// Trusted main-process adapter. No renderer identities, paths, provider credentials or RPC.
const crypto=require('node:crypto')
const {publicReason,reasons}=require('./lease-errors')
const STATES=new Set(['accepted','started','finished','rejected','unknown'])
const bounded=s=>typeof s==='string'&&s.length>0&&s.length<=128
function createProfileCommandReceiver({profileId,available,prove,resolve,launch,control,createChat,now=()=>Date.now(),ttl=300000}){
 let cached=null,generation=0,refreshing=null
 const live=new Map(),pendingStops=new Map(),creating=new Set(),createdCommands=new Set()
 const identity=()=>available()&&cached&&(cached.until>now()||live.size>0)?cached.nonce:null
 function clear(){generation++;cached=null;refreshing=null;for(const rows of pendingStops.values())for(const row of rows)reportSafe(row.report,{state:'unknown',code:'stop-unverified',chatId:row.chatId,turnId:row.turnId});pendingStops.clear()}
 const matchesProof=(proof,nonce)=>!!cached&&identity()===nonce&&cached.proof===proof
 async function refresh(force=false){
  if(!available()){clear();return null}
  if(!force&&identity())return identity()
  if(refreshing)return refreshing
  const g=generation
  const promise=(async()=>{
   let proof=null
   try{proof=await prove()}catch{}
   if(g!==generation||!available())return null
   if(!bounded(proof)){clear();return null}
   cached={proof,nonce:cached?.proof===proof?cached.nonce:crypto.randomUUID(),until:now()+ttl}
   return identity()
  })()
  refreshing=promise
  try{return await promise}finally{if(refreshing===promise)refreshing=null}
 }
 function reportSafe(report,value){if(!STATES.has(value.state))return;try{Promise.resolve(report(value)).catch(()=>{})}catch{}}
 function scoped(cmd){
  if(!available()||Number.isFinite(cmd?.expiresAt)&&cmd.expiresAt<=now()||cmd?.targetProfileId!==profileId||cmd.identity!==identity()||!['start','steer','stop','create-chat'].includes(cmd.kind))return null
  const t=resolve(cmd)
  if(!t||t.projectId!==cmd.projectId||t.chatId!==cmd.chatId||t.provider!=='codex')return null
  if(cmd.kind==='create-chat'){
   if(typeof createChat!=='function'||!bounded(cmd.commandId)||createdCommands.has(cmd.commandId)||t.busy||live.size||creating.size||t.canCreate!==true||cmd.chatId!==null||!['read','write'].includes(cmd.access)||t.access!==cmd.access||typeof cmd.title!=='string'||!cmd.title.trim()||cmd.title!==cmd.title.trim()||cmd.title.length>65||/[\x00-\x1f\x7f]/.test(cmd.title)||cmd.prompt!==undefined&&(typeof cmd.prompt!=='string'||!cmd.prompt.trim()||cmd.prompt.length>12000))return null
  }else if(cmd.kind==='start'){
   if(t.busy||live.size||creating.size||!['read','write'].includes(cmd.access)||t.access!==cmd.access||typeof cmd.prompt!=='string'||!cmd.prompt.trim()||cmd.prompt.length>12000)return null
  }else if(!t.active||t.turnId!==cmd.turnId||cmd.access!=='read')return null
  return t
 }
 async function execute(cmd,report){
  const before=scoped(cmd)
  if(!before)return {state:'rejected',code:'scope-unavailable'}
  if(cmd.kind==='create-chat'){
   if(await refresh(true)!==cmd.identity)return {state:'rejected',code:'identity-changed'}
   const t=scoped(cmd)
   if(!t||t.root!==before.root||t.stamp!==before.stamp)return {state:'rejected',code:'scope-changed'}
   const g=generation
   creating.add(cmd.commandId);createdCommands.add(cmd.commandId)
   while(createdCommands.size>256)createdCommands.delete(createdCommands.values().next().value)
   let created
   try{created=await createChat(cmd,t)}catch(e){return {state:'rejected',code:publicReason(e)||'chat-create-rejected'}}
   finally{creating.delete(cmd.commandId)}
   if(!created||!bounded(created.chatId)||created.projectId!==cmd.projectId||created.root!==t.root)return {state:'unknown',code:'chat-create-unverified'}
   const createdId=created.chatId,hasTask=typeof cmd.prompt==='string'
   if(created.alreadyCreated)return {state:'unknown',chatId:createdId,code:'chat-created-start-unverified'}
   // The chat has already been saved. Never roll it back or create another.
   if(!hasTask)return {state:'finished',chatId:createdId,code:'chat-created'}
   let bound=false
   try{bound=await report({state:'accepted',chatId:createdId,code:'chat-created'})!==false}catch{}
   if(!bound||g!==generation||!available()||identity()!==cmd.identity)return {state:'rejected',chatId:createdId,code:'chat-created-start-rejected'}
   const startCmd={...cmd,kind:'start',chatId:createdId},target=scoped(startCmd)
   if(!target||target.root!==t.root)return {state:'rejected',chatId:createdId,code:'chat-created-start-rejected'}
   const turnId=crypto.randomUUID(),row={chatId:createdId,turnId,started:false,report}
   live.set(turnId,row)
   Promise.resolve().then(()=>launch(startCmd,target,turnId)).then(value=>{
    const verified=value&&STATES.has(value.state)&&!(value.state==='finished'&&!row.started)
    const v=verified?value:{state:row.started?'unknown':'rejected',code:row.started?'terminal-unverified':'chat-created-start-rejected'}
    reportSafe(report,{...v,...(!row.started&&v.state==='rejected'&&!Object.hasOwn(reasons,v.code)?{code:'chat-created-start-rejected'}:{}),chatId:createdId,turnId})
   },e=>reportSafe(report,{state:row.started?'unknown':'rejected',code:row.started?'provider-interrupted':publicReason(e)||'chat-created-start-rejected',chatId:createdId,turnId})).finally(()=>live.delete(turnId))
   return {state:'accepted',chatId:createdId,turnId,code:'chat-created'}
  }
  if(cmd.kind==='start'){
   // No task is dispatched until current provider account proof is revalidated.
   if(await refresh(true)!==cmd.identity)return {state:'rejected',code:'identity-changed'}
   const t=scoped(cmd)
   if(!t||t.root!==before.root||t.stamp!==before.stamp)return {state:'rejected',code:'scope-changed'}
   const turnId=crypto.randomUUID(),row={chatId:t.chatId,turnId,started:false,report}
   live.set(turnId,row)
   const result={state:'accepted',chatId:t.chatId,turnId}
   Promise.resolve().then(()=>launch(cmd,t,turnId)).then(value=>{
    const v=value&&STATES.has(value.state)&&!(value.state==='finished'&&!row.started)?value:{state:row.started?'unknown':'rejected',code:'no-provider-proof'}
    reportSafe(report,{...v,chatId:t.chatId,turnId})
   },e=>reportSafe(report,{state:row.started?'unknown':'rejected',code:row.started?'provider-interrupted':publicReason(e)||'dispatch-rejected',chatId:t.chatId,turnId})).finally(()=>live.delete(turnId))
   return result
  }
  const stopRow=cmd.kind==='stop'?{chatId:before.chatId,turnId:cmd.turnId,report}:null
  if(stopRow){const rows=pendingStops.get(cmd.turnId)||[];rows.push(stopRow);pendingStops.set(cmd.turnId,rows)}
  try{
   const value=await control(cmd,before)
   if(stopRow&&value?.state!=='accepted'){const rows=pendingStops.get(cmd.turnId)||[];pendingStops.set(cmd.turnId,rows.filter(r=>r!==stopRow))}
   return {state:value?.state==='finished'?'finished':value?.state==='accepted'?'accepted':'unknown',code:value?.code||'control-unverified',chatId:before.chatId,turnId:cmd.turnId}
  }catch{if(stopRow){const rows=pendingStops.get(cmd.turnId)||[];pendingStops.set(cmd.turnId,rows.filter(r=>r!==stopRow))}return {state:'rejected',code:'control-unavailable',chatId:before.chatId,turnId:cmd.turnId}}
 }
 function event(data){
  if(data?.kind!=='agent-work')return
  if(data.phase==='end'){
   const rows=pendingStops.get(data.turnId)||[]
   for(const stop of rows)if(stop.chatId===data.chatId)reportSafe(stop.report,{state:'finished',code:data.status==='cancelled'?'stop-confirmed':'task-ended',chatId:stop.chatId,turnId:stop.turnId})
   pendingStops.delete(data.turnId)
  }
  const row=live.get(data.turnId)
  if(!row||data.chatId!==row.chatId)return
  if(data.phase==='start'&&!row.started){row.started=true;reportSafe(row.report,{state:'started',chatId:row.chatId,turnId:row.turnId})}
 }
 function pending(turnId){return live.has(turnId)}
 return {identity,matchesProof,refresh,execute,event,clear,pending}
}
module.exports={createProfileCommandReceiver}
