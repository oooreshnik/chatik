/* 2.1: one actual composer; scoped secondary read-only view or existing Ego MCP panel.
 * No new execution authority, no duplicate editor, no embedded external browser. */
const text=(v,max=200)=>typeof v==='string'?v.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,'').slice(0,max):''
const id=v=>typeof v==='string'&&v.length>0&&v.length<=4096
const arr=v=>Array.isArray(v)?v:[]
const statusLabels={preparing:'Подготовка',thinking:'Думает',reading:'Читает',editing:'Редактирует',tool:'Инструмент',approval:'Ждёт подтверждения',responding:'Отвечает',checking:'Проверяет',working:'В работе',running:'В работе',stopping:'Останавливается',completed:'Завершено',error:'Ошибка',cancelled:'Остановлено'}
export function workspaceScope(v){
 if(!v||v.allowed!==true||![v.profileId,v.projectId,v.root,v.chatId].every(id))return null
 return {profileId:v.profileId,projectId:v.projectId,root:v.root,chatId:v.chatId,title:text(v.title,160)||'Чат',projectName:text(v.projectName,120)||'Проект',egoAllowed:v.egoAllowed===true,egoReason:text(v.egoReason,240),epoch:id(v.epoch)?v.epoch:null}
}
const locationKey=s=>s?JSON.stringify([s.profileId,s.projectId,s.root]):null
const fullKey=s=>s?JSON.stringify([s.profileId,s.projectId,s.root,s.chatId,s.epoch]):null
export function sameProject(a,b){return !!a&&!!b&&locationKey(a)===locationKey(b)}
export function secondaryChats(scope,input){
 const s=workspaceScope({...scope,allowed:!!scope});if(!s)return []
 const seen=new Set(),out=[]
 for(const c of arr(input)){
  if(!c||!id(c.id)||c.id===s.chatId||seen.has(c.id)||c.profileId!==s.profileId||c.projectId!==s.projectId||c.root!==s.root)continue
  seen.add(c.id)
  const messages=arr(c.messages).filter(m=>m&&['user','assistant'].includes(m.role)&&typeof m.text==='string').slice(-14).map(m=>({role:m.role,text:text(m.text,4200),error:!!m.error,cancelled:!!m.cancelled}))
  const active=c.active===true,status=typeof c.status==='string'&&Object.hasOwn(statusLabels,c.status)?c.status:null
  out.push({id:c.id,title:text(c.title,160)||'Чат',messages,active,status,provider:text(c.provider,40)})
  if(out.length>=200)break
 }
 return out
}
export function normalizeDivider(v){return Number.isFinite(v)?Math.min(70,Math.max(30,v)):52}
const e=(tag,cls='',value='')=>{const el=document.createElement(tag);if(cls)el.className=cls;if(value!=='')el.textContent=String(value);return el}
const btn=(value,handler,cls='')=>{const b=e('button',cls,value);b.type='button';b.onclick=handler;return b}
function options(s,rows,selected){
 if(s.options.length!==rows.length||rows.some(([v,t],i)=>s.options[i]?.value!==v||s.options[i]?.textContent!==t)){s.replaceChildren(...rows.map(([v,t])=>{const o=e('option','',t);o.value=v;return o}))}
 s.value=rows.some(x=>x[0]===selected)?selected:rows[0]?.[0]||''
}
export function mountSplitWorkspace({workbench,chatPane,button,getScope,getChats,onSelect,openPrimary,openPreview,egoCall,mountEgo,notify=()=>{},focusPrimary=()=>{}}){
 if(!workbench||!chatPane||!button||typeof getScope!=='function'||typeof getChats!=='function'||typeof onSelect!=='function'||typeof openPrimary!=='function')return null
 const primaryHead=e('div','sw-primary-head'),primaryTitle=e('strong'),primaryStatus=e('small','','Редактирование и отправка здесь')
 primaryHead.append(primaryTitle,primaryStatus);primaryHead.hidden=true;chatPane.prepend(primaryHead)
 const divider=e('div','sw-divider');divider.tabIndex=0;divider.hidden=true;divider.setAttribute('role','separator');divider.setAttribute('aria-label','Размер двух панелей');divider.setAttribute('aria-valuemin','30');divider.setAttribute('aria-valuemax','70')
 const right=e('section','sw-secondary');right.hidden=true;right.setAttribute('aria-label','Вторая рабочая панель')
 const header=e('header','sw-head'),heading=e('div','sw-title'),rightTitle=e('strong','','Вторая панель'),rightMode=e('small','','Просмотр');heading.append(rightTitle,rightMode)
 const closeButton=btn('×',()=>close({focus:true}),'sw-close');closeButton.setAttribute('aria-label','Закрыть разделение рабочей области');closeButton.title='Закрыть разделение'
 header.append(heading,closeButton)
 const typeLabel=e('label','sw-label','Панель'),type=e('select');type.setAttribute('aria-label','Тип второй панели');typeLabel.append(type)
 const chatControls=e('div','sw-chat-controls'),selectLabel=e('label','sw-label','Второй чат'),picker=e('select');picker.setAttribute('aria-label','Выберите другой чат текущего проекта');selectLabel.append(picker)
 const swap=btn('Сделать активным',()=>switchTo(),'sw-swap'),state=e('p','sw-state');state.setAttribute('role','status')
 chatControls.append(selectLabel,swap,state)
 const chatHint=e('p','sw-note','Последние 14 сохранённых сообщений · только чтение. Черновик и действия в активном чате. Переключите его кнопкой выше.')
 const transcript=e('div','sw-transcript');transcript.tabIndex=0;transcript.setAttribute('aria-label','История второго чата')
 const chatBody=e('div','sw-chat-body');chatBody.append(chatControls,chatHint,transcript)
 const egoBody=e('div','sw-ego-body'),egoHint=e('p','sw-note','Ego открывает настоящую вкладку во внешнем браузере. Здесь только его подтверждённые операции и прочитанный видимый текст; встроенная страница и управление чужими вкладками не поддерживаются.')
 const egoHost=e('div','sw-ego-host');egoBody.append(egoHint,egoHost);egoBody.hidden=true
 right.append(header,typeLabel,chatBody,egoBody);workbench.append(divider,right)
 let active=false,scope=null,choice='chat',selectedId='',ratio=52,stacked=false,serial=0,renderKey='',egoPanel=null,egoKey=null,drag=null,switching=false
 const current=()=>workspaceScope(getScope())
 const still=s=>active&&!!s&&fullKey(s)===fullKey(current())
 const setFocus=which=>{if(active)workbench.dataset.swFocus=which}
 const focusPrimaryEvent=()=>setFocus('primary'),focusRightEvent=()=>setFocus('secondary')
 chatPane.addEventListener('focusin',focusPrimaryEvent);chatPane.addEventListener('pointerdown',focusPrimaryEvent)
 right.addEventListener('focusin',focusRightEvent);right.addEventListener('pointerdown',focusRightEvent)
 function resize(){
  const width=workbench.getBoundingClientRect().width
  stacked=width>0&&width<660;workbench.dataset.swStacked=String(stacked)
  divider.setAttribute('aria-orientation',stacked?'horizontal':'vertical');divider.setAttribute('aria-valuenow',String(Math.round(ratio)))
  workbench.style.setProperty('--sw-primary',ratio+'%')
 }
 const ro=typeof ResizeObserver==='function'?new ResizeObserver(resize):null;ro?.observe(workbench)
 function setRatio(value){ratio=normalizeDivider(value);resize()}
 divider.addEventListener('pointerdown',ev=>{if(!active||ev.button!==0)return;drag=ev.pointerId;divider.setPointerCapture?.(ev.pointerId);ev.preventDefault()})
 divider.addEventListener('pointermove',ev=>{if(drag!==ev.pointerId||!active)return;const r=workbench.getBoundingClientRect(),value=stacked?(ev.clientY-r.top)/(r.height||1):(ev.clientX-r.left)/(r.width||1);setRatio(value*100)})
 const stopDrag=ev=>{if(drag===ev.pointerId){drag=null;if(divider.hasPointerCapture?.(ev.pointerId))divider.releasePointerCapture(ev.pointerId)}}
 divider.addEventListener('pointerup',stopDrag);divider.addEventListener('pointercancel',stopDrag);divider.addEventListener('lostpointercapture',()=>{drag=null})
 divider.addEventListener('keydown',ev=>{if(!active)return;const delta=(stacked?ev.key==='ArrowDown':ev.key==='ArrowRight')?5:(stacked?ev.key==='ArrowUp':ev.key==='ArrowLeft')?-5:0;if(delta){ev.preventDefault();setRatio(ratio+delta)}else if(ev.key==='Home'||ev.key==='End'){ev.preventDefault();setRatio(ev.key==='Home'?30:70)}})
 function clearEgo(){egoKey=null;if(egoPanel){egoPanel.clear?.();egoPanel.dispose?.();egoPanel=null}egoHost.replaceChildren()}
 function ensureEgo(s){
  const k=fullKey(s)
  if(egoKey===k&&egoPanel)return
  clearEgo()
  if(!s.egoAllowed||!s.epoch||typeof mountEgo!=='function'||typeof egoCall!=='function'){egoHost.append(e('p','sw-empty',s.egoReason||'Ego доступен только в подтверждённом локальном основном профиле Pro.'));return}
  egoKey=k
  const allowed=()=>active&&choice==='ego'&&egoKey===k&&still(s)&&current()?.egoAllowed===true
  egoPanel=mountEgo(egoHost,{call:async(op,args)=>{if(!allowed()||!/^integrations:ego-(?:state|discover|connect|navigate|read|disconnect)$/.test(op))throw Error('Область Ego изменена.');const answer=await egoCall(s,op,args);if(!allowed())throw Error('Область Ego изменена.');return answer},notify:message=>{if(allowed())notify(message)}})
 }
 function renderChat(s,rows){
  const previous=selectedId,available=rows.find(c=>c.id===selectedId)
  if(!available)selectedId=rows[0]?.id||''
  options(picker,[...(rows.length?rows.map(c=>[c.id,c.title]):[['','Нет других чатов']])],selectedId);picker.disabled=!rows.length||switching
  const c=rows.find(x=>x.id===selectedId),label=c?(c.active?(statusLabels[c.status]||'В работе'):(statusLabels[c.status]&&!['working','running','thinking','reading','editing','tool','approval','responding','checking','preparing','stopping'].includes(c.status)?statusLabels[c.status]:'Нет активного запуска')):'Нет второго чата в этом проекте'
  state.textContent=label+(c?.provider?' · '+c.provider:'');swap.disabled=!c||switching
  rightTitle.textContent=c?.title||'Другой чат';rightMode.textContent='Только чтение · '+s.projectName
  const key=JSON.stringify([s.profileId,s.projectId,c?.id,c?.messages])
  if(key===renderKey)return
  const scroll=transcript.scrollTop,nearEnd=transcript.scrollHeight-transcript.scrollTop-transcript.clientHeight<70
  transcript.replaceChildren()
  if(!c)transcript.append(e('p','sw-empty','Создайте или выберите существующий чат этого проекта в обычном режиме.'))
  else if(!c.messages.length)transcript.append(e('p','sw-empty','В сохранённой истории пока нет сообщений.'))
  else for(const m of c.messages){const block=e('article','sw-message');block.dataset.role=m.role;block.append(e('strong','',m.role==='user'?'Вы':'Ответ агента'),e('p','',m.text||'Текст отсутствует'));if(m.error||m.cancelled)block.append(e('small','',m.cancelled?'Остановлено':'Ответ с ошибкой'));transcript.append(block)}
  renderKey=key
  if(previous!==selectedId||nearEnd)transcript.scrollTop=transcript.scrollHeight;else transcript.scrollTop=scroll
 }
 function sync(){
  const next=current();button.disabled=!next;button.title=next?'Разделить рабочую область: чат, второй чат или Ego Browser':'Выберите существующий чат в рабочем проекте';button.setAttribute('aria-label',button.title)
  if(!active)return
  if(!next||!sameProject(next,scope)){close({focus:false});return}
  const prior=scope,changed=fullKey(next)!==fullKey(scope);scope=next
  if(changed){serial++;switching=false;clearEgo();if(selectedId===next.chatId)selectedId=prior.chatId;renderKey=''}
  primaryTitle.textContent='Активный чат · '+next.title
  const rows=secondaryChats(next,getChats(next));if(choice==='ego'&&!next.egoAllowed){choice='chat';clearEgo()}
  options(type,[['chat','Другой чат · просмотр'],...(next.egoAllowed?[['ego','Ego Browser · внешний']]:[]),...(typeof openPreview==='function'?[['preview','Редактор / локальное превью']]:[])],choice)
  type.value=choice;chatBody.hidden=choice!=='chat';egoBody.hidden=choice!=='ego'
  if(choice==='ego'){rightTitle.textContent='Ego Browser';rightMode.textContent='Привязан к активному чату · '+next.title;ensureEgo(next)}else{clearEgo();renderChat(next,rows)}
  resize()
 }
 function open(kind){
  if(kind==='preview'&&typeof openPreview==='function'){close({focus:false});openPreview();return true}
  const s=current();if(!s)return false
  if(active){if(kind==='ego'&&s.egoAllowed||kind==='chat'){choice=kind;sync()}return true}
  openPrimary();const next=current();if(!next||!sameProject(s,next)||s.chatId!==next.chatId)return false
  active=true;scope=next;serial++;selectedId='';renderKey='';switching=false
  const candidates=secondaryChats(next,getChats(next));choice=kind==='ego'&&next.egoAllowed?'ego':kind==='chat'?'chat':candidates.length?'chat':next.egoAllowed?'ego':'chat'
  workbench.classList.add('sw-open');workbench.dataset.swFocus='primary';divider.hidden=false;right.hidden=false;primaryHead.hidden=false
  button.setAttribute('aria-expanded','true');button.setAttribute('aria-pressed','true');button.classList.add('active')
  sync();return true
 }
 function close({focus=false}={}){
  if(!active)return false
  active=false;serial++;switching=false;drag=null;scope=null;selectedId='';renderKey='';clearEgo();transcript.replaceChildren();type.replaceChildren();picker.replaceChildren();primaryTitle.textContent='';rightTitle.textContent='Вторая панель';state.textContent=''
  primaryHead.hidden=divider.hidden=right.hidden=true;workbench.classList.remove('sw-open');delete workbench.dataset.swFocus;delete workbench.dataset.swStacked;workbench.style.removeProperty('--sw-primary')
  button.classList.remove('active');button.setAttribute('aria-expanded','false');button.setAttribute('aria-pressed','false');if(focus)focusPrimary();return true
 }
 async function switchTo(){
  if(!active||choice!=='chat'||switching||!scope)return
  const s=current(),c=secondaryChats(s,getChats(s)).find(x=>x.id===selectedId);if(!c||!still(s))return sync()
  const stamp=++serial,prior=s.chatId;switching=true;swap.disabled=true;picker.disabled=true
  try{
   if(await onSelect(s,c.id)!==true)throw Error('Не удалось переключить чат.')
   const next=current()
   if(active&&sameProject(s,next)&&next?.chatId===c.id){scope=next;selectedId=prior;renderKey='';switching=false;sync();setFocus('primary');focusPrimary()}
  }catch{if(active&&stamp===serial){notify('Не удалось безопасно переключить чат.');switching=false;sync()}}
  finally{if(active&&stamp===serial){switching=false;sync()}}
 }
 type.onchange=()=>{if(!active)return;if(type.value==='preview'&&typeof openPreview==='function'){close({focus:false});openPreview();return}choice=type.value;renderKey='';sync()}
 picker.onchange=()=>{if(!active)return;selectedId=picker.value;renderKey='';sync()}
 button.onclick=()=>active?close({focus:true}):open()
 button.setAttribute('aria-expanded','false');button.setAttribute('aria-pressed','false');sync()
 return {open,close,sync,refreshEgo(){if(active&&choice==='ego'&&still(scope))void egoPanel?.refresh()},active:()=>active,clear(){close({focus:false});sync()},dispose(){close({focus:false});ro?.disconnect();chatPane.removeEventListener('focusin',focusPrimaryEvent);chatPane.removeEventListener('pointerdown',focusPrimaryEvent);right.removeEventListener('focusin',focusRightEvent);right.removeEventListener('pointerdown',focusRightEvent);primaryHead.remove();divider.remove();right.remove();button.onclick=null}}
}

