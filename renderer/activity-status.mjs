// Presentation only; no model calls, fabricated progress, or task billing.
import './activity-status.css'
import {activityText} from './chat-activity.mjs'
const plural=new Intl.PluralRules('ru')
const instances=new WeakMap()
const statuses=new Set(['preparing','thinking','reading','editing','checking','tool','approval','responding','stopping','completed','cancelled','error'])
const defaultElapsed=ms=>{const sec=Math.max(0,Math.floor(ms/1000));return (sec>=60?Math.floor(sec/60)+' мин ':'')+sec%60+' с'}
const types={command:'Выполняет команду',file:'Работает с файлами',mcp:'Вызывает MCP',plan:'Обновляет план',context:'Обновляет контекст',model:'Меняет модель',warning:'Предупреждение',hook:'Выполняет обработчик',web:'Ищет в интернете',agent:'Работает субагент', 'image-view':'Просматривает изображение','image-generation':'Создаёт изображение'}
export function taskStatusModel({turn,status,summary,quota,now=Date.now()}){
 const active=!!turn&&!['completed','cancelled','error'].includes(status)
 const kind=turn?.stopping?'stopping':statuses.has(status)?status:'preparing'
 const current=summary?.current,last=summary?.last
 const label=typeof summary?.label==='string'&&summary.label.length<=180?summary.label:null
 const operation=kind==='approval'?'Ждёт подтверждения':kind==='stopping'?'Останавливаю':label||(current&&types[current.type]?types[current.type]:last&&types[last.type]?'Последнее: '+types[last.type].toLowerCase():null)
 const count=Number.isSafeInteger(summary?.events)&&summary.events>=0?summary.events:null
 const liveCount=Number.isSafeInteger(summary?.active)&&summary.active>=0?summary.active:null
 const source=quota?.source==='provider-event'?'событие провайдера':'проверка аккаунта'
 const known=Array.isArray(quota?.rows)?quota.rows.filter(x=>x.item):[]
 const rows=turn?.provider==='codex'?known.map(r=>({label:r.label,remaining:Math.round(r.item.remaining*10)/10,stale:!!r.stale})):[] 
 const checked=Number.isSafeInteger(quota?.checked)&&quota.checked>0?quota.checked:0
 return {active,kind,operation,count,retained:summary?.retained===true,liveCount,rows,checked,source,quotaError:!!quota?.error,elapsed:active&&Number.isFinite(turn?.started)&&turn.started>0?Math.max(0,now-turn.started):null,provider:turn?.provider}
}
export function mountActivityStatus({document:doc=globalThis.document,now=Date.now,formatElapsed=defaultElapsed,getSummary=()=>null,getQuota=()=>null,onStop=()=>{},onDetails=()=>{}}={}){
 const byId=id=>doc?.getElementById(id),deck=byId('deck'),activity=byId('activity'),quota=byId('quotaAlert'),composer=byId('composer')
 if(!deck||!activity||!quota||!composer)return {sync(){},refresh(){},dispose(){}}
 if(instances.has(deck))return instances.get(deck)
 const mark=doc.createComment('nd-activity-home');activity.before(mark)
 const host=doc.createElement('section');host.className='nd-activity-strip';host.setAttribute('aria-label','Текущая задача');host.hidden=true
 const el=(tag,cls,text)=>{const n=doc.createElement(tag);n.className=cls;if(text)n.textContent=text;return n}
 const row=el('div','nd-activity-main'),clock=el('span','nd-task-clock'),events=el('span','nd-task-events'),operation=el('span','nd-task-operation'),actions=el('div','nd-task-actions')
 const details=el('button','nd-task-details','Журнал');details.type='button';details.title='Открыть подробный журнал текущей задачи'
 const stop=el('button','nd-task-stop','■ Остановить');stop.type='button'
 actions.append(details,stop);row.append(activity,clock,events,operation,actions)
 const limits=el('div','nd-task-limits'),note=el('small','nd-task-quota-note')
 host.append(row,limits,note);composer.before(host);deck.dataset.ndActivity='true'
 activity.setAttribute('role','status');activity.setAttribute('aria-live','polite')
 let selected=null,selectedStatus=null,timer=0,lastSignature=''
 function refresh(){
  const m=taskStatusModel({turn:selected,status:selectedStatus,summary:getSummary(selected),quota:getQuota(selected),now:now()})
  host.hidden=!m.active||activity.hidden
  if(host.hidden){delete host.dataset.status;return}
  host.dataset.status=m.kind
  const phase=activityText[m.kind]
  if(phase&&activity.textContent!==phase)activity.textContent=phase
  clock.textContent=m.elapsed==null?'—':formatElapsed(m.elapsed)
  events.textContent=m.count==null?'События: нет данных':m.count+' '+({one:'событие',few:'события'}[plural.select(m.count)]||'событий')+(m.retained?' в журнале':'')+(m.liveCount?' · '+m.liveCount+' в работе':'')
  operation.textContent=['reading','editing'].includes(m.kind)&&m.operation===types.file?'':m.operation||''
  details.disabled=m.count==null||m.count===0
  stop.disabled=m.kind==='stopping'
  const sig=JSON.stringify([m.rows,m.checked,m.quotaError,m.provider,m.source]);if(sig===lastSignature)return;lastSignature=sig
  limits.replaceChildren()
  if(m.provider!=='codex'){note.textContent='Расход отдельной задачи: нет подтверждённых данных';return}
  for(const r of m.rows){
   const pill=el('button','nd-task-quota'+(r.stale?' stale':''),r.label+' · '+r.remaining+'% осталось'+(r.stale?' (устарело)':''))
   pill.type='button';pill.title='Открыть лимиты аккаунта'
   pill.onclick=()=>quota.click()
   if(!r.stale&&r.remaining<=20)pill.classList.add('low')
   limits.append(pill)
  }
  if(!m.rows.length)limits.append(el('span','nd-task-quota stale','Лимиты: нет данных'))
  note.textContent='Общий лимит аккаунта, не расход этой задачи'+(m.checked?' · '+new Date(m.checked).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'})+' · '+m.source:'')+(m.quotaError?' · обновление не удалось':'')
 }
 details.onclick=()=>{if(selected)onDetails(selected)}
 stop.onclick=()=>{if(selected&&!stop.disabled)onStop(selected)}
 function sync(turn,status){selected=turn||null;selectedStatus=status||null;lastSignature='';refresh();if(selected&&!timer)timer=setInterval(refresh,1000);if(!selected&&timer){clearInterval(timer);timer=0}}
 function dispose(){if(timer)clearInterval(timer);timer=0;selected=null;activity.removeAttribute('role');activity.removeAttribute('aria-live');mark.replaceWith(activity);host.remove();delete deck.dataset.ndActivity;instances.delete(deck)}
 const c={sync,refresh,dispose};instances.set(deck,c);return c
}
