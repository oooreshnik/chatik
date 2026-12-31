// Settings integrations panel. Role outline remains inert; Ego has its own explicit bounded session.
import {mountEgoSession} from './ego-session-ui.mjs'
const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n}
const statusText={'unavailable':'Недоступно в текущем режиме','bound':'Проект привязан · сеанс по задаче','not-connected':'Не подключено','installed-unverified':'Установлен · не подключён','not-detected':'Не обнаружен','connected':'Подключён · внешний маршрут','connection-lost':'Связь потеряна','connecting':'Подключение','stopping':'Остановка'}
export function mountIntegrationsPanel({host,call,notify=()=>{},confirm=null}){
 const wrap=el('section','nd-integrations'),title=el('h3','','Инструменты и интеграции'),summary=el('p','nd-integrations-note'),list=el('div','nd-integrations-list')
 const heading=el('h4','','Роли и схема процесса'),hint=el('p','nd-integrations-note','Здесь только план этапов. Ничего не запускается и не активируется автоматически.')
 const picker=el('select');picker.setAttribute('aria-label','Выберите роль')
 const add=el('button','','Добавить этап'),clear=el('button','','Очистить'),actions=el('div','nd-integrations-actions')
 const text=el('textarea');text.rows=7;text.maxLength=4096;text.spellcheck=false;text.setAttribute('aria-label','JSON-схема процесса')
 const steps=el('ol','nd-integrations-steps'),validate=el('button','','Проверить JSON'),msg=el('p','nd-integrations-note');msg.setAttribute('role','status')
 for(const b of [add,clear,validate])b.type='button'
 actions.append(picker,add,clear)
 const egoHost=el('div','nd-ego-host')
 wrap.append(title,summary,list,egoHost,heading,hint,actions,steps,text,validate,msg);host.append(wrap)
 // Settings are built before setup. The authorized models tab calls refresh().
 const egoUI=typeof confirm==='function'?mountEgoSession(egoHost,{call,confirm,notify,refreshOnMount:false}):null
 egoHost.hidden=!egoUI
 let view=null,ids=[],serial=0,pending=false
 function render(){
  summary.textContent=view?'Скиллы: '+view.skillsCount+' доступны · '+view.activeSkills+' применяются':'Статус недоступен'
  list.replaceChildren(...(view?.integrations||[]).map(row=>{
   const card=el('div','nd-integrations-card');card.append(el('strong','',row.label),el('span','',statusText[row.state]||'Недоступно'),el('small','',row.detail));return card
  }))
  picker.replaceChildren(...(view?.roles||[]).map(r=>{const o=el('option','',r.label);o.value=r.id;o.title=r.skills.map(s=>s.title).join(', ');return o}))
  drawSteps()
 }
 function drawSteps(){
  steps.replaceChildren(...ids.map(id=>{const role=view?.roles.find(r=>r.id===id);return el('li','',role?role.label+' · '+role.skills.map(s=>s.title).join(', '):id)}))
  add.disabled=pending||!view?.roles.length||ids.length>=8;clear.disabled=!ids.length&&!text.value
  validate.disabled=pending||!view;picker.disabled=pending
 }
 function message(v){msg.textContent=v}
 async function refresh(){
  void egoUI?.refresh()
  const stamp=++serial
  view=null;ids=[];text.value='';pending=false;message('');render()
  try{const data=await call('integrations:state',{});if(stamp!==serial)return;view=data;render()}
  catch{if(stamp===serial){message('Каталог недоступен в текущем режиме.');render()}}
 }
 async function exportIds(next){
  const stamp=++serial;pending=true;drawSteps()
  try{const result=await call('integrations:export',{roles:next});if(stamp!==serial)return;ids=next;text.value=result;message('JSON можно скопировать в другой профиль. Ничего не запущено.')}
  catch{if(stamp===serial)message('Роль больше недоступна. Обновите настройки.')}
  finally{if(stamp===serial){pending=false;drawSteps()}}
 }
 add.onclick=()=>{if(!add.disabled)void exportIds([...ids,picker.value])}
 clear.onclick=()=>{serial++;pending=false;ids=[];text.value='';drawSteps();message('')}
 validate.onclick=async()=>{
  if(validate.disabled)return
  const stamp=++serial;pending=true;drawSteps()
  try{const result=await call('integrations:import',{text:text.value});if(stamp!==serial)return;ids=result.steps.map(s=>s.role);message('Схема проверена, но не запущена.')}
  catch{if(stamp===serial){message('Недопустимый JSON или недоступная роль.');notify('Схема не импортирована')}}
  finally{if(stamp===serial){pending=false;drawSteps()}}
 }
 text.oninput=()=>{serial++;pending=false;ids=[];drawSteps();message('Проверка ещё не выполнена.')}
 render()
 return {refresh,clearEgo(){egoUI?.clear()},destroy(){serial++;egoUI?.dispose();wrap.remove()}}
}
