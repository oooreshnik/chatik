// One shared clock/de-duplicated metadata check for all quota cards.
// This controller NEVER sends/retries the original user prompt.
import './quota-card.css'
const labels={codex:'Codex',claude:'Claude Code',light:'Чатик Light'}
const titles={usage:'Лимит исчерпан',rate:'Провайдер ограничил запросы',spend:'Достигнут лимит расходов'}
const statusText={checking:'Проверяю состояние лимитов…',available:'Провайдер подтвердил доступность квоты.',blocked:'Провайдер пока не подтвердил восстановление.',unknown:'Доступность не подтверждена.',failed:'Не удалось проверить. Можно повторить вручную.', 'account-changed':'Аккаунт изменился. Исходный лимит подтвердить нельзя.', 'current-account-available':'У текущего аккаунта есть доступная квота. Исходный аккаунт не подтверждён.'}
const formatTime=t=>new Intl.DateTimeFormat('ru-RU',{year:'numeric',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',timeZoneName:'short'}).format(new Date(t))
const timeValue=x=>Number.isSafeInteger(x)&&x>=946684800000&&x<4102444800000?x:null
export function countdown(resetAt,now=Date.now()){
 if(!timeValue(resetAt))return null
 const seconds=Math.max(0,Math.ceil((resetAt-now)/1000))
 const d=Math.floor(seconds/86400),h=Math.floor(seconds%86400/3600),m=Math.floor(seconds%3600/60),s=seconds%60
 const p=x=>String(x).padStart(2,'0')
 return {seconds,text:(d?d+' д · ':'')+p(h)+':'+p(m)+':'+p(s),due:seconds===0}
}
export function normalizeStop(m){
 const raw=m?.limitStop
 if(m?.role!=='assistant'||!m.error||m.cancelled||!raw||raw.version!==1||raw.terminal!==true||
  typeof raw.id!=='string'||!/^[a-f0-9-]{36}$/i.test(raw.id)||!Object.hasOwn(labels,raw.provider)||!Object.hasOwn(titles,raw.kind)||raw.provider!==m.provider)return null
 return {id:raw.id,provider:raw.provider,kind:raw.kind,code:typeof raw.code==='string'?raw.code.slice(0,100):'',source:typeof raw.source==='string'?raw.source.slice(0,100):'',
  resetAt:timeValue(raw.resetAt),period:typeof raw.period==='string'?raw.period.slice(0,90):null,observedAt:timeValue(raw.observedAt),
  details:typeof raw.details==='string'&&raw.details?raw.details.slice(0,900):'',
  windows:Array.isArray(raw.windows)?raw.windows.slice(0,4):[]}
}
const el=(tag,cls='',text='')=>{const x=document.createElement(tag);if(cls)x.className=cls;if(text)x.textContent=text;return x}
const button=(text,cls='')=>{const b=el('button',cls,text);b.type='button';return b}
export function createQuotaCards({recheck,canCheck=()=>false,canSchedule=()=>false,openLimits=()=>{},openSchedule=()=>{},now=Date.now}={}){
 const mounted=new Set(),pending=new Map(),checked=new Map(),autoTried=new Set()
 let timer=null,disposed=false
 const stopClock=()=>{if(timer!==null)clearTimeout(timer);timer=null}
 function remember(key,value){
  checked.delete(key);checked.set(key,value)
  while(checked.size>100)checked.delete(checked.keys().next().value)
 }
 function show(r){
  const cur=r.current,clock=countdown(cur.resetAt,now())
  r.card.dataset.status=cur.status||'limit'
  const visuallyActive=cur.status==='available'
  r.title.textContent=visuallyActive?'Ограничение снято':titles[r.meta.kind]
  r.sub.textContent=visuallyActive?'На момент проверки лимит допускает новые запросы.':r.meta.kind==='usage'?'Провайдер остановил этот запрос по квоте.':r.meta.kind==='rate'?'Это ограничение частоты, не обязательно лимит подписки.':'Провайдер ограничил расходы. Автоматический сброс не гарантирован.'
  r.count.textContent=visuallyActive?'Доступно':clock?clock.text:'—'
  r.when.textContent=visuallyActive?'':cur.resetAt?'Сброс по данным провайдера: '+formatTime(cur.resetAt):'Провайдер не сообщил время сброса.'
  r.when.hidden=visuallyActive
  let message=statusText[cur.status]||''
  if(!message&&clock?.due)message=r.meta.provider==='claude'?'Время сброса наступило. Доступность не подтверждена; можно открыть штатные лимиты Claude.':'Указанное время наступило. Доступность ещё не подтверждена.'
  if(cur.checkedAt)message+=(message?' · ':'')+'Проверено '+new Date(cur.checkedAt).toLocaleTimeString('ru-RU')
  if(r.status.textContent!==message)r.status.textContent=message
  // Buttons only expose explicit user actions. No implicit scheduler entries
  // or request retries are ever created by card state transitions.
  const allowed=!!canCheck(r.meta,r.context)
  r.check.hidden=r.meta.provider==='claude'
  r.check.disabled=!allowed||cur.status==='checking'
  r.check.textContent=cur.status==='checking'?'Проверяю…':'Проверить лимит'
  r.schedule.hidden=r.meta.provider!=='codex'||r.meta.kind!=='usage'||!canSchedule(r.meta,r.context)
  r.schedule.disabled=cur.status==='account-changed'
  r.footer.textContent=r.meta.provider==='claude'?'Штатная проверка CLI может расходовать квоту; автоматически не запускаю.':'Проверка лимита не повторяет задачу.'
  r.resumeNote.textContent=(r.elapsed===null?'':('До остановки: '+r.elapsed+' · '))+'Предыдущая задача не отправится снова автоматически. Проверьте уже выполненные действия перед повтором.'
 }
 async function check(r,automatic=false){
  if(disposed||r.meta.provider==='claude'||!canCheck(r.meta,r.context)||!recheck)return
  const key=r.meta.id,current=r.current
  if(automatic){
   const guard=key+':'+String(current.resetAt)
   if(autoTried.has(guard))return
   autoTried.add(guard);while(autoTried.size>140)autoTried.delete(autoTried.values().next().value)
  }
  let promise=pending.get(key)
  r.current={...current,status:'checking'}
  show(r)
  if(!promise){
   promise=Promise.resolve().then(()=>recheck(r.meta,r.context)).then(value=>{
    const checkedAt=timeValue(value?.checkedAt)||now()
    const status=Object.hasOwn(statusText,value?.status)?value.status:'unknown'
    const resetAt=status==='blocked'?timeValue(value?.resetAt):status==='available'||status==='current-account-available'||status==='account-changed'?null:current.resetAt
    const next={status,resetAt,checkedAt}
    remember(key,next);return next
   },()=>{const next={status:'failed',resetAt:current.resetAt,checkedAt:now()};remember(key,next);return next}).finally(()=>pending.delete(key))
   pending.set(key,promise)
  }
  const next=await promise
  // If navigation occurred while checking, never mutate another card/context.
  if(r.card.isConnected){r.current=next;show(r)}
 }
 function tick(){
  timer=null;if(disposed||document.hidden)return
  for(const r of mounted){
   if(!r.card.isConnected){mounted.delete(r);continue}
   const previous=r.current
   const cached=checked.get(r.meta.id)
   if(cached&&cached!==previous&&previous.status!=='checking')r.current=cached
   show(r)
   const nowDue=countdown(r.current.resetAt,now())?.due
   const auto=nowDue&&r.context.isCurrent?.()===true&&r.meta.provider!=='claude'&&['limit','blocked'].includes(r.current.status)&&canCheck(r.meta,r.context)
   if(auto)check(r,true)
  }
  if(mounted.size)timer=setTimeout(tick,1000-(now()%1000)||1000)
 }
 function wake(){stopClock();if(!disposed&&!document.hidden)tick()}
 document.addEventListener('visibilitychange',wake)
 function card(message,context={}){
  const meta=normalizeStop(message);if(!meta)return null
  const card=el('section','chatikQuotaCard')
  card.setAttribute('aria-label',titles[meta.kind]+' · '+labels[meta.provider])
  const header=el('header','quotaHead')
  const art=el('div','quotaMascot');art.setAttribute('aria-hidden','true')
  const img=el('img');img.src='bird.svg';img.alt='';img.width=64;img.height=64
  art.append(img,el('span','quotaOrbit'),el('span','quotaSpark'))
  const copy=el('div','quotaCopy'),badge=el('small','quotaBadge',labels[meta.provider]+(meta.period?' · '+meta.period:'')),title=el('h3','quotaTitle'),sub=el('p','quotaSub')
  copy.append(badge,title,sub);header.append(art,copy)
  const meter=el('div','quotaCountdown'),count=el('strong','quotaTime')
  count.setAttribute('role','timer');count.setAttribute('aria-live','off')
  const when=el('small','quotaWhen');meter.append(count,when)
  const status=el('p','quotaStatus');status.setAttribute('role','status')
  const actions=el('div','quotaActions'),checkButton=button('Проверить лимит','quotaPrimary'),limits=button('Открыть лимиты','quotaSecondary'),schedule=button('Планировщик','quotaSecondary')
  actions.append(checkButton,limits,schedule)
  const footer=el('small','quotaFooter'),resumeNote=el('small','quotaResume')
  const details=el('details','quotaDetails'),summary=el('summary','','Технические подробности')
  const info=el('p','',[meta.code,meta.source].filter(Boolean).join(' · '))
  if(meta.observedAt)info.append(document.createTextNode(' · '+formatTime(meta.observedAt)))
  const raw=el('pre','',meta.details);details.append(summary,info)
  for(const w of meta.windows){
   if(!w||typeof w.period!=='string'||!Number.isFinite(w.percent))continue
   details.append(el('small','quotaWindow',w.period.slice(0,90)+' · '+w.percent.toFixed(1)+'% использовано'+(timeValue(w.resetAt)?' · '+formatTime(w.resetAt):' · время неизвестно')))
  }
  details.append(raw)
  card.append(header,meter,status,actions,footer,resumeNote,details)
  const elapsed=Number.isSafeInteger(message.elapsed)&&message.elapsed>=0?Math.floor(message.elapsed/60000)+' мин '+Math.floor(message.elapsed/1000)%60+' с':null
  const r={card,meta,context,title,sub,count,when,status,check:checkButton,schedule,footer,resumeNote,elapsed,current:checked.get(meta.id)||{resetAt:meta.resetAt,status:'limit'}}
  checkButton.onclick=()=>check(r,false)
  limits.onclick=()=>openLimits(meta,context)
  schedule.onclick=()=>{if(canSchedule(meta,context))openSchedule(meta,context)}
  show(r);mounted.add(r)
  // message() appends the return value synchronously. Deferred registration
  // avoids pruning the element before the append.
  queueMicrotask(()=>{if(!disposed&&timer===null&&!document.hidden)tick()})
  return card
 }
 const dispose=()=>{disposed=true;stopClock();document.removeEventListener('visibilitychange',wake);mounted.clear();checked.clear();autoTried.clear()}
 window.addEventListener('pagehide',dispose,{once:true})
 return {card,wake,dispose}
}
