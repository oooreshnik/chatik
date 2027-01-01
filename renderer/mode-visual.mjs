import './mode-visual.css'
import catalog from '../main/mode-catalog.js'
export const modeIds=Object.freeze(catalog.publicCatalog().modes.map(m=>m.id))
export const isWorkMode=id=>modeIds.includes(id)
export function modeChangeDecision({next,current,modes,pending=false,loading=false,internalNeuroOffice=false}){
 const allowed=isWorkMode(next)||internalNeuroOffice===true&&next==='neurooffice'
 if(pending||loading||next===current||!allowed||!modes?.some(m=>m.id===next))return false
 return true
}
export function renderModeIdentity(id){
 const layout=document.querySelector('.layout')
 if(!layout||!isWorkMode(id))return
 layout.dataset.work=id
 document.dispatchEvent(new CustomEvent('chatik:work-mode',{detail:{id}}))
}
export function agentIdentity(host,provider,label,settled){
 host.classList.add('mode-speaker')
 const identity=document.createElement('span')
 identity.className='mode-agent-identity'
 const name=document.createElement('strong')
 name.textContent='Чатик';identity.append(name)
 const known={codex:'Codex',claude:'Claude Code',light:'AI STAR'}
 const actual=known[provider]||(!provider&&typeof label==='string'&&label!=='Чатик'?label:'')
 if(actual){const badge=document.createElement('span');badge.className='mode-agent-provider';badge.textContent=' ('+actual+')';identity.append(badge)}
 host.append(identity)
 if(settled){const status=document.createElement('small');status.className='mode-agent-action';status.dataset.status=settled;status.textContent={done:'Завершено',error:'Ошибка',stop:'Остановлено'}[settled]||'';host.append(status)}
}

// The badge is derived exclusively from positively verified auth.
export function headerState({selected,codex=false,claude=false,canClaude=true,canCodex=true,blocked=false}={}){
 const allowed=[]
 if(codex&&canCodex)allowed.push('codex')
 if(claude&&canClaude)allowed.push('claude')
 if(!allowed.includes(selected))return {label:'',alternative:null,enabled:false}
 const other=allowed.find(id=>id!==selected)||null
 return {label:selected==='codex'?'Кодекс':'Клод',alternative:other,enabled:!!other&&!blocked}
}
export function mountHeaderProvider({select,read,change}){
 const brand=document.querySelector('#rail .brand')
 if(!brand)return {sync(){}}
 const badge=document.createElement('button')
 badge.type='button';badge.className='mode-header-provider';badge.hidden=true
 brand.insertBefore(badge,brand.querySelector('#collapse'))
 let current
 function sync(){
  current=headerState(read())
  badge.hidden=!current.label
  badge.textContent=current.label
  badge.disabled=!current.enabled
  badge.classList.toggle('mode-switchable',current.enabled)
  badge.title=current.alternative?(current.enabled?'Переключить агента':'Переключение недоступно во время задачи'):'Подключённый агент'
  badge.setAttribute('aria-label',badge.title+': '+current.label)
 }
 badge.onclick=async()=>{const state=headerState(read());if(!state.enabled)return;await change(state.alternative);sync()}
 sync();return {sync}
}

const flags={
 DE:'<path fill="#161616" d="M0 0h30v7H0z"/><path fill="#dd0000" d="M0 7h30v7H0z"/><path fill="#ffce00" d="M0 14h30v7H0z"/>',
 NL:'<path fill="#ae1c28" d="M0 0h30v7H0z"/><path fill="#fff" d="M0 7h30v7H0z"/><path fill="#21468b" d="M0 14h30v7H0z"/>',
 FR:'<path fill="#002395" d="M0 0h10v21H0z"/><path fill="#fff" d="M10 0h10v21H10z"/><path fill="#ed2939" d="M20 0h10v21H20z"/>',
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
export function flagCode(country){
 const name=String(country||'').trim().toLocaleLowerCase()
 if(!name)return ''
 for(const code of Object.keys(flags)){
  if(code.toLowerCase()===name||['ru','en','de'].some(locale=>new Intl.DisplayNames([locale],{type:'region'}).of(code).toLocaleLowerCase()===name))return code
 }
 return ''
}
export function renderProxyFlag(button,country,status){
 if(!button)return
 const host=button.querySelector('#country'),code=flagCode(country)
 if(!host)return
 const name=String(country||'').trim()||'Регион не определён'
 const labels={unknown:'Не проверено',checking:'Проверяем',verified:'Прокси проверен',failed:'Не удалось проверить прокси',unavailable:'Проверка недоступна',online:'Прокси проверен',offline:'Не удалось проверить прокси',
  'region-mismatch':'Регион не совпадает','region-unconfirmed':'Регион не подтверждён'}
 const label=labels[status]||labels.unknown
 const short=button.querySelector('#routeLabel')
 if(short)short.textContent=({checking:'Проверяем…',online:'Проверен',verified:'Проверен',failed:'Сбой проверки',offline:'Сбой проверки',unavailable:'Нет проверки','region-mismatch':'Другой регион','region-unconfirmed':'Регион неясен'})[status]||'Не проверено'
 host.replaceChildren()
 if(code){const flag=document.createElement('span');flag.className='mode-proxy-flag';flag.setAttribute('aria-hidden','true');flag.innerHTML='<svg viewBox="0 0 30 21" xmlns="http://www.w3.org/2000/svg">'+flags[code]+'</svg>';host.append(flag)}
 else if(country){const text=document.createElement('span');text.className='mode-proxy-fallback';text.textContent=name;host.append(text)}
 const node=document.createElement('span');node.className='mode-proxy-status';node.textContent=label;host.append(node)
 button.dataset.proxyStatus=status in labels?status:'unknown';button.title=name+' · '+label+' · Проверить IP';button.setAttribute('aria-label',button.title)
}
