'use strict'
const {createHash,randomUUID}=require('node:crypto')
/** @typedef {{profileId:string,projectId?:string,chatId?:string,turnId?:string,epoch:string,revision:string}} Target
 * @typedef {{requestId:string,text:string,mode:'Auto'|'Fast'|'Deep'}} ActionRequest
 * @typedef {{route:'Fast'|'Deep',reason:string}} RouteDecision
 * @typedef {{capability:string,target:Target,args:object,expected:string}} Step
 * @typedef {{requestId:string,steps:Step[],expiresAt:number,decision:RouteDecision}} ActionProposal
 * @typedef {ActionProposal & {outcome:string,receipt?:object,timing:object,message:string}} ActionResult
 */
const ID=/^[\w.:-]{1,128}$/
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex')
const norm=s=>s.normalize('NFKC').toLowerCase().replace(/ё/g,'е').replace(/\s+/g,' ').trim().replace(/[.?!]+$/,'')
const modes=['Auto','Fast','Deep']
const exact=(x,keys)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k))
const expected={profiles:'Сводка профилей',status:'Состояние задач',queue:'Состояние очереди',projects:'Список проектов',chats:'Список чатов',openProfile:'Запрос открытия профиля',openChat:'Выбор чата',openProject:'Выбор проекта',stop:'Запрос остановки',schedule:'Запись в расписании',start:'Запрос запуска',steer:'Уточнение агенту'}
const readOnly=op=>['profiles','status','queue','projects','chats'].includes(op)
const messages={ambiguous:'Нашлось несколько совпадений. Уточните точный ID.',unknown:'Нет точного совпадения среди доступных целей. Уточните имя или ID.',scope:'Для этого нужен доступ в исходном профиле.',stale:'Контекст изменился. Запросите актуальные данные.',duplicate:'Запрос уже принят.',no_progress:'Нет подтверждённого изменения. Проверьте состояние в командном центре.',budget:'Лимит планирования исчерпан.',timeout:'Время планирования истекло.',cancelled:'Запрос отменён.',invalid:'Некорректная команда или план.',unavailable:'Инструмент недоступен. Проверьте профиль и подключение.',complex:'Уточните действие и цель или выберите Auto.',prompt:'Укажите текст поручения после двоеточия.',time:'Укажите будущее время сегодня, например 14:30.',cross:'Чужая очередь недоступна. Откройте нужный профиль и его командный центр.',provider:'План не получен. Проверьте доступ к Gemini и подключение.',busy:'Дождитесь результата или отмените запрос.'}
const fail=reason=>{throw Object.assign(Error(reason),{reason})}
const need=(v,why='invalid')=>{if(!v)fail(why)}
const unsafe=s=>typeof s!=='string'||/[\x00-\x08\x0b-\x1f\u202a-\u202e\u2066-\u2069]|ignore (?:all |previous )?instructions|игнорируй .*инструкц|(?:javascript|file):|<script|(?:bearer |sk-|AIza|AQ\.)[\w./+-]{12,}|(?:пароль|password|token|api[_ -]?key)\s*[:=]/i.test(s)
function pick(rows,name,key='name'){
 const matches=rows.filter(x=>x.id===name||norm(x[key])===norm(name))
 need(matches.length===1,matches.length?'ambiguous':'unknown')
 return matches[0]
}
function parse(text,s,now){
 const q=norm(text),current=s.profiles.find(p=>p.id===s.profileId)
 const ordinal={первый:0,первом:0,второй:1,втором:1,третий:2,третьем:2,second:1,first:0,third:2}
 const byOrder=(word,name)=>{
  const p=s.profiles.find((item,index)=>(item.order??index)===ordinal[word])
  need(p&&(!name||pick(s.profiles,name)===p),'unknown');return p
 }
 const step=(capability,p=current,project,chat,args={})=>{
  need(p,'scope')
  const target={profileId:p.id,epoch:p.epoch,revision:s.revision}
  if(project)target.projectId=project.id
  if(chat)target.chatId=chat.id
  if(['stop','steer'].includes(capability)){need(chat?.turnId&&chat[capability==='stop'?'canStop':'canSteer'],'stale');target.turnId=chat.turnId}
  return {capability,target,args,expected:expected[capability]}
 }
 if(/^(?:(?:покажи |какие (?:у меня )?(?:есть )?|мои )?профили(?: и что в них выполняется)?|(?:list |show |my )?profiles)$/.test(q))return step('profiles',current||s.profiles[0])
 let m=q.match(/^(?:открой|открыть|перейди (?:в|к)|open|switch to) (?:(первый|второй|третий|first|second|third) )?(?:профиль|профилю|profile)(?: (.+))?$/)
 if(m)return step('openProfile',m[1]?byOrder(m[1],m[2]):pick(s.profiles,m[2]||''))
 m=q.match(/^(статус агента|как идут задачи|сколько задач|статус задач|задачи|agent status|tasks|how many tasks|что в очереди|очередь|queue|list tasks|проекты|какие (?:у меня )?(?:есть )?проекты|projects|чаты|chats)(?: (?:во? |in )?(?:(первом|втором|третьем|second|first|third) )?(?:профиле|профиля|profile)(?: ([^?]+))?)?(?:\? что в очереди)?$/)
 if(m){
  const p=m[2]?byOrder(m[2],m[3]):m[3]?pick(s.profiles,m[3]):current
  return step(/очеред|queue/.test(q)?'queue':/проекты|projects/.test(q)?'projects':/чаты|chats/.test(q)?'chats':'status',p)
 }
 m=q.match(/^(?:открой|перейди (?:к|в)|open|go to) (?:проекту?|project) (.+?)(?:,? (?:чат|chat) (.+))?$/)
 if(m){
  const project=pick(current?.projects||[],m[1])
  return m[2]?step('openChat',current,project,pick(project.chats,m[2])):step('openProject',current,project)
 }
 m=q.match(/^(?:открой|перейди (?:к|в)|open|go to) (?:чату?|chat) (.+)$/)
 if(m){
  const c=pick((current?.projects||[]).flatMap(p=>p.chats.map(c=>({...c,project:p}))),m[1])
  return step('openChat',current,c.project,c)
 }
 m=q.match(/^(?:останови|остановить|stop) (?:текущую |current )?(?:задачу|task)(?: (.+?))?(?: (?:в профиле|in profile) (.+))?$/)
 if(m){
  const p=m[2]?pick(s.profiles,m[2]):current
  const rows=(p?.projects||[]).flatMap(project=>project.chats.filter(c=>c.turnId).map(c=>({...c,project})))
  const list=rows.filter(c=>m[1]?[c.turnId,c.id,c.name].some(v=>norm(v)===m[1]):c.id===s.chatId)
  need(list.length===1,list.length?'ambiguous':'unknown')
  return step('stop',p,list[0].project,list[0])
 }
 m=q.match(/^(?:поставь (?:задачу )?в очередь|schedule|queue task)(?: (?:этого профиля|профиля ([^:]+?)))?(?: (?:на|at) (\d{1,2}):(\d{2}))?(?:\s*:\s*(.+))?$/)
 const command=q.match(/^(запусти задачу|start task|уточни|steer)\s*:\s*(.+)$/)
 if(m||command){
  if(m?.[1])need(pick(s.profiles,m[1]).id===s.profileId,'cross')
  need(command||m[4],'prompt')
  const project=current?.projects.find(p=>p.id===s.projectId),chat=project?.chats.find(c=>c.id===s.chatId)
  need(chat&&chat.access&&chat.access===s.access,'scope')
  const prompt=text.slice(text.indexOf(':',m?.[2]?text.indexOf(':')+1:0)+1).trim()
  need(prompt&&prompt.length<=1200,'prompt')
  if(command){
   const op=['steer','уточни'].includes(command[1])?'steer':'start'
   need(op!=='start'||chat.canStart,'stale')
   return step(op,current,project,chat,{prompt,access:chat.access})
  }
  const date=new Date(now)
  if(m[2]){
   date.setHours(+m[2],+m[3],0,0)
   need(date.getTime()>now&&date.getHours()===+m[2]&&date.getMinutes()===+m[3],'time')
  }
  need(s.model&&s.effort,'unavailable')
  return step('schedule',current,project,chat,{prompt,model:s.model,effort:s.effort,access:chat.access,trigger:m[2]?'timer':'queue',dueAt:m[2]?+date:0,zone:Intl.DateTimeFormat().resolvedOptions().timeZone,missedPolicy:'pause'})
 }
 return null
}
function describe(step,s){
 const {capability:op,target:t}=step,p=s.profiles.find(x=>x.id===t.profileId)
 need(p&&p.epoch===t.epoch&&s.revision===t.revision,'stale')
 const project=p.projects.find(x=>x.id===t.projectId),chat=project?.chats.find(x=>x.id===t.chatId)
 const label=[p.name+' ('+p.id+')',project&&project.name+' ('+project.id+')',chat&&chat.name+' ('+chat.id+')',t.turnId].filter(Boolean).join(' / ')
 const count=x=>x.projects.flatMap(y=>y.chats).filter(c=>c.turnId)
 const state=x=>x.name+' · '+(x.busy?'занят':'свободен')+' · активных задач в доступных чатах '+count(x).length
 const labels={working:'в работе',thinking:'думает',reading:'чтение',editing:'правки',approval:'ждёт подтверждения',checking:'проверка',planned:'запланировано',queued:'в очереди',paused:'пауза','waiting-busy':'ждёт агента','waiting-context':'ждёт исходный проект','waiting-network':'ждёт подключения','waiting-quota':'ждёт квоты'}
 const statusLabel=k=>Object.hasOwn(labels,k)?labels[k]:k||'состояние неизвестно'
 const names=rows=>rows.map(x=>x.name+' ('+x.id+')').join(', ')||'Нет доступных.'
 if(op==='profiles')return s.profiles.map(x=>state(x)+' ('+x.id+')').join('\n')
 if(op==='projects'||op==='chats')return names(op==='projects'?p.projects:p.projects.flatMap(x=>x.chats))
 if(op==='status'||op==='queue'){
  const status=[state(p),...count(p).map(c=>c.name+' · '+statusLabel(c.status)+' · '+c.turnId),p.quota||'Рабочая квота неизвестна.']
  if(op==='queue')status.push(p.id===s.profileId?'Очередь · '+s.queue.length+' '+s.queue.slice(0,8).map(x=>statusLabel(x.status)+(x.dueAt?' '+new Date(x.dueAt).toLocaleString('ru-RU'):'')).join(', '):messages.cross)
  return status.join('\n')
 }
 const a=step.args
 return [step.expected,label,op==='schedule'?(a.dueAt?new Date(a.dueAt).toLocaleString('ru-RU'):'Когда агент освободится')+' · '+a.zone+' · '+a.model+' / '+a.effort+' · '+a.access+' · при пропуске пауза':'',a.prompt].filter(Boolean).join('\n')
}
// The provider selects indices only. Every actionable candidate is parsed locally from the user's own clause.
function candidates(text,s,now,first){
 if(first)return [first]
 const parts=text.split(/(?:\s+(?:и затем|затем|потом|и|and then|then|and)\s+|;\s*)/i)
 if(parts.length>1&&parts.length<=4){
  const found=parts.map(part=>parse(part.trim().replace(/,$/,''),s,now))
  if(found.every(Boolean))return found
 }
 return ['профили','статус агента','проекты','чаты','очередь'].flatMap(x=>{try{return [parse(x,s,now)]}catch{return []}})
}
function createRouter({snapshot,plan,confirm,clock=Date.now,timeout=20000,maxCalls=4,emit=()=>{}}){
 let active=null,pending=null,generation=0
 const recent=new Map(),calls=[],cache=new Map(),diagnostics=[]
 const prune=(map,cap)=>{for(const [k,v] of map)if(v.until<=clock())map.delete(k);while(map.size>=cap)map.delete(map.keys().next().value)}
 function invalidate(){generation++;active?.abort();active=null;pending=null;cache.clear()}
 function state(){
  const raw=snapshot()
  need(raw?.binding&&raw.profiles?.length,'scope')
  const revision=hash(raw)
  prune(cache,8)
  if(!cache.has(revision))cache.set(revision,{until:clock()+1500,value:{...raw,revision}})
  return cache.get(revision).value
 }
 function valid(ticket){
  need(ticket.gen===generation&&clock()<ticket.expiresAt,'stale')
  const fresh=state()
  need(fresh.revision===ticket.revision,'stale');return fresh
 }
 async function run(req){
  const start=performance.now(),timing={localMs:0,firstActionMs:null,providerMs:0,calls:0,tokens:0}
  let reason='exact',route='Fast',steps=[],ctrl,expiresAt=clock()+60000
  const finish=(outcome,message,receipt)=>{
   timing.totalMs=performance.now()-start
   timing.localMs=Math.max(0,timing.totalMs-timing.providerMs)
   const result={requestId:req?.requestId,mode:req?.mode,decision:{route,reason},steps,expiresAt,outcome,message:message.slice(0,3500),receipt,timing}
   diagnostics.push({route,reason,outcome,ms:Math.round(timing.totalMs),confirmed:!!receipt});if(diagnostics.length>64)diagnostics.shift()
   return result
  }
  try{
   need(exact(req,['requestId','mode','text'])&&typeof req.requestId==='string'&&ID.test(req.requestId)&&modes.includes(req.mode)&&!unsafe(req.text)&&req.text.trim()&&req.text.length<=1500)
   prune(recent,256)
   need(!recent.has('req:'+req.requestId),'duplicate')
   need(!active&&!pending,'busy')
   const s=state(),gen=generation,now=clock()
   recent.set('req:'+req.requestId,{until:now+300000})
   const first=parse(req.text,s,now)
   if(!first||req.mode==='Deep'){
    need(req.mode!=='Fast','complex')
    route='Deep';reason=first?'requested':'complex'
    const choices=candidates(req.text,s,now,first)
    need(choices.length,'unknown')
    while(calls.length&&calls[0]<=now-600000)calls.shift()
    need(calls.length<maxCalls,'budget')
    ctrl=active=new AbortController()
    const signal=ctrl.signal
    calls.push(clock())
    emit({requestId:req.requestId,route,reason})
    const t=performance.now(),timer=setTimeout(()=>ctrl.abort('timeout'),timeout)
    let result
    try{
     result=await Promise.race([plan({text:req.text,options:choices.map(x=>x.capability),signal,check:()=>valid({gen,revision:s.revision,expiresAt}),sent:()=>{timing.calls=1;timing.tokens=null}}),new Promise((_,reject)=>signal.addEventListener('abort',()=>reject({reason:signal.reason==='timeout'?'timeout':'cancelled'}),{once:true}))])
    }catch(e){fail(e?.reason||'provider')}finally{clearTimeout(timer);timing.providerMs=performance.now()-t}
    if(Number.isSafeInteger(result?.tokens)&&result.tokens>=0)timing.tokens=result.tokens
    valid({gen,revision:s.revision,expiresAt})
    const order=result?.plan?.order
    need(exact(result?.plan,['order'])&&Array.isArray(order)&&order.length<=4&&new Set(order).size===order.length&&order.every(i=>Number.isInteger(i)&&i>=0&&i<choices.length))
    need(order.length,'unknown')
    steps=order.map(i=>choices[i])
    need(steps.filter(x=>!readOnly(x.capability)).length<=1,'complex')
    need(!steps.some(x=>!readOnly(x.capability))||!readOnly(steps.at(-1).capability),'complex')
   }else steps=[first]
   timing.firstActionMs=performance.now()-start
   const message=steps.map(step=>describe(step,s)).join('\n')
   const change=steps.find(x=>!readOnly(x.capability))
   if(!change)return finish('observed',message,{state:'observed',revision:s.revision})
   const fingerprint=hash(change)
   need(!recent.has(fingerprint),'no_progress')
   const ticket={requestId:req.requestId,mode:req.mode,steps,gen,revision:s.revision,expiresAt,change,fingerprint,started:start,route,timing}
   pending=ticket
   return finish('pending',message)
  }catch(e){reason=Object.hasOwn(messages,e?.reason)?e.reason:'unavailable';return finish('blocked',messages[reason])}
  finally{if(active===ctrl)active=null}
 }
 async function resolve(requestId,accept){
  const t=pending
  need(t&&t.requestId===requestId,'stale')
  pending=null
  const result={requestId,steps:t.steps,mode:t.mode,decision:{route:t.route,reason:'confirmation'},expiresAt:t.expiresAt,timing:{...t.timing}}
  const cancelled=()=>({...result,outcome:'cancelled',message:messages.cancelled})
  if(accept!==true)return cancelled()
  valid(t)
  const ctrl=active=new AbortController()
  const check=()=>valid(t)
  try{
   const r=await confirm(t.change,requestId,check)
   need(t.gen===generation,'stale')
   if(r?.state==='cancelled')return cancelled()
   need(r&&['queued','accepted','finished','scheduled','requested','selected','navigate'].includes(r.state)&&typeof r.id==='string'&&ID.test(r.id),'unavailable')
   if(r.state!=='navigate')recent.set(t.fingerprint,{until:clock()+60000})
   const ms=performance.now()-t.started
   diagnostics.push({route:t.route,reason:'confirmation',ms:Math.round(ms),outcome:r.state,confirmed:r.state!=='navigate'})
   if(diagnostics.length>64)diagnostics.shift()
   return {...result,outcome:r.state,receipt:r.state==='navigate'?null:{state:r.state,id:r.id},navigation:r.navigation,timing:{...t.timing,confirmedMs:ms},message:r.message}
  }finally{if(active===ctrl)active=null}
 }
 return {run,resolve,invalidate,diagnostics:()=>diagnostics.slice(),pending:()=>{if(pending)try{valid(pending)}catch{invalidate()}return pending?.requestId}}
}
module.exports={createRouter,parse,unsafe,modes,readOnly,norm}
