'use strict'
// A short-lived, in-memory grant for specific reversible UI-only actions.
// No provider send, task cancellation, data changes, peer commands or external actions.
const ACTIONS=Object.freeze(['draft_task','focus_chat','open_preview'])
const TTL=180000,MAX_ACTIONS=8
const fields=['profileId','projectId','chatId','root','sessionId','windowId','accountStamp']
const same=(a,b)=>!!a&&!!b&&fields.every(k=>a[k]===b[k])
const valid=s=>!!s&&fields.every(k=>typeof s[k]==='string'&&s[k].length>0&&s[k].length<=4096)&&(s.dispatcher!==true||s.localOnly===true)
function createVoiceAutoConfirm({scope,scopeReason=()=> 'current-live-chat-required',confirm,allowPreview=()=>false,emit=()=>{},now=Date.now}={}){
 let grant=null,version=0,reason='off'
 const snapshot=()=>{try{const s=scope();return valid(s)?s:null}catch{return null}}
 function publicState(s){return {enabled:!!grant,eligible:!!s,expiresAt:grant?.expiresAt||null,profileId:s?.profileId||null,chatId:s?.chatId||null,allowedActions:[...ACTIONS],reason:grant?'enabled':s?reason:scopeReason(),remaining:grant?.remaining||0}}
 function publish(s){try{emit({kind:'assistant:auto-confirm',state:publicState(s)})}catch{}}
 function revoke(why='off'){version++;const changed=!!grant||reason!==why;grant=null;reason=why;if(changed)publish(snapshot())}
 function check(){
  const s=snapshot()
  if(grant&&(!same(grant.scope,s)||grant.expiresAt<=now()||grant.remaining<=0)){
   const why=!same(grant.scope,s)?'scope-changed':grant.expiresAt<=now()?'expired':'limit-reached'
   grant=null;version++;reason=why;publish(s)
  }
  return s
 }
 function state(){return publicState(check())}
 async function enable(enabled){
  if(typeof enabled!=='boolean')throw Error('Explicit boolean required')
  if(!enabled){revoke('off');return state()}
  const before=check();if(!before)return state()
  if(grant)return state()
  const generation=++version
  const allowed=await confirm({...before,ttl:TTL,maxActions:MAX_ACTIONS,allowedActions:[...ACTIONS]})
  const after=snapshot()
  if(allowed!==true||generation!==version||!same(before,after)){if(generation===version){reason='not-confirmed';publish(after)}return state()}
  grant={scope:{...after},expiresAt:now()+TTL,remaining:MAX_ACTIONS};reason='enabled';publish(after);return state()
 }
 function permits(p,session){
  const s=check()
  if(!grant||!same(grant.scope,s)||!session||session.liveSessionId!==s.sessionId||session.root!==s.root||session.chat!==s.chatId||(session.dispatcher===true&&grant.scope.localOnly!==true)||!p||!ACTIONS.includes(p.action)||p.projectId!==s.projectId||p.chatId!==s.chatId)return false
  if(p.action==='draft_task')return p.agent==='codex'&&p.access==='read'&&typeof p.prompt==='string'&&p.prompt.trim().length>0&&p.prompt.length<=12000
  if(p.action==='open_preview'){try{return allowPreview(p.path,s)===true}catch{return false}}
  return p.action==='focus_chat'
 }
 function use(p,session){if(!permits(p,session))return false;grant.remaining--;if(grant.remaining<=0){grant=null;version++;reason='limit-reached'}publish(snapshot());return true}
 return {state,enable,revoke,permits,use}
}
// Only a narrow existing local preview path may be auto-authorized. The actual
// renderer preview handler still performs its normal scope and content checks.
function safeAutoPreview(root,rel){
 try{
  const fs=require('node:fs'),path=require('node:path')
  if(typeof root!=='string'||!path.isAbsolute(root)||typeof rel!=='string'||!rel||rel.length>2048||path.isAbsolute(rel)||/^[a-z]:|[<>:"|?*#\x00-\x1f\x7f]|%[0-9a-f]{2}/i.test(rel))return false
  const parts=rel.replace(/\\/g,'/').split('/'),secret=/(?:^|[\s._-])(?:secrets?|credentials?|tokens?|passwords?|cookies?|auth|api[-_ ]?keys?|private[-_ ]?keys?|wallets?|vaults?|ssh|gnupg|keyring)(?:$|[\s._-])/i
  if(parts.some(p=>!p||p.startsWith('.')||/[. ]$/.test(p)||secret.test(p)||/^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\..*)?$/i.test(p)))return false
  const ext=path.extname(rel).toLowerCase(),image=['.png','.jpg','.jpeg','.webp'].includes(ext)
  if(!image&&!['.md','.txt'].includes(ext))return false
  const eq=(x,y)=>process.platform==='win32'?x.toLowerCase()===y.toLowerCase():x===y
  const base=path.resolve(root);if(!eq(base,fs.realpathSync.native(base)))return false
  for(let parent=base;;){const s=fs.lstatSync(parent);if(!s.isDirectory()||s.isSymbolicLink()||!eq(fs.realpathSync.native(parent),parent))return false;const next=path.dirname(parent);if(next===parent)break;parent=next}
  let f=base
  for(let i=0;i<parts.length;i++){f=path.join(f,parts[i]);const x=fs.lstatSync(f);if(x.isSymbolicLink()||!eq(fs.realpathSync.native(f),f))return false
   if(i<parts.length-1&&!x.isDirectory())return false
   if(i===parts.length-1&&(!x.isFile()||x.nlink!==1||x.size>(image?2500000:1500000)))return false
  }
  return true
 }catch{return false}
}
module.exports={createVoiceAutoConfirm,safeAutoPreview,ACTIONS,TTL,MAX_ACTIONS}
