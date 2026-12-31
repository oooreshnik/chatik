// Presentation only; never infer country or verification from a display label.
import geoCountry from '../main/geo-country.js'
const {country}=geoCountry
const known={
 DE:'<path fill="#161616" d="M0 0h30v7H0z"/><path fill="#dd0000" d="M0 7h30v7H0z"/><path fill="#ffce00" d="M0 14h30v7H0z"/>',
 NL:'<path fill="#ae1c28" d="M0 0h30v7H0z"/><path fill="#fff" d="M0 7h30v7H0z"/><path fill="#21468b" d="M0 14h30v7H0z"/>',
 FR:'<path fill="#002395" d="M0 0h10v21H0z"/><path fill="#fff" d="M10 0h10v21H0z"/><path fill="#ed2939" d="M20 0h10v21H20z"/>',
 FI:'<path fill="#fff" d="M0 0h30v21H0z"/><path fill="#003580" d="M0 8h30v5H0zM9 0h5v21H9z"/>',
 RU:'<path fill="#fff" d="M0 0h30v7H0z"/><path fill="#0039a6" d="M0 7h30v7H0z"/><path fill="#d52b1e" d="M0 14h30v7H0z"/>',
 PL:'<path fill="#fff" d="M0 0h30v10.5H0z"/><path fill="#dc143c" d="M0 10.5h30v10.5H0z"/>',
 JP:'<path fill="#fff" d="M0 0h30v21H0z"/><circle fill="#bc002d" cx="15" cy="10.5" r="6"/>',
 SE:'<path fill="#006aa7" d="M0 0h30v21H0z"/><path fill="#fecc00" d="M0 8.5h30v4H0zM9 0h4v21H9z"/>',
 AT:'<path fill="#ed2939" d="M0 0h30v21H0z"/><path fill="#fff" d="M0 7h30v7H0z"/>',
 CH:'<path fill="#e52521" d="M0 0h30v21H0z"/><path fill="#fff" d="M9 8h12v5H9zM12.5 4.5h5v12h-5z"/>',
 EE:'<path fill="#4891d9" d="M0 0h30v7H0z"/><path fill="#151515" d="M0 7h30v7H0z"/><path fill="#fff" d="M0 14h30v7H0z"/>',
 LT:'<path fill="#fdb913" d="M0 0h30v7H0z"/><path fill="#006a44" d="M0 7h30v7H0z"/><path fill="#c1272d" d="M0 14h30v7H0z"/>',
 NO:'<path fill="#ba0c2f" d="M0 0h30v21H0z"/><path fill="#fff" d="M0 8h30v5H0zM9 0h5v21H9z"/><path fill="#00205b" d="M0 9.5h30v2H0zM10.5 0h2v21h-2z"/>',
 UA:'<path fill="#0057b7" d="M0 0h30v10.5H0z"/><path fill="#ffd700" d="M0 10.5h30v10.5H0z"/>'
}
export function countryPresentation(code,fallback=''){
 if(!country(code))return {code:null,name:typeof fallback==='string'&&fallback?fallback.slice(0,100):'Регион не подтверждён'}
 let name
 try{name=new Intl.DisplayNames(['ru'],{type:'region',fallback:'none'}).of(code)}catch{}
 if(!name)return {code:null,name:typeof fallback==='string'&&fallback?fallback.slice(0,100):'Регион не подтверждён'}
 return {code,name}
}
export function regionFlag(code,doc=document){
 const c=countryPresentation(code)
 if(!c.code){const el=doc.createElement('span');el.className='pw-region-flag';el.setAttribute('aria-hidden','true');el.textContent='🌐';return el}
 const el=doc.createElement('span');el.className='pw-region-flag';el.setAttribute('aria-hidden','true')
 if(Object.hasOwn(known,c.code))el.innerHTML='<svg viewBox="0 0 30 21" xmlns="http://www.w3.org/2000/svg">'+known[c.code]+'</svg>'
 else el.textContent=String.fromCodePoint(...[...c.code].map(x=>0x1f1e6+x.charCodeAt(0)-65))
 return el
}
export function connectionPresentation(result){
 const status=result?.status||'unknown'
 if(status==='checking')return {tone:'checking',symbol:'◌',title:'Проверяем защищённый маршрут…',info:'Запрос выполняется только через назначенный прокси. Прямой выход заблокирован.'}
 if(['verified','connected-region-unconfirmed'].includes(status)&&result?.ok===true&&result.regionWarning===true){
  const describe=(expected,observed)=>countryPresentation(expected).name+' по назначению, '+(observed?countryPresentation(observed).name+' по IP':'страна по IP неизвестна')
  const notes=[]
  if(result.expectedCountry!==result.observedCountry)notes.push('Прокси профиля — '+describe(result.expectedCountry,result.observedCountry)+'.')
  if(result.primaryRegion)notes.push('Основной профиль — '+describe(result.primaryRegion.expected,result.primaryRegion.observed)+'.')
  return {tone:'warning',symbol:'!',title:'Связь есть. Можно продолжить',info:notes.join(' ')||'\u041f\u0440\u043e\u043a\u0441\u0438 \u0434\u043e\u0441\u0442\u0443\u043f\u0435\u043d; \u0434\u0430\u043d\u043d\u044b\u0435 \u043e \u0440\u0435\u0433\u0438\u043e\u043d\u0435 \u043f\u0440\u043e\u0432\u0430\u0439\u0434\u0435\u0440\u0430 \u043d\u0435 \u0441\u043e\u0432\u043f\u0430\u0434\u0430\u044e\u0442.'}
 }
 if(status==='verified'&&result?.ok===true&&country(result.observedCountry)&&country(result.expectedCountry)===result.observedCountry)return {tone:'verified',symbol:'✓',title:'Связь подтверждена',info:'Маршрут отвечает. Регион проверки: '+countryPresentation(result.observedCountry).name+'.'}
 if(result?.reason==='provider-auth-required')return {tone:'error',symbol:'!',title:'Провайдер сообщил о проблеме авторизации',info:'Локальный GeoIP не заменяет проверку провайдера. Вернитесь к назначению маршрута, повторите проверку или обратитесь к администратору.'}
 if(result?.reason==='provider-region-mismatch')return {tone:'error',symbol:'!',title:'Провайдер сообщил о несовпадении региона',info:'Профиль не создан. Повторите проверку назначения или обратитесь к администратору.'}
 if(result?.reason==='proxy-auth-required'||result?.httpStatus===407)return {tone:'error',symbol:'!',title:'Авторизация прокси не подтверждена (HTTP 407)',info:'Профиль не создан. Повторите проверку или обратитесь к администратору; не передавайте пароль.'}
 if(status==='verified'&&result?.ok===true)return {tone:'error',symbol:'!',title:'Регион проверки не подтверждён',info:'Не удалось подтвердить совпадение назначенного и наблюдаемого региона. Повторите проверку.'}
 if(status==='connected-region-unconfirmed'&&result?.ok===true)return {tone:'warning',symbol:'!',title:'Связь есть, регион не подтверждён',info:'Прокси отвечает. Сервер указал '+countryPresentation(result.expectedCountry).name+', данные по IP расходятся или отсутствуют. Можно продолжить.'}
 if(status==='region-mismatch')return {tone:'error',symbol:'!',title:'Регион не совпадает',info:'Назначен: '+countryPresentation(result.expectedCountry).name+'. Проверен: '+countryPresentation(result.observedCountry).name+'. Повторите проверку или обратитесь в поддержку.'}
 if(status==='expired')return {tone:'unknown',symbol:'◷',title:'Проверка устарела',info:'Повторите проверку, прежде чем завершить настройку.'}
 if(result?.ok===false||status==='unavailable')return {tone:'error',symbol:'!',title:'Связь не подтверждена',info:typeof result?.message==='string'?result.message.slice(0,400):'Повторите проверку или обратитесь в поддержку.'}
 return {tone:'unknown',symbol:'◷',title:'Связь ещё не проверена',info:'Прокси настроен отдельно от результата проверки. Прямое соединение не используется.'}
}
export function canCompleteConnection(result,assignedCountry,now=Date.now()){
 const expected=country(assignedCountry),observed=country(result?.observedCountry)
 const flex=(result?.regionPolicy==='flexible'||result?.regionAdvisory===true)&&result.status==='connected-region-unconfirmed'
 return !!expected&&(flex||observed===expected||result?.regionWarning===true)&&country(result?.expectedCountry)===expected&&result?.ok===true&&(flex||result.status==='verified')&&typeof result.proofId==='string'&&!!result.proofId&&Number.isFinite(result.expiresAt)&&result.expiresAt>now&&result.httpStatus!==407&&result.reason!=='proxy-auth-required'
}
export function providerHealthPresentation(value){
 const status=value?.status
 const names={verified:'Сервер сообщил подтверждённую проверку',auth_required:'Провайдер требует авторизацию (407)',region_mismatch:'Провайдер сообщил несовпадение региона',unknown:'Данные провайдера не подтверждены',stale:'Данные провайдера устарели'}
 const at=Number.isSafeInteger(value?.checkedAt)&&value.checkedAt>=946684800000&&value.checkedAt<=Date.now()+30000?' · проверка '+new Date(value.checkedAt).toLocaleString('ru-RU'):''
 const safe=Object.hasOwn(names,status)?status:'unknown'
 return {status:safe,name:names[safe]+at}
}
export function routeFacts({health,assigned,observation}={}){
 const provider=providerHealthPresentation(health),assignedCode=country(assigned?.country),observedCode=country(observation?.observedCountry)
 const localAdvisory=observation?.regionAdvisory===true&&observation?.ok===true
 return [
  {label:'Статус провайдера',value:assigned?.regionPolicy==='flexible'&&assigned.connectionVerified===true&&provider.status==='region_mismatch'?'Соединение подтверждено сервером · регион расходится (информационно)':provider.name,tone:provider.status==='auth_required'||provider.status==='region_mismatch'&&assigned?.regionPolicy!=='flexible'&&!localAdvisory?'error':provider.status==='stale'||provider.status==='region_mismatch'&&localAdvisory?'warning':'unknown'},
  {label:'Серверное назначение',value:assignedCode?countryPresentation(assignedCode).name+' · маршрут '+(assigned.number===2?'2':'1'):'Регион не подтверждён',tone:assignedCode?'unknown':'warning'},
  {label:'Наблюдаемый GeoIP',value:observedCode?countryPresentation(observedCode).name:observation?.status==='checking'?'Проверяем…':'Страна не подтверждена',tone:observedCode&&assignedCode===observedCode&&(observation?.ok===true&&observation.status==='verified'||observation?.geoipConfirmed===true)?'verified':observation?.httpStatus===407?'error':(assigned?.regionPolicy==='flexible'||localAdvisory)&&observation?.ok===true&&observation.status==='connected-region-unconfirmed'?'warning':observedCode&&assignedCode!==observedCode?'error':'unknown'}
 ]
}
export function paintRouteFacts(container,input){
 if(!container)return
 const doc=container.ownerDocument
 container.replaceChildren(...routeFacts(input).map(f=>{const row=doc.createElement('div'),label=doc.createElement('small'),value=doc.createElement('strong');row.className='pw-fact';row.dataset.tone=f.tone;label.textContent=f.label;value.textContent=f.value;row.append(label,value);return row}))
}
export function paintConnection(nodes,result){
 const v=connectionPresentation(result);nodes.indicator.textContent=v.symbol;nodes.title.textContent=v.title;nodes.info.textContent=v.info;nodes.indicator.parentElement.dataset.connection=v.tone
}
