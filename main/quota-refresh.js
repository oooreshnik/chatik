// Scope-bound, account-wide Codex quota readings only. No model calls, retry
// loops, credential exposure or task attribution. Main owns timestamps.
'use strict'
const MIN_REFRESH=60000,MIN_FAILURE=15000
function normalizeRows(input){
 if(!Array.isArray(input))return []
 const result=[],seen=new Set()
 for(const x of input){
  if(!['primary','secondary'].includes(x?.kind)||!Number.isFinite(x.percent)||x.percent<0||x.percent>100)continue
  let mins=x.windowMins??x.durationMins
  if(!Number.isInteger(mins)){const label=x.label??x.period;mins=label==='5 часов'?300:label==='7 дней'?10080:label==='24 часа'?1440:/^\d{1,6} мин$/.test(label??'')?Number(label.split(' ')[0]):null}
  if(!Number.isInteger(mins)||mins<1||mins>525600)mins=null
  const label=mins===300?'5 часов':mins===10080?'7 дней':mins===1440?'24 часа':mins?mins+' мин':x.kind==='primary'?'Основной':'Дополнительный'
  const until=x.until??x.resetAt
  const row={kind:x.kind,label,percent:x.percent,until:Number.isSafeInteger(until)&&until>=946684800000&&until<4102444800000?until:0,...(mins?{windowMins:mins}:{})}
  const key=x.kind+':'+(mins??'unknown')
  if(seen.has(key))continue;seen.add(key);result.push(row)
 }
 return result.slice(0,4)
}
const equal=(a,b)=>!!a&&!!b&&a.db===b.db&&a.route===b.route&&a.epoch===b.epoch
function createQuotaRefresh({scope,query,emit=()=>{},now=Date.now}){
 let binding=null,reading=null,lastAttempt=0,flight=null,lastError=null,revision=0
 const key=r=>r.kind+':'+(r.windowMins??'unknown')
 const sameValue=(a,b)=>a&&b&&a.percent===b.percent&&a.until===b.until&&a.label===b.label
 function clear(){binding=null;reading=null;lastAttempt=0;flight=null;lastError=null;revision++}
 function current(){const s=scope();if(!equal(s,binding)){clear();binding=s||null}return binding}
 function publish(rows,checkedAt,source,s){
  if(!equal(current(),s)||!rows.length)return null
  const prior=new Map((reading?.rows||[]).map(r=>[key(r),r]))
  if(source==='provider-event'&&rows.every(r=>sameValue(prior.get(key(r)),r)&&!prior.get(key(r))?.missing))return reading
  const seen=new Set()
  const merged=rows.map(r=>{const k=key(r);seen.add(k);const old=prior.get(k);return source==='provider-event'&&sameValue(old,r)&&!old.missing?old:{...r,observedAt:checkedAt,source}})
  for(const [k,r] of prior)if(!seen.has(k)&&!merged.some(x=>x.kind===r.kind))merged.push(source==='account-read'?{...r,missing:true}:r)
  reading={rows:merged.slice(0,4),checkedAt,source,revision:++revision};lastError=null
  emit(reading);return reading
 }
 function observe(rows){
  const s=current(),safe=normalizeRows(rows);if(!s||!safe.length)return null
  return publish(safe,now(),'provider-event',s)
 }
 async function refresh(){
  const s=current();if(!s)throw Error('Область лимитов недоступна.')
  if(flight)return flight
  const started=now(),beforeRevision=revision
  if(reading&&started-reading.checkedAt<MIN_REFRESH&&reading.rows.every(r=>!r.missing&&started-r.observedAt<MIN_REFRESH))return reading
  if(lastError&&started-lastAttempt<MIN_FAILURE)throw Error('Последняя проверка не удалась. Повторите позже.')
  lastAttempt=started
  let own
  own=(async()=>{try{
   const rows=normalizeRows(await Promise.resolve().then(()=>query(s)))
   if(!equal(current(),s))throw Error('Область лимитов изменилась.')
   if(reading&&revision!==beforeRevision)return reading
   if(!rows.length)throw Error('Провайдер не сообщил окна лимитов.')
   return publish(rows,now(),'account-read',s)
  }catch(e){if(equal(current(),s))lastError=true;throw e}
  finally{if(flight===own)flight=null}})()
  flight=own;return own
 }
 return {observe,refresh,clear}
}
module.exports={normalizeRows,createQuotaRefresh,MIN_REFRESH,MIN_FAILURE}
