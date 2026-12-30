'use strict'
// A distinct account-bound Gemini Live connection for Lite. Never shares Pro
// settings, tools, grants, or conversations. The protected connector is reused.
const {createLiveAssistant}=require('./assistant-live')
const {makeSnapshot}=require('./voice-harness')
const TOOLS=[
 {name:'workspace_status',description:'Read only: factual status of the currently selected Lite chat. No code, paths, or other history.',parameters:{type:'OBJECT',properties:{}}},
 {name:'list_memory',description:'Read matching enabled memory of the selected Lite chat only, with prior explicit permission. No other profiles or chats.',parameters:{type:'OBJECT',properties:{query:{type:'STRING'}},required:['query']}}
]
const OPS=new Set(['assistant:status','assistant:configure','assistant:arm','assistant:start','assistant:audio','assistant:mute','assistant:scope','assistant:stop'])
function createLiteVoice({context,proxy,emit,arm,revoke,readSettings,writeSettings,encrypt,decrypt,memory,connector}){
 let binding=null,owner=null
 const exact=(a,b)=>!!a&&!!b&&a.account===b.account&&a.session===b.session&&a.db===b.db&&a.window===b.window&&a.route===b.route&&a.profileId===b.profileId
 const current=()=>{try{return context()}catch{return null}}
 const bound=()=>{const c=current();return exact(c,binding)&&c.root===binding.root&&c.projectId===binding.projectId&&c.chatId===binding.chatId?c:null}
 const available=()=>exact(current(),owner)&&!!bound()
 const snapshot=()=>{
  const c=bound()
  if(!c||!available())return {bound:false,status:'unknown',task:null,canStop:false,canSteer:false,canReviewContinue:false}
  const out=makeSnapshot({scope:c,chat:c.chat,task:c.task})
  return {...out,canStop:false,canSteer:false,canContinue:false,canReviewContinue:false,recovery:[],recent:[]}
 }
 const scopedSettings=()=>{const v=readSettings(owner)||{};return {...v,assistantLive:{...(v.assistantLive||{}),search:false,completion:false}}}
 const ctl=createLiveAssistant({proxy,allowed:available,emit:e=>{if(e.kind==='ended'||available())emit(e)},arm,revoke,loadSettings:scopedSettings,saveSettings:v=>writeSettings(owner,v),encrypt,decrypt,tools:TOOLS,snapshotScope:snapshot,connector,
  invokeTool:async(name,args,scope)=>{
   const c=bound()
   if(!c||!available()||!ctl.scopeAllowed(scope)||scope.chat!==c.chatId||scope.root!==c.root)throw Error('Lite voice scope changed')
   if(name==='workspace_status'&&Object.keys(args||{}).length===0)return {snapshot:snapshot(),mode:'lite',actions:'unavailable'}
   if(name!=='list_memory'||typeof args?.query!=='string'||Object.keys(args).length!==1||!readSettings(owner)?.assistantLive?.memory)throw Error('Lite voice tool unavailable')
   const words=args.query.toLowerCase().split(/\s+/).filter(w=>w.length>=3).slice(0,12)
   if(!words.length)return {entries:[]}
   return {entries:memory(c).filter(r=>r.enabled&&typeof r.text==='string'&&words.some(w=>r.text.toLowerCase().includes(w))).slice(0,4).map(r=>({text:r.text.slice(0,400)}))}
  }})
 function stop(){ctl.stop();binding=owner=null}
 async function handle(op,v={}){
  if(op==='assistant:stop'){stop();return {ok:true}}
  const c=current();if(!c)throw Error('Lite voice unavailable: protected route or account is not verified')
  if(op==='assistant:lite-bind'){
   if(v.root!==c.root||String(v.chat||'')!==c.chatId||Object.keys(v).some(k=>!['root','chat'].includes(k)))return false
   if(binding&&(!exact(c,binding)||binding.root!==c.root||binding.chatId!==c.chatId))stop()
   binding=c;owner=c;return true
  }
  if(!OPS.has(op))throw Error('This action is unavailable in Lite voice')
  if(op==='assistant:status'||op==='assistant:configure'){
   if(binding&&(!exact(c,binding)||binding.root!==c.root||binding.chatId!==c.chatId))stop()
   // Only the same verified account/window can view or configure settings.
   owner=c;binding=c
   if(op==='assistant:configure'&&(v.dispatcher===true||v.completion===true||v.search===true||Object.keys(v).some(k=>!['key','removeKey','voice','seconds','memory','search','completion'].includes(k))))throw Error('This option is unavailable in Lite voice')
   const status=await ctl.handle(op,v)
   return {...status,lite:true,search:false,completion:false}
  }
  if(!available()){stop();throw Error('Lite voice scope changed')}
  if(v.dispatcher===true)throw Error('Dispatcher unavailable in Lite')
  if(['assistant:start','assistant:scope'].includes(op)&&(v.root!==binding.root||String(v.chat||'')!==binding.chatId))throw Error('Lite voice scope changed')
  return ctl.handle(op,v)
 }
 return {handle,stop,updateContext:()=>{if(owner&&!available())stop();else ctl.updateContext()},active:()=>!!ctl.currentScope()}
}
module.exports={createLiteVoice,TOOLS}
