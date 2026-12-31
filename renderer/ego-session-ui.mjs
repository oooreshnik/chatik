// Optional bounded Ego Browser panel. No model raw tool, no automatic direct connection.
import './ego-session.css'
const el=(tag,cls='',text='')=>{const n=document.createElement(tag);n.className=cls;n.textContent=text;return n}
const btn=(text,handler)=>{const n=el('button','',text);n.type='button';n.onclick=handler;return n}
export function mountEgoSession(host,{call,confirm=async()=>false,notify=()=>{},refreshOnMount=true}){
 const wrap=el('section','ego-session'),head=el('div','ego-session-head'),title=el('strong','','Ego Browser MCP'),status=el('small','ego-session-status','Не проверено')
 status.setAttribute('role','status');head.append(title,status)
 const intro=el('p','ego-session-warning','Ego — внешний браузер. Защищённый маршрут Nest не подтверждён. Отдельная область вкладок, но cookies профиля Ego Default могут быть общими. Одна отдельная сессия для выбранного чата: только открытие подтверждённого HTTPS-адреса и чтение видимого текста.')
 const onboarding=el('div','ego-session-onboarding'),installText=el('p','','Установите Ego с официального сайта, пройдите настройку браузера, затем вернитесь в Чатик и проверьте подключение. Автоматической установки или правок настроек Codex не будет.')
 const download=btn('Скопировать сайт Ego',()=>copy('download')),guide=btn('Скопировать инструкцию Windows',()=>copy('guide'));onboarding.append(installText,download,guide)
 const actions=el('div','ego-session-actions'),discover=btn('Проверить MCP',()=>act('discover',{},'Проверен локальный MCP')),select=el('label','ego-session-consent'),check=el('input');check.type='checkbox'
 select.append(check,el('span','','Выбрать Ego Default и временный внешний маршрут'))
 const connect=btn('Подключить',connectNow),stop=btn('Остановить / отключить',disconnect)
 actions.append(discover,select,connect,stop)
 const navigation=el('div','ego-session-actions'),url=el('input','ego-session-url');url.type='url';url.maxLength=1500;url.placeholder='https://example.com/'
 const open=btn('Открыть адрес',navigate),read=btn('Прочитать страницу',()=>act('read',{},null));navigation.append(url,open,read)
 const result=el('pre','ego-session-result');result.hidden=true;result.setAttribute('aria-label','Непроверенный текст страницы')
 const journal=el('div','ego-session-journal'),note=el('small','','Клики, формы, отправки, загрузки, платежи, второй профиль и произвольный код отключены.')
 wrap.append(head,intro,onboarding,actions,navigation,result,journal,note);host.append(wrap)
 let revision=0,dead=false,state=null,discovered=false,pending=false,opened=false,closing=false
 const labels={disconnected:'Не подключён',connecting:'Подключаем',connected:'Подключён · внешний маршрут',stopping:'Останавливаем','connection-lost':'Связь потеряна · отключите сеанс'}
 const events={connect:'Подключение',navigate:'Открытие адреса',read:'Чтение',disconnect:'Отключение'}
 const outcomes={ok:'Готово',failed:'Не подтверждено','revoked-cleanup-unverified':'Доступ отозван, закрытие не подтверждено'}
 function paint(){
  const s=state||{}
  status.textContent=(pending?'Проверяем…':labels[s.state]||'Не подключён')+(s.version?' · MCP '+s.version:'')
  if(s.otherChat===true)status.textContent='Сессия уже открыта в другом чате. Вернитесь туда, чтобы закрыть её.'
  if(s.cleanupConfirmed===false)status.textContent+=' · закрытие окна не подтверждено'
  onboarding.hidden=s.installed===true
  discover.disabled=!s.eligible||!s.installed||pending||s.connected
  select.hidden=!discovered||s.connected||s.otherChat||!s.eligible
  connect.hidden=select.hidden;connect.disabled=!check.checked||pending||!s.eligible
  stop.hidden=!(s.owned===true&&(s.connected||s.state==='connecting'||s.state==='stopping'||s.state==='connection-lost'));stop.disabled=closing
  navigation.hidden=!s.connected;open.disabled=pending||!url.value.trim();read.disabled=pending||!opened
  journal.replaceChildren(...(s.journal||[]).slice(-8).reverse().map(e=>el('small','',events[e.event]+' · '+(outcomes[e.outcome]||'Не подтверждено')+' · '+new Date(e.at).toLocaleTimeString('ru-RU'))))
 }
 async function refresh(){
  const t=revision;try{const next=await call('integrations:ego-state',{});if(!dead&&t===revision){state=next;if(next?.owned!==true){opened=false;result.hidden=true;result.textContent='';url.value='';if(next?.otherChat){discovered=false;check.checked=false}}paint()}}catch{if(!dead&&t===revision){state=null;opened=false;result.hidden=true;result.textContent='';paint()}}
 }
 async function copy(key){const v=state?.installInfo?.[key];if(typeof v==='string'&&/^https:\/\/lite\.ego\.app\//.test(v)){await navigator.clipboard.writeText(v);notify('Ссылка скопирована')}}
 async function act(op,args,message){
  if(dead||pending||closing)return
  const t=++revision;pending=true;paint()
  try{
   const value=await call('integrations:ego-'+op,args)
   if(dead||t!==revision)return
   if(op==='connect'&&value?.connected!==true)throw Error('Connection not confirmed')
   if(op==='discover'){discovered=value?.available===true;if(!discovered)throw Error('Discovery not confirmed')}
   if(op==='navigate'){opened=value?.ok===true;if(!opened)throw Error('Navigation not confirmed')}
   if(op==='read'&&value?.untrusted===true){result.textContent=value.title+'\n'+value.url+'\n\n'+value.snapshot;result.hidden=false}
   if(message)notify(message)
  }catch{if(!dead&&t===revision){if(op==='navigate'||op==='read'){opened=false;result.hidden=true;result.textContent=''}notify('Ego не подтвердил операцию. Проверьте подключение.')}}
  finally{if(!dead&&t===revision){pending=false;await refresh()}}
 }
 async function connectNow(){
  if(!discovered||!check.checked||pending)return
  // Native main asks for the exact chat-bound external route consent.
  await act('connect',{profile:'Default',route:'external-direct',confirmed:true},'Ego подключён')
 }
 async function navigate(){
  const chosen=url.value.trim();if(!chosen||pending)return
  // Native main confirms the exact HTTPS address.
  if(url.value.trim()!==chosen)return
  result.hidden=true;result.textContent='';opened=false;await act('navigate',{url:chosen,confirmed:true},'Адрес открыт')
 }
 async function disconnect(){
  if(dead||closing)return
  ++revision;closing=true;pending=false;opened=false;discovered=false;check.checked=false;result.hidden=true;result.textContent='';paint()
  try{const r=await call('integrations:ego-disconnect',{});notify(r?.cleanupConfirmed===false?'Доступ отозван; закрытие внешней вкладки не подтверждено.':'Доступ Chatik к Ego отозван')}catch{notify('Не удалось подтвердить остановку. Проверьте окно Ego.')}
  finally{closing=false;await refresh()}
 }
 check.onchange=paint;url.oninput=paint
 paint();if(refreshOnMount)void refresh()
 return {refresh,clear(){revision++;pending=false;discovered=false;opened=false;check.checked=false;url.value='';result.hidden=true;result.textContent='';state=null;paint()},dispose(){dead=true;revision++;wrap.remove()}}
}

