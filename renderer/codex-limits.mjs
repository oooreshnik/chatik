export const PERIODS=[{key:'five',label:'5 часов'},{key:'week',label:'7 дней'}]
export const POLL_INTERVAL=300000
const validTime=t=>Number.isSafeInteger(t)&&t>0
export function normalizeWindows(rows){
 const result={}
 if(!Array.isArray(rows))return result
 for(const x of rows){
  const mins=x?.windowMins??(x?.label==='5 часов'?300:x?.label==='7 дней'?10080:x?.label==='24 часа'?1440:/^\d{1,6} мин$/.test(x?.label??'')?Number(x.label.split(' ')[0]):null)
  const key=mins===300?'five':mins===10080?'week':Number.isInteger(mins)&&mins>0&&mins<=525600?'window-'+mins:['primary','secondary'].includes(x?.kind)?'window-'+x.kind:null
  if(!key||!Number.isFinite(x.percent)||x.percent<0||x.percent>100||result[key])continue
  const label=key==='five'?'5 часов':key==='week'?'7 дней':mins===1440?'24 часа':Number.isInteger(mins)&&mins>0?mins+' мин':x.kind==='primary'?'Основной':'Дополнительный'
  result[key]={used:x.percent,remaining:100-x.percent,until:Number.isFinite(x.until)&&x.until>0?x.until:0,...(!['five','week'].includes(key)?{label}:{}),...(validTime(x.observedAt)?{observedAt:x.observedAt}:{}),...(x.missing===true?{missing:true}:{})}
 }
 return result
}
export function createLimitTracker(){
 let readings={},history=[],checked=0,error='',seq=0,source='',serverRevision=null
 function clear(){readings={};history=[];checked=0;error='';source='';serverRevision=null;seq++}
 function accept(rows,now,token,origin='',revision=null){
  if(token!==seq||!validTime(now)||now<checked||Number.isSafeInteger(revision)&&serverRevision!==null&&revision<=serverRevision)return false
  const next=normalizeWindows(rows)
  if(!Object.keys(next).length){error='Провайдер не сообщил окна лимитов';return false}
  if(now===checked&&Object.keys(readings).length&&!Number.isSafeInteger(revision))return false
  readings=next;checked=now;error='';serverRevision=Number.isSafeInteger(revision)?revision:serverRevision;source=origin==='provider-event'?'provider-event':'account-read'
  const measured=Object.fromEntries(Object.entries(next).filter(([,r])=>!r.missing&&(!r.observedAt||r.observedAt===now)));if(Object.keys(measured).length)history.push({time:now,windows:measured});history=history.slice(-120)
  return true
 }
 function fail(message,token,since=Infinity,expectedRevision=serverRevision){if(token!==seq||checked>since||expectedRevision!==serverRevision)return false;error=String(message||'Не удалось обновить');return true}
 function view(now){const extras=Object.keys(readings).filter(k=>!PERIODS.some(p=>p.key===k)).map(key=>({key,label:readings[key].label}));return {checked,error,source,history:history.slice(),rows:[...PERIODS,...extras].map(p=>{const r=readings[p.key];return {...p,item:r||null,stale:!!r&&(!!error||!!r.until&&r.until<=now||r.missing===true||now-(r.observedAt||checked)>2*POLL_INTERVAL)}})}}
 return {clear,accept,fail,view,token:()=>seq,revision:()=>serverRevision}
}
