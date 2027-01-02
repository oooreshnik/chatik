'use strict'
const {randomUUID}=require('node:crypto')
const {history}=require('./voice-history')
const {planner}=require('./voice-plan')
const {createRouter,modes}=require('./voice-router')
function desk(deps){
 const {scope,emit,live,snapshot,confirm}=deps
 const store=history(deps)
 let mode='Auto',session=null,choice={},bound='',memo={},started=false
 const clear=()=>{router.invalidate();memo={};session=null;choice={};bound='';store.reset();started=false;mode='Auto'}
 const record=(...args)=>{
  try{store.append(...args)}catch{emit({kind:'voice31:storage-error'})}
 }
 const router=createRouter({
  snapshot:()=>snapshot(choice),confirm,plan:planner(deps),
  emit:data=>emit({kind:'voice31:progress',...data})
 })
 function ready(){
  const k=scope()
  if(!k||k!==bound){clear();if(!k)throw Error('Авторизуйтесь в Pro.');bound=k}
  return k
 }
 function report(result,stamp){
  if(bound!==stamp||scope()!==stamp)return
  if(!['navigate','pending'].includes(result.outcome))record('action',result.message,result)
  emit({kind:'voice31:result',result})
 }
 async function run(req,spoken=false){
  const k=ready()
  if(!spoken)record('user',req.text)
  emit({kind:'voice31:progress',requestId:req.requestId})
  const result=await router.run(req)
  if(bound!==k||scope()!==k)throw Error('Профиль изменился.')
  report(result,k)
  return result
 }
 function flush(role,execute){
  const text=memo[role]?.trim()
  memo[role]=''
  if(!text)return
  record(role,text)
  if(role==='user'&&execute&&session?.dispatcher&&live()?.sessionId===session.id&&
   /(?:^|\s)(?:профил|очеред|задач|чат(?:а|ы|у|ов)?(?=\s|$|[.?!])|проект|статус агента|поставь|уточни|profiles?\b|queue|tasks?\b|chats?\b|projects?\b|agent status)/i.test(text)){
   if(router.pending())return
   const id=randomUUID()
   session.command=id
   session.promise=run({requestId:id,text,mode},true).catch(()=>null)
  }
 }
 function event(e){
  if(!started||!['ready','transcript','text','usage','ended','turn-complete','interrupted'].includes(e.kind)||scope()!==bound)return
  if(e.kind==='ready'){session ={id:e.id,dispatcher:live()?.dispatcher};memo={}}
  if(e.type==='assistant-fallback'){
   if(e.kind==='ended')started=false
   if(e.kind==='text')memo.assistant=((memo.assistant||'')+e.text).slice(0,8000)
   if(e.kind==='usage'||e.kind==='ended')flush('assistant')
   return
  }
  if(e.id!==session?.id)return
  if(e.kind==='transcript'&&['user','assistant'].includes(e.role)){
   if(e.role==='user'&&!memo.user&&!router.pending())session.promise=null
   memo[e.role]=((memo[e.role]||'')+e.text).slice(0,8000)
   if(e.finished)flush(e.role,true)
  }
  if(['ended','turn-complete','interrupted'].includes(e.kind)){
   flush('user',e.kind==='turn-complete');flush('assistant')
   if(e.kind==='ended'){session=null;router.invalidate();started=false}
  }
 }
 function configure(a){
  const v=a.selection
  choice={model:typeof v?.model==='string'?v.model.slice(0,128):'',effort:typeof v?.effort==='string'?v.effort.slice(0,64):''}
  if(modes.includes(a.mode))mode=a.mode
 }
 function start(a){
  if(!scope())return
  ready();configure(a);started=true;memo={};router.invalidate()
 }
 function rebind(){router.invalidate();if(session){session.promise=null;session.command=null}memo={}}
 async function handle(op,v={}){
  const stamp=ready()
  switch(op){
   case 'open':return {...store.view(),mode}
   case 'history':
    if(started||live())throw Error('Сначала завершите разговор.')
    rebind();return store.change(v.action,v.id)
   case 'request':
    if(router.pending())throw Error('Подтвердите или отмените текущее предложение.')
    if(!modes.includes(v.mode)||typeof v.text!=='string'||v.text.length>1500||Object.keys(v).some(k=>!['mode','text','requestId','selection'].includes(k)))throw Error('Проверьте запрос.')
    configure(v)
    return run({mode,text:v.text,requestId:v.requestId})
   case 'mode':
    if(!modes.includes(v.mode))throw Error('Проверьте режим.')
    rebind();mode=v.mode;return true
   case 'cancel':rebind();return true
   case 'diagnostics':return router.diagnostics()
   case 'resolve':{
    try{
     const r=await router.resolve(v.requestId,v.accept)
     if(scope()!==stamp)throw Error()
     report(r,stamp);return r
    }catch{throw Error('Подтверждение недоступно. Проверьте актуальную цель и состояние в командном центре.')}
   }
   default:throw Error('Неизвестная команда.')
  }
 }
 return {handle,event,start,rebind,clear,
  fallbackAsk:text=>{if(started&&bound&&bound===scope())record('user',text)},
  resume:()=>{try{return started&&bound===scope()?store.context():[]}catch{return []}},
  finishFallback(){started=false;memo={}},
  action:(message,r)=>{if(bound&&bound===scope())report({...r,message},bound)},
  async toolResult(id){
   const current=session
   if(!current?.promise||id!==current.id)return null
   const p=current.promise,result=await p
   if(!result||current!==session||p!==current.promise||scope()!==bound)return null
   return {state:result.outcome,message:result.outcome==='observed'?result.message:'Действие не выполнено. Статус в окне Чатика. Дождись явного подтверждения.'}
  }}
}
module.exports={desk}
