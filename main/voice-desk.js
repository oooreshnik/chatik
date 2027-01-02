'use strict'
const {randomUUID}=require('node:crypto')
const {history}=require('./voice-history')
const {planner}=require('./voice-plan')
const {createRouter,modes}=require('./voice-router')
function desk(deps){
 const {scope,emit,live,snapshot,confirm}=deps
 const store=history(deps)
 const receiptPoll=new Map(),receiptClock=deps.receiptClock||Date.now
 let asrTimer,epoch=0,dispatch=false
 let mode='Auto',session=null,choice={},bound='',memo={},started=false
 const clear=()=>{clearTimeout(asrTimer);epoch++;router.invalidate();memo={};session=null;choice={};bound='';store.reset();receiptPoll.clear();started=false;mode='Auto'}
 const record=(...args)=>{
  try{return store.append(...args)}catch{emit({kind:'voice31:storage-error'})}
 }
 const router=createRouter({
  snapshot:()=>snapshot(choice),
  confirm:(step,id,check)=>{
   check()
   if(!store.claim(id))throw Error('Повторная команда')
   return confirm(step,id,check)
  },plan:planner(deps),
  emit:data=>emit({kind:'voice31:progress',...data})
 })
 function ready(){
  const k=scope()
  if(!k||k!==bound){clear();if(!k)throw Error('Авторизуйтесь в Pro.');bound=k}
  return k
 }
 function report(result,stamp,background=false){
  if(bound!==stamp||scope()!==stamp)return
  if(!['navigate','pending'].includes(result.outcome)&&record('action',result.message,{...meta(),...result})===false)return
  emit({kind:'voice31:result',result,background})
 }
 async function run(req,spoken=false){
  const k=ready(),version=epoch,background=!!router.pending()||router.busy()
  if(!spoken)record('user',req.text)
  if(!background)emit({kind:'voice31:progress',requestId:req.requestId})
  const result=await router.run(req)
  if(bound!==k||scope()!==k||version!==epoch)throw Error('Профиль изменился.')
  report(result,k,background)
  return result
 }
 function meta(){
  return session?{providerSession:session.id,generation:session.generation}:{}
 }
 function flush(role,execute=false,interrupted=false){
  const text=memo[role]?.trim(),speech=memo[role+'Speech']
  memo[role]='';delete memo[role+'Speech']
  if(role==='user')clearTimeout(asrTimer)
  if(!text)return
  record(role,text,{...meta(),speechAt:speech?.at,interrupted})
  if(role!=='user'||!execute||!session?.dispatcher||live()?.sessionId!==session.id)return
  if(!/(?:^|\s)(?:профил|очеред|задач|чат(?:а|ы|у|ов)?(?=\s|$|[.?!])|проект|статус агента|агент|поставь|уточни|отмени|выбери|profiles?\b|queue|tasks?\b|chats?\b|projects?\b|agent\b|choose|select|cancel|stop|steer)/i.test(text))return
  // Input transcription can be late. A card shown AFTER speech started
  // must never become the target of an earlier utterance.
  if(/^(?:выбери|choose|select) /i.test(text)){
   if(!speech?.card||speech.card!==deps.cardId?.()){
    const result={outcome:'blocked',message:'Вопрос изменился. Ответьте в карточке текущего чата.'}
    session.promise=Promise.resolve(result);report(result,bound,true);return
   }
  }
  session.command=randomUUID()
  session.promise=run({requestId:session.command,text,mode},true).catch(()=>null)
 }
 function event(e){
  if(!started||!['ready','speech-start','transcript','text','usage','ended','turn-complete','interrupted'].includes(e.kind)||scope()!==bound)return
  if(e.type==='assistant-fallback'){
   if(e.kind==='ended')started=false
   if(e.kind==='text')memo.assistant=((memo.assistant||'')+e.text).slice(0,8000)
   if(e.kind==='usage'||e.kind==='ended')flush('assistant')
   return
  }
  if(e.kind==='ready'&&live()?.sessionId===e.id){
   session={id:e.id,generation:e.generation,dispatcher:live().dispatcher};memo={}
  }
  if(!session||e.id!==session.id)return
  if(e.kind==='speech-start'){
   if(memo.user)flush('user',false,true)
   memo.userSpeech={at:e.at,card:deps.cardId?.()}
   session.lastFinal=null;session.promise=null
  }
  if(e.kind==='transcript'&&['user','assistant'].includes(e.role)){
   const role=e.role
   if(e.finished&&!memo[role]&&session.lastFinal?.role===role&&session.lastFinal.turn===e.turn&&session.lastFinal.text===e.text)return
   if(role==='user'&&!memo.user)session.promise=null
   memo[role+'Speech']??={at:Date.now()}
   memo[role]=((memo[role]||'')+e.text).slice(0,8000)
   if(e.finished){
    session.lastFinal={role,turn:e.turn,text:e.text}
    flush(role,!e.muted)
   }else if(role==='user'){
    clearTimeout(asrTimer)
    const old=session
    asrTimer=setTimeout(()=>{if(session===old&&bound===scope())flush('user',false,true)},3000)
    asrTimer.unref?.()
   }
  }
  if(['ended','turn-complete','interrupted'].includes(e.kind)){
   flush('assistant',false,e.kind!=='turn-complete')
   if(e.kind==='ended'){
    flush('user',false,true);clearTimeout(asrTimer)
    session=null;epoch++;router.invalidate();started=false
   }
  }
 }
 // Reconcile only existing receipts via the main-owned local dispatcher /
 // authenticated peer broker. Unknown is not an invitation to replay.
 function reconcile(){
  const stamp=bound
  if(!stamp||scope()!==stamp||!deps.receipt)return
  const latest=new Map()
  for(const row of store.view().rows)if(row.commandId)latest.set(row.commandId,row)
  const transitions={queued:['accepted','started','finished','rejected','unknown'],accepted:['started','finished','rejected','unknown'],started:['finished','unknown'],unknown:['finished','rejected']}
  const at=receiptClock()
  const pending=[...latest.values()].filter(r=>Object.hasOwn(transitions,r.outcome)&&(!receiptPoll.has(r.commandId)||at-receiptPoll.get(r.commandId)>=(r.outcome==='unknown'?5000:2500)))
  // Oldest attempted first: an unresolved peer cannot starve the receipts
  // of later commands. Bound work and even failed lookups per polling pass.
  pending.sort((a,b)=>(receiptPoll.get(a.commandId)??-Infinity)-(receiptPoll.get(b.commandId)??-Infinity))
  let localProfile
  const owner=()=>{
   if(localProfile===undefined)try{localProfile=snapshot(choice)?.profileId||null}catch{localProfile=null}
   return localProfile
  }
  for(const row of pending.slice(0,16)){
   if(bound!==stamp||scope()!==stamp)return
   const capability={cancel:'stop',append:'steer',new:'start'}[row.kind]
   if(!capability||typeof row.profileId!=='string'||typeof row.chatId!=='string')continue
   receiptPoll.delete(row.commandId);receiptPoll.set(row.commandId,at)
   while(receiptPoll.size>256)receiptPoll.delete(receiptPoll.keys().next().value)
   let r
   try{r=deps.receipt(row.commandId,row.profileId)}catch{continue}
   // Local dispatcher receipts live only in its process. If its old
   // accepted/queued command is missing, never leave it falsely in progress
   // after restart. A missing peer receipt may still arrive; don't guess.
   if(r==null&&row.outcome!=='unknown'&&row.profileId===owner())r={commandId:row.commandId,state:'unknown',code:'local-receipt-unavailable'}
   if(bound!==stamp||scope()!==stamp)return
   if(!r||r.commandId!==row.commandId||!transitions[row.outcome].includes(r.state)||
      r.targetProfileId!==undefined&&r.targetProfileId!==row.profileId||
      r.sourceProfileId!==undefined&&r.sourceProfileId!==owner()||
      r.projectId!==undefined&&r.projectId!==row.workspaceId||
      r.chatId!==undefined&&r.chatId!==row.chatId||
      r.turnId!==undefined&&row.taskId&&r.turnId!==row.taskId||
      r.kind!==undefined&&r.kind!==capability)continue
   const label={accepted:row.kind==='cancel'?'Остановка запрошена':'Команда принята',started:'Задача запущена',finished:({completed:'Задача выполнена',cancelled:'Задача отменена','stop-confirmed':'Остановка подтверждена','task-ended':'Задача завершилась без подтверждения отмены','steer-delivered':'Уточнение доставлено','provider-error':'Ошибка агента'})[r.code==='task-error'?'provider-error':r.code]||'Обработка команды завершена',rejected:'Команда отклонена',unknown:'Исход не подтверждён. Проверьте чат.'}[r.state]
   if(!label)continue
   const target={turnId:row.taskId||r.turnId,profileId:row.profileId,projectId:row.workspaceId,chatId:row.chatId,revision:row.revision}
   report({eventId:r.commandId+'.'+r.state,steps:[{target,capability,kind:row.kind}],outcome:r.state,receipt:{state:r.state,id:r.commandId},message:label+' · '+row.profileId+' / '+row.chatId},stamp,true)
  }
 }
 function configure(a){
  const v=a.selection
  choice={model:typeof v?.model==='string'?v.model.slice(0,128):'',effort:typeof v?.effort==='string'?v.effort.slice(0,64):''}
  if(modes.includes(a.mode))mode=a.mode
 }
 function start(a){
  if(!scope())return
  ready();configure(a);epoch++;dispatch=a.dispatcher===true;started=true;memo={};router.invalidate()
 }
 function rebind(){flush('user',false,true);flush('assistant',false,true);epoch++;router.invalidate();if(session){session.promise=null;session.command=null}memo={}}
 async function handle(op,v={}){
  const stamp=ready()
  switch(op){
   case 'export':{const d=store.view();if(started||live()||v.id!==d.active)throw Error('Диалог изменился.');return d}
   case 'open':reconcile();return {...store.view(),mode}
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
     if(session?.command===v.requestId)session.promise=Promise.resolve(r)
     report(r,stamp);return r
    }catch{throw Error('Подтверждение недоступно. Проверьте актуальную цель и состояние в командном центре.')}
   }
   default:throw Error('Неизвестная команда.')
  }
 }
 return {handle,event,start,rebind,clear,reconcile,
  fallbackAsk:text=>{if(started&&bound&&bound===scope())record('user',text)},
  resume:()=>{
   try{
    if(!started||bound!==scope())return []
    const rows=store.context()
    if(dispatch){
     const ids=snapshot(choice)?.profiles.flatMap(p=>p.projects.flatMap(w=>w.chats.map(c=>c.turnId))).filter(Boolean).slice(0,8)
     if(ids?.length)rows.push({activeTaskIds:ids})
    }
    return rows
   }catch{return []}
  },
  finishFallback(){started=false;memo={}},
  action:(message,r)=>{if(bound&&bound===scope())report({...r,message},bound)},
  async toolResult(id){
   const current=session
   if(!current?.promise||id!==current.id)return null
   const p=current.promise,result=await p
   if(!result||current!==session||p!==current.promise||scope()!==bound)return null
   return {state:result.outcome,message:result.receipt||result.outcome==='observed'?result.message:'Действие не выполнено. Статус в окне Чатика. Дождись явного подтверждения.'}
  }}
}
module.exports={desk}
