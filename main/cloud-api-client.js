'use strict'
// Only the fixed hosted Chatik namespace. Desktop receives an independently
// verified account session from main, never license/HWID, renderer or proxy secrets.
const crypto=require('node:crypto')
const ORIGIN='https://nd.start-don.ru',PREFIX='/v1/chatik/mobile/cloud/v1'
const UNAVAILABLE={available:false,modes:[],uploads:false}
const bounded=(x,n)=>typeof x==='string'&&x.length>0&&x.length<=n&&!/[\u0000-\u001f\u007f]/.test(x)
const id=x=>bounded(x,256)&&/^[A-Za-z0-9._:-]+$/.test(x),uid=x=>id(x)&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x)
const query=x=>encodeURIComponent(x)
function plain(a,keys){if(!a||Object.getPrototypeOf(a)!==Object.prototype||Object.keys(a).some(k=>!keys.includes(k)))throw Error('Недопустимый запрос облака')}
function need(ok){if(!ok)throw Error('Недопустимый запрос облака')}
function requestPlan(op,a){
 switch(op){
 case 'cloud:capabilities':plain(a,[]);return ['GET','/capabilities']
 case 'cloud:projects':plain(a,[]);return ['GET','/projects']
 case 'cloud:chats':plain(a,['projectId']);need(id(a.projectId));return ['GET','/chats?projectId='+query(a.projectId)]
 case 'cloud:create-chat':plain(a,['projectId','title','requestId']);need(id(a.projectId)&&bounded(a.title,120)&&uid(a.requestId));return ['POST','/chats',{projectId:a.projectId,title:a.title,requestId:a.requestId}]
 case 'cloud:messages':plain(a,['chatId']);need(id(a.chatId));return ['GET','/chats/'+query(a.chatId)+'/messages']
 case 'cloud:jobs':plain(a,['chatId']);need(id(a.chatId));return ['GET','/jobs?chatId='+query(a.chatId)]
 case 'cloud:create-job':plain(a,['projectId','chatId','prompt','mode','requestId']);need(id(a.projectId)&&id(a.chatId)&&typeof a.prompt==='string'&&a.prompt.trim()&&a.prompt.length<=12000&&!a.prompt.includes('\0')&&['lite','pro'].includes(a.mode)&&uid(a.requestId));return ['POST','/jobs',{projectId:a.projectId,chatId:a.chatId,prompt:a.prompt,mode:a.mode,requestId:a.requestId}]
 case 'cloud:job':case 'cloud:cancel-job':case 'cloud:events':case 'cloud:artifacts':
  plain(a,op==='cloud:events'?['jobId','after']:['jobId']);need(id(a.jobId));{
   const base='/jobs/'+query(a.jobId)
   if(op==='cloud:events'){need(Number.isSafeInteger(a.after)&&a.after>=0);return ['GET',base+'/events?after='+a.after]}
   if(op==='cloud:cancel-job')return ['POST',base+'/cancel',{}]
   return ['GET',base+(op==='cloud:artifacts'?'/artifacts':'')]
  }
 case 'cloud:download-artifact':plain(a,['artifactId']);need(id(a.artifactId));return ['GET','/artifacts/'+query(a.artifactId)]
 default:throw Error('Неизвестная команда облака')
 }
}
async function readBounded(response,max){if(!response.body?.getReader)throw Error('Некорректный ответ облачного сервера');const reader=response.body.getReader(),chunks=[];let size=0;try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>max)throw Error('Ответ облака слишком большой');chunks.push(Buffer.from(value))}return Buffer.concat(chunks,size)}catch(err){await reader.cancel().catch(()=>{});throw err}}
function makeCloudClient({session=()=>null,authorized=()=>false,request,saveArtifact}={}){
 let knownSession=null,artifactMap=new Map()
 const get=()=>{const s=authorized()&&session();return s&&bounded(s.accountId,256)&&bounded(s.token,8192)&&s.verified===true?s:null}
 const equal=(a,b)=>a&&b&&a.accountId===b.accountId&&a.token===b.token
 const clear=()=>{knownSession=null;artifactMap.clear()}
 async function dispatch(op,a={}){
  const [method,suffix,data]=requestPlan(op,a),s=get()
  if(!s||typeof request!=='function'){clear();if(op==='cloud:capabilities')return {...UNAVAILABLE};throw Error('Нет подтверждённого облачного сеанса')}
  if(!equal(knownSession,s)){clear();knownSession=s}
  const still=()=>equal(s,get())&&equal(s,knownSession)
  // Never send a request without a main-owned protected transport and scoped token.
  const opts={method,headers:{Authorization:'Bearer '+s.token,Accept:op==='cloud:download-artifact'?'application/octet-stream':'application/json'},redirect:'error',signal:AbortSignal.timeout(30000)}
  if(data!==undefined){opts.headers['Content-Type']='application/json';opts.body=JSON.stringify(data)}
  if(op==='cloud:download-artifact'){
   const aMeta=artifactMap.get(a.artifactId);if(!aMeta||typeof saveArtifact!=='function')throw Error('Артефакт не подтверждён для текущего сеанса')
   const response=await request(ORIGIN+PREFIX+suffix,opts);if(!response?.ok||!still())throw Error('Артефакт недоступен')
   const bytes=await readBounded(response,Math.min(aMeta.size,25*1024*1024)+1)
   if(!still()||bytes.length!==aMeta.size||crypto.createHash('sha256').update(bytes).digest('hex')!==aMeta.sha256.toLowerCase())throw Error('Целостность артефакта не подтверждена')
   return saveArtifact({name:aMeta.name,bytes,stillAuthorized:still})
  }
  try{
   const response=await request(ORIGIN+PREFIX+suffix,opts)
   if(!still())throw Error('Облачный сеанс изменился')
   if(!response?.ok)throw Error('Облачный сервер не подтвердил запрос ('+(Number.isInteger(response?.status)?response.status:'нет статуса')+')')
   const value=JSON.parse((await readBounded(response,2*1024*1024)).toString('utf8'))
   if(!still())throw Error('Облачный сеанс изменился')
   if(op==='cloud:artifacts'){
    for(const f of Array.isArray(value?.artifacts)?value.artifacts:[])if(id(f.artifactId)&&bounded(f.name,180)&&!/[\\/:*?"<>|]/.test(f.name)&&!/^\.{1,2}$/.test(f.name)&&Number.isSafeInteger(f.size)&&f.size>=0&&f.size<=25*1024*1024&&/^[a-f0-9]{64}$/i.test(f.sha256))artifactMap.set(f.artifactId,{name:f.name,size:f.size,sha256:f.sha256})
    if(artifactMap.size>500)artifactMap.clear()
   }
   return value
  }catch(err){if(!still())clear();if(op==='cloud:capabilities')return {...UNAVAILABLE};throw Error('Облачный запрос не подтверждён')}
 }
 return {dispatch,clear}
}
module.exports={makeCloudClient,requestPlan,ORIGIN,PREFIX}
