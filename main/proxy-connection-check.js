'use strict'
// A verification request uses only the existing assigned CONNECT/TLS route.
// The optional address is used only in main to compare two exits. Never send
// the raw result to the renderer or include it in a log.
const net=require('node:net'),route=require('./route')
const ENDPOINT='https://ipinfo.io/json',MAX=32768
// Retain the existing route-pin schema validator for legacy callers. Actual
// GeoIP proof and the creation wizard use the stricter country list.
const {country:geoCountry}=require('./geo-country')
const country=v=>typeof v==='string'&&/^[A-Z]{2}$/.test(v)&&v!=='ZZ'&&v!=='XX'?v:null
const errors=Object.freeze({
 'not-configured':'Сервер не подтвердил корректное назначение прокси. Обновите подписку или обратитесь в поддержку.',
 'provider-auth-required':'Сервер сообщил о проблеме авторизации прокси у провайдера. Повторите проверку назначения или обратитесь к администратору.',
 'provider-region-mismatch':'Сервер сообщил о несовпадении региона у провайдера. Повторите проверку назначения или обратитесь к администратору.',
 'proxy-auth-required':'Прокси отклонил авторизацию (CONNECT HTTP 407). Профиль не создан. Повторите проверку или обратитесь к администратору; не передавайте пароль.',
 'timeout':'Время проверки истекло. Связь через назначенный прокси пока не подтверждена; можно повторить проверку.',
 'transport-error':'Не удалось установить соединение через назначенный прокси (CONNECT/TLS или сеть). Прямой выход заблокирован.',
 'verification-http':'Сервис проверки ответил ошибкой. Это не доказывает неисправность прокси; повторите позже.',
 'invalid-response':'Сервис проверки вернул неподтверждённый или повреждённый ответ. Повторите проверку.',
 'region-unconfirmed':'Регион не подтверждён. Повторите проверку или обратитесь в поддержку.',
 'duplicate-address':'У двух маршрутов совпадает внешний IP. Повторите проверку или обратитесь в поддержку.',
 'primary-region':'Регион основного профиля не соответствует назначению. Повторите проверку или обратитесь в поддержку.',
 'comparison-failed':'Не удалось проверить, что у профилей разные внешние IP. Повторите проверку или обратитесь в поддержку.'
})
function failure(code,httpStatus){
 const reason=Object.hasOwn(errors,code)?code:'transport-error'
 const status=Number.isInteger(httpStatus)&&httpStatus>=100&&httpStatus<=599?httpStatus:null
 const message=reason==='verification-http'&&status===429?'Сервис проверки ограничил запросы (HTTP 429). Прокси не признан неисправным; повторите позже.':
  reason==='verification-http'&&status?errors[reason]+' HTTP '+status+'.':errors[reason]
 return {ok:false,reason,message,...(status?{httpStatus:status}:{})}
}
async function boundedBody(r){
 if(r?.body?.getReader){
  const reader=r.body.getReader(),parts=[];let total=0
  try{while(true){const {done,value}=await reader.read();if(done)break
   if(!(value instanceof Uint8Array)||total+value.byteLength>MAX){await reader.cancel();throw Error('invalid')}
   total+=value.byteLength;parts.push(Buffer.from(value))
  }return Buffer.concat(parts,total).toString('utf8')}
  finally{try{reader.releaseLock()}catch{}}
 }
 // Our protected route supplies a stream; this fallback serves bounded test adapters.
 const raw=await r.text()
 if(typeof raw!=='string'||Buffer.byteLength(raw,'utf8')>MAX)throw Error('invalid')
 return raw
}
async function probeProxy(p,{request=route.via,timeoutMs=12000,signal=AbortSignal.timeout(timeoutMs),includeAddress=false}={}){
 try{route.check(p)}catch{return failure('not-configured')}
 let r
 try{r=await request(p,ENDPOINT,{signal})}catch(e){return failure(signal.aborted?'timeout':e?.code==='PROXY_AUTH_REQUIRED'?'proxy-auth-required':'transport-error',!signal.aborted&&e?.code==='PROXY_AUTH_REQUIRED'?407:undefined)}
 if(signal.aborted)return failure('timeout')
 if(!Number.isInteger(r?.status)||r.status<100||r.status>599)return failure('invalid-response')
 if(r.status<200||r.status>=300){try{await r.body?.cancel?.()}catch{}return failure('verification-http',r.status)}
 let data
 try{data=JSON.parse(await boundedBody(r))}catch{return failure(signal.aborted?'timeout':'invalid-response')}
 if(signal.aborted)return failure('timeout')
 if(!data||typeof data.ip!=='string'||!net.isIP(data.ip))return failure('invalid-response')
 const observed=geoCountry(data.country)
 if(!observed)return failure('region-unconfirmed')
 return {ok:true,reason:'verified',country:observed,...(includeAddress?{address:data.ip}:{})}
}
module.exports={probeProxy,failure,country,ENDPOINT,MAX}
