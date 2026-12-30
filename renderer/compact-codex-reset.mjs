// Compact Codex summary: no new polling, no provider calls, no quota mutation.
// Both number and reset must belong to the same fresh authoritative window.
import {POLL_INTERVAL} from './codex-limits.mjs';
export function formatResetTime(until,now=Date.now()){
 if(!Number.isFinite(until)||!Number.isFinite(now)||until<=now)return null;
 const n=Math.ceil((until-now)/60000);
 if(!Number.isSafeInteger(n)||n<=0)return null;
 const h=Math.floor(n/60),m=n%60;
 return h?h+' ч'+(m?' '+m+' мин':''):(m+' мин');
}
function fresh(view,row,now){
 return !!row?.item&&!row.stale&&!view?.error&&Number.isFinite(view?.checked)&&view.checked>0&&
  now>=view.checked&&now-(row.item.observedAt||view.checked)<=2*POLL_INTERVAL&&!row.item.missing&&
  Number.isFinite(row.item.remaining)&&row.item.remaining>=0&&row.item.remaining<=100&&
  (!row.item.until||Number.isFinite(row.item.until)&&row.item.until>now);
}
export function compactCodexModel({signed,view}={},now=Date.now()){
 const rows=Array.isArray(view?.rows)?view.rows:[],five=rows.find(r=>r?.key==='five'),week=rows.find(r=>r?.key==='week');
 const f=signed&&fresh(view,five,now),w=signed&&fresh(view,week,now);
 const selected=f?five:w?week:null;
 const weeklyExhausted=!!w&&week.item.remaining===0;
 if(!selected)return {period:'unknown',percent:'—',reset:null,weeklyExhausted:false,critical:false,active:false,
  label:'Лимиты Codex · '+(signed?'актуальные данные неизвестны':'войдите в Codex')};
 const period=f?'five':'week',name=f?'5 часов':'7 дней',percent=Math.round(selected.item.remaining)+'%';
 // Only the confirmed 5h window gets a countdown; weekly fallback never borrows it.
 const reset=f?formatResetTime(five.item.until,now):null;
 const label='Лимиты Codex · '+name+' · осталось '+percent+
  (reset?' · до сброса '+reset:'')+(weeklyExhausted&&period==='five'?' · недельный лимит исчерпан':'');
 return {period,percent,reset,weeklyExhausted,critical:selected.item.remaining===0||weeklyExhausted,active:true,label};
}
export function mountCompactCodexReset({host,button,now=Date.now,setTimer=setInterval,clearTimer=clearInterval}){
 if(!host||!button)return {update(){},clear(){},destroy(){}};
 const doc=host.ownerDocument;
 let snapshot=null,timer=null,signature='',ownedAria='',ownedTitle='',priorAria=null,priorTitle='',destroyed=false;
 const el=(cls,text)=>{const x=doc.createElement('span');x.className=cls;x.textContent=text;return x};
 function stop(){if(timer!==null){clearTimer(timer);timer=null}}
 function render(){
  if(!snapshot||destroyed)return;
  const m=compactCodexModel(snapshot,now()),sig=JSON.stringify(m);
  if(sig!==signature){
   signature=sig;
   const pct=el('codex-compact-percent',m.percent);
   host.replaceChildren(pct);
   if(m.reset){
    const wrap=el('codex-compact-reset','');
    const icon=el('codex-reset-clock','◷');icon.setAttribute('aria-hidden','true');
    const time=el('codex-reset-time','('+m.reset+')');time.setAttribute('aria-hidden','true');
    wrap.append(icon,time);host.append(wrap);
   }
   host.dataset.codexWindow=m.period;host.dataset.codexCritical=String(m.critical);
   ownedAria=m.label;ownedTitle=m.label;
   button.setAttribute('aria-label',ownedAria);button.title=ownedTitle;
  }
  if(!m.active)stop();
 }
 function update(data){
  if(destroyed)return;
  if(!snapshot){priorAria=button.getAttribute('aria-label');priorTitle=button.title||''}
  snapshot=data||{};signature='';render();
  if(compactCodexModel(snapshot,now()).active&&timer===null)timer=setTimer(render,1000);
 }
 function clear(){
  stop();
  if(!snapshot)return;
  snapshot=null;signature='';host.replaceChildren();
  delete host.dataset.codexWindow;delete host.dataset.codexCritical;
  if(button.getAttribute('aria-label')===ownedAria){
   if(priorAria===null)button.removeAttribute('aria-label');else button.setAttribute('aria-label',priorAria);
  }
  if(button.title===ownedTitle)button.title=priorTitle;
  ownedAria=ownedTitle='';
 }
 return {update,clear,destroy(){clear();destroyed=true}};
}

