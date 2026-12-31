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
async function probeProxy(p,{request=route.via,timeoutMs=12000,signal=AbortSignal.timeout(timeoutMs),includeAddress=false,regionAdvisory=false,allowUnknownCountry=false,endpoint=ENDPOINT}={}){
 try{route.check(p)}catch{return failure('not-configured')}
 let r
 try{r=await request(p,endpoint,{signal})}catch(e){return failure(signal.aborted?'timeout':e?.code==='PROXY_AUTH_REQUIRED'?'proxy-auth-required':'transport-error',!signal.aborted&&e?.code==='PROXY_AUTH_REQUIRED'?407:undefined)}
 if(signal.aborted)return failure('timeout')
 if(!Number.isInteger(r?.status)||r.status<100||r.status>599)return failure('invalid-response')
 if(r.status<200||r.status>=300){try{await r.body?.cancel?.()}catch{}return failure('verification-http',r.status)}
 let data
 try{data=JSON.parse(await boundedBody(r))}catch{return failure(signal.aborted?'timeout':'invalid-response')}
 if(signal.aborted)return failure('timeout')
 if(!data||(endpoint!==ENDPOINT&&data.success!==true)||typeof data.ip!=='string'||!net.isIP(data.ip))return failure('invalid-response')
 const observed=geoCountry(endpoint===ENDPOINT?data.country:data.country_code)
 if(!observed&&regionAdvisory===true&&includeAddress)return {ok:true,reason:'connected',country:null,address:data.ip}
 if(!observed&&!allowUnknownCountry)return failure('region-unconfirmed')
 return {ok:true,reason:observed?'verified':'region-unconfirmed',country:observed,...(includeAddress?{address:data.ip}:{})}
}
// Flexible checks prove the same current egress through two independently
// returned records. Neither a country nor their agreement grants provider access.
function canonicalAddress(ip){
 if(net.isIP(ip)===4)return ip
 if(net.isIP(ip)!==6)return null
 const h=new URL('https://['+ip+']').hostname,m=/^\[::ffff:([a-f0-9]+):([a-f0-9]+)\]$/.exec(h)
 return m?m.slice(1).flatMap(v=>[parseInt(v,16)>>8,parseInt(v,16)&255]).join('.'):h
}
function publicAddress(ip){
 if(net.isIP(ip)===4){
  const [a,b,c]=ip.split('.').map(Number)
  return a>0&&a<224&&![10,127].includes(a)&&!(a===100&&b>=64&&b<=127)&&!(a===169&&b===254)&&!(a===172&&b>=16&&b<=31)&&!(a===192&&(b===168||b===0&&(c===0||c===2)||b===88&&c===99))&&!(a===198&&(b===18||b===19||b===51&&c===100))&&!(a===203&&b===0&&c===113)
 }
 // Only ordinary global-unicast IPv6; exclude documentation and special
 // embedded transition ranges rather than treating them as public evidence.
 return /^\[[23][0-9a-f]{3}:/.test(ip)&&!/^\[(2001:(?:db8|0|1|2|3|4|10|20):|2002:|3fff:)/.test(ip)
}
async function probeFlexible(p,options={}){
 const shared={...options,allowUnknownCountry:true,includeAddress:true}
 const [a,b]=await Promise.all([probeProxy(p,{...shared,endpoint:ENDPOINT}),probeProxy(p,{...shared,endpoint:'https://ipwho.is/'})])
 if(!a.ok||!b.ok)return [a,b].find(v=>v.httpStatus===407)||(!a.ok?a:b)
 let x,y;try{x=canonicalAddress(a.address);y=canonicalAddress(b.address)}catch{return failure('comparison-failed')}
 if(!x||!y||x!==y||!publicAddress(x))return failure('comparison-failed')
 const country=a.country&&a.country===b.country?a.country:null
 return {ok:true,reason:country?'verified':'region-unconfirmed',country,...(options.includeAddress?{address:a.address}:{})}
}
// A manual strict server assignment must remain strict even in a dev preview.
function diagnosticAdvisory(profile,preview=false){return profile?.routePolicy==='flexible'||preview===true&&profile?.manualRoute!==true}
module.exports={probeProxy,probeFlexible,failure,country,ENDPOINT,MAX,diagnosticAdvisory}
