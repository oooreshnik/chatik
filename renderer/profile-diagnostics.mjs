// Read-only display contract. No network, settings, fingerprint or browser controls.
function clean(value,max=80){
 return typeof value==='string'&&value.length<=max&&!/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(value)?value.trim():''
}
function canonicalLocale(value){
 try{const raw=clean(value,35);return raw?Intl.getCanonicalLocales(raw.replaceAll('_','-'))[0]||null:null}catch{return null}
}
function canonicalZone(value){
 try{const raw=clean(value,80);return raw?new Intl.DateTimeFormat('en',{timeZone:raw}).resolvedOptions().timeZone:null}catch{return null}
}
export function displayRegion(profile,observed={}){
 // Configured subscription metadata is not observed browser/route geography.
 const declared={country:clean(profile?.country_name)||null,locale:canonicalLocale(profile?.locale),timezone:canonicalZone(profile?.timezone)}
 const runtime={locale:canonicalLocale(observed?.locale),timezone:canonicalZone(observed?.timezone)}
 return {declared,runtime}
}
export function regionClock(region,now){
 // Missing timezone must not silently fall back to host time.
 if(!region?.timezone||!Number.isFinite(now))return null
 try{return new Intl.DateTimeFormat(region.locale||'ru-RU',{timeZone:region.timezone,hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).format(new Date(now))}catch{return null}
}
const unavailable=()=>({status:'unknown',checkedAt:null,result:null})
export function routeResult(response,checkedAt){
 // Main process must validate 2xx status and IP (net.isIP) before ok:true.
 const warning=response?.ok===true&&response.regionAdvisory===true&&typeof response.data?.ip==='string'&&!!clean(response.data.ip,45)
 if((response?.ok===false||warning)&&response.reason==='region-unconfirmed')return {status:'region-unconfirmed',checkedAt,result:null,...(response.regionAdvisory?{regionAdvisory:true}:{})}
 if((response?.ok===false||warning)&&response.reason==='region-mismatch'&&[response.expectedCountry,response.observedCountry].every(x=>typeof x==='string'&&/^[A-Z]{2}$/.test(x)))
  return {status:'region-mismatch',...(response.regionAdvisory?{regionAdvisory:true}:{}),expectedCountry:response.expectedCountry,observedCountry:response.observedCountry,checkedAt,result:null}
 if(response?.ok!==true||typeof response.data?.ip!=='string'||!clean(response.data.ip,45))return {status:'failed',checkedAt,result:null}
 return {status:'verified',checkedAt,result:{ip:clean(response.data.ip,45),country:/^[A-Z]{2}$/.test(response.data.country||'')?response.data.country:null,city:clean(response.data.city)||null}}
}
export function routeDisplay(view){
 const label={unknown:'Не проверено',checking:'Проверяем подключение…',verified:'Прокси проверен',failed:'Не удалось проверить прокси',unavailable:'Проверка недоступна',
  'region-mismatch':view?.regionAdvisory?'Прокси доступен. Назначен регион '+view.expectedCountry+', по IP — '+view.observedCountry+'. Можно продолжать работу.':'Назначен регион '+view?.expectedCountry+', проверка показала '+view?.observedCountry+'. Повторите проверку или обратитесь в поддержку.',
  'region-unconfirmed':view?.regionAdvisory?'Прокси доступен. Страну по IP определить не удалось. Можно продолжать работу.':'Регион не подтверждён. Повторите проверку или обратитесь в поддержку.'}[view?.status]||'Не проверено'
 return {status:view?.status||'unknown',label,result:view?.status==='verified'?view.result:null,checkedAt:view?.checkedAt??null}
}
// One automatic check per authorized profile entry. Header clicks don't call this.
// Inject already permitted fixed-endpoint IPC, not direct HTTP. Manual retry is separate.
export function createRouteStatus({check,changed=()=>{},now=Date.now}){
 let generation=0,entry=null,inFlight=null,view=unavailable()
 function publish(next){view=next;changed(routeDisplay(next));return next}
 function reset(){generation++;entry=null;inFlight=null;publish(unavailable())}
 function run(){
  if(!entry?.allowed)return Promise.resolve(view)
  if(inFlight)return inFlight
  const token=generation
  publish({status:'checking',checkedAt:null,result:null})
  const pending=Promise.resolve().then(()=>token===generation?check():null).then(response=>{
    if(token===generation)publish(routeResult(response,now()))
    return view
  },()=>{
    if(token===generation)publish({status:'failed',checkedAt:now(),result:null})
    return view
  }).finally(()=>{if(token===generation&&inFlight===pending)inFlight=null})
  inFlight=pending;return pending
 }
 return {
  enter({id,allowed=false}={}){
    reset()
    if(typeof id!=='string'||!id)return Promise.resolve(view)
    entry={id,allowed:allowed===true}
    if(!entry.allowed)return Promise.resolve(publish({status:'unavailable',checkedAt:null,result:null}))
    return run()
  },
  retry:run,
  reset,
  current:()=>routeDisplay(view)
 }
}
