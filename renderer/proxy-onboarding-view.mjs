// Presentation only; country codes are supplied by the assigned server route.
const codes=/^[A-Z]{2}$/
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
 if(typeof code!=='string'||!codes.test(code)||['XX','ZZ'].includes(code))return {code:null,name:typeof fallback==='string'&&fallback?fallback.slice(0,100):'Регион не подтверждён'}
 let name
 try{name=new Intl.DisplayNames(['ru'],{type:'region',fallback:'none'}).of(code)}catch{}
 if(!name)return {code:null,name:typeof fallback==='string'&&fallback?fallback.slice(0,100):'Регион не подтверждён'}
 return {code,name}
}
export function regionFlag(code,doc=document){
 const c=countryPresentation(code)
 if(!c.code)return null
 const el=doc.createElement('span');el.className='pw-region-flag';el.setAttribute('aria-hidden','true')
 if(Object.hasOwn(known,c.code))el.innerHTML='<svg viewBox="0 0 30 21" xmlns="http://www.w3.org/2000/svg">'+known[c.code]+'</svg>'
 else el.textContent=String.fromCodePoint(...[...c.code].map(x=>0x1f1e6+x.charCodeAt(0)-65))
 return el
}
export function connectionPresentation(result){
 const status=result?.status||'unknown'
 if(status==='checking')return {tone:'checking',symbol:'◌',title:'Проверяем защищённый маршрут…',info:'Запрос выполняется только через назначенный прокси. Прямой выход заблокирован.'}
 if(status==='verified'&&result?.ok===true)return {tone:'verified',symbol:'✓',title:'Связь подтверждена',info:'Маршрут отвечает. Регион проверки: '+countryPresentation(result.observedCountry).name+'.'}
 if(status==='connected-region-unconfirmed'&&result?.ok===true)return {tone:'warning',symbol:'!',title:'Связь есть, регион не подтверждён',info:'Прокси отвечает. Страна проверки: '+countryPresentation(result.observedCountry).name+'. Назначенный код региона сервер не подтвердил.'}
 if(status==='region-mismatch')return {tone:'error',symbol:'!',title:'Регион не совпадает',info:'Назначен: '+countryPresentation(result.expectedCountry).name+'. Проверен: '+countryPresentation(result.observedCountry).name+'. Повторите проверку или обратитесь в поддержку.'}
 if(status==='expired')return {tone:'unknown',symbol:'◷',title:'Проверка устарела',info:'Повторите проверку, прежде чем завершить настройку.'}
 if(result?.ok===false||status==='unavailable')return {tone:'error',symbol:'!',title:'Связь не подтверждена',info:typeof result?.message==='string'?result.message.slice(0,400):'Повторите проверку или обратитесь в поддержку.'}
 return {tone:'unknown',symbol:'◷',title:'Связь ещё не проверена',info:'Прокси настроен отдельно от результата проверки. Прямое соединение не используется.'}
}
export function paintConnection(nodes,result){
 const v=connectionPresentation(result);nodes.indicator.textContent=v.symbol;nodes.title.textContent=v.title;nodes.info.textContent=v.info;nodes.indicator.parentElement.dataset.connection=v.tone
}
