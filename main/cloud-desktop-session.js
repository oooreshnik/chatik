'use strict'
const crypto=require('node:crypto')
const ORIGIN='https://nd.start-don.ru',PREFIX='/v1/chatik/desktop'
const codeOK=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{43}$/.test(x)
const tokenOK=x=>typeof x==='string'&&x.length>=32&&x.length<=8192&&!/[\u0000-\u0020\u007f]/.test(x)
const profileOK=x=>typeof x==='string'&&x.length>0&&x.length<=160
const unlinked=(reason='Не связан с облачным аккаунтом')=>({linked:false,reason})
function makeDesktopCloudSession({authorized=()=>false,profileId=()=>null,request,load=()=>null,save=()=>{},encrypt,decrypt,now=Date.now}={}){
 let generation=0,live=null,busy=false
 const profile=()=>authorized()&&profileOK(profileId())?profileId():null
 const same=(g,p)=>generation===g&&profile()===p
 const validMeta=x=>x?.linked===true&&Number.isFinite(x.expiresAt)&&x.expiresAt>now()&&x.expiresAt<=now()+8*60*60*1000+60000&&['light','lite','pro'].includes(x.plan)
 const view=x=>({linked:true,expiresAt:x.expiresAt,plan:x.plan,liteEligible:x.liteEligible===true,proEligible:x.proEligible===true})
 function session(){const p=profile();return p&&live?.profile===p&&live.expiresAt>now()?{verified:true,accountId:live.scope,token:live.token}:null}
 function clearLocal(p){++generation;live=null;try{if(p)save(p,null)}catch{}}
 function invalidate(){const p=live?.profile||profileId();clearLocal(profileOK(p)?p:null)}
 function restore(p){if(!p||typeof decrypt!=='function')return null;try{const raw=load(p);if(!raw)return null;const token=decrypt(raw);return tokenOK(token)?token:null}catch{return null}}
 async function fetchJSON(path,method,token,data){
  if(typeof request!=='function')throw Error('Защищённый канал недоступен')
  const opts={method,headers:{Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(20000)}
  if(token)opts.headers.Authorization='Bearer '+token
  if(data!==undefined){opts.headers['Content-Type']='application/json';opts.body=JSON.stringify(data)}
  const response=await request(ORIGIN+PREFIX+path,opts);if(!response?.ok)throw Error('Ответ облачного аккаунта не подтверждён')
  const reader=response.body?.getReader();if(!reader)throw Error('Нет подтверждённого ответа');const chunks=[];let n=0
  try{for(;;){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>32768)throw Error('Ответ слишком большой');chunks.push(Buffer.from(value))}return JSON.parse(Buffer.concat(chunks).toString('utf8'))}catch(err){await reader.cancel().catch(()=>{});throw err}
 }
 function accept(p,token,meta){live={...view(meta),profile:p,token,scope:crypto.createHash('sha256').update(p+'\0'+token).digest('hex')};return view(meta)}
 async function status(){
  const p=profile();if(!p)return unlinked();if(busy)return session()?view(live):unlinked('Проверка связи выполняется')
  const token=live?.profile===p?live.token:restore(p);if(!token)return unlinked();const g=++generation;busy=true
  try{const meta=await fetchJSON('/session','GET',token);if(!same(g,p))return unlinked();if(!validMeta(meta)){clearLocal(p);return unlinked('Сеанс истёк или отозван')}return accept(p,token,meta)}
  catch{if(same(g,p))live=null;return {...unlinked('Связь с аккаунтом не подтверждена; повторите проверку'),hasStored:true}}
  finally{busy=false}
 }
 async function link(code){
  const p=profile();if(!p||!codeOK(code)||busy||typeof encrypt!=='function'||typeof decrypt!=='function')throw Error('Недопустимый код или защищённое хранилище недоступно')
  if(restore(p)||session())throw Error('Сначала отключите прежнюю связь')
  const g=++generation;busy=true
  try{const meta=await fetchJSON('/exchange','POST',null,{code});if(!same(g,p)||!validMeta(meta)||!tokenOK(meta.sessionToken))return unlinked('Связь не подтверждена')
   const encrypted=encrypt(meta.sessionToken);if(!encrypted||encrypted===meta.sessionToken)throw Error('Защищённое хранилище недоступно')
   save(p,encrypted);return accept(p,meta.sessionToken,meta)
  }catch{if(same(g,p))clearLocal(p);return unlinked('Не удалось связать аккаунт. Проверьте код; повторная отправка не автоматическая.')}
  finally{busy=false}
 }
 async function unlink(){
  const p=profile();if(!p||busy)return unlinked('Сеанс не подтверждён')
  const token=live?.profile===p?live.token:restore(p);clearLocal(p);if(!token)return {...unlinked(),revoked:true}
  busy=true;try{await fetchJSON('/logout','POST',token,{});return {...unlinked(),revoked:true}}
  catch{return {...unlinked('Локальная связь удалена. Серверный отзыв не подтверждён.'),revoked:false}}finally{busy=false}
 }
 return {session,status,link,unlink,invalidate}
}
module.exports={makeDesktopCloudSession,ORIGIN,PREFIX}
