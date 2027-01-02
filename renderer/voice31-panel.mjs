import './voice31-panel.css'
import {capture,timing} from './voice31-transport.mjs'
const pretty={exact:'точное совпадение',requested:'выбран Deep',complex:'нужен план',confirmation:'подтверждение'}
export function panel({view,call,notify,navigate,active,allowed,metrics}){
 const host=view.dialog.querySelector('.al-conversation')
 const wrap=document.createElement('div')
 wrap.className='vd';wrap.hidden=true
 wrap.innerHTML='<div class="vd-pending" hidden><strong>Нужно подтверждение</strong><pre></pre><button type="button" class="vd-accept">Подтвердить</button><button type="button" class="vd-no">Отклонить</button></div><form><select aria-label="Режим обработки"><option>Auto</option><option>Fast</option><option>Deep</option></select><input maxlength="1500" aria-label="Команда Чатику" placeholder="Команда Чатику" autocomplete="off"><button type="button" class="vd-mic" aria-label="Локальная диктовка" title="Записать команду локально через TinyASR">Микр.</button><button type="submit" aria-label="Отправить команду">↑</button><button type="button" class="vd-abort" hidden>Стоп</button></form>'
 const drawer=document.createElement('section')
 drawer.className='vd-drawer';drawer.hidden=true
 drawer.innerHTML='<header><strong>Диалоги</strong><button class="vd-back" aria-label="Назад к разговору">Назад</button></header><select aria-label="Сохранённые диалоги"></select><div class="vd-actions"><button data-op="new">Новый</button><button data-op="export">Экспорт</button><button data-op="clear">Очистить</button><button data-op="delete">Удалить</button></div><p>История хранится на этом ПК в защищённом хранилище Windows для текущего профиля и ключа, без аудио. До удаления сохраняются 12 диалогов, последние 200 записей или 42 000 символов в каждом.</p><label><input type="checkbox"> При следующем запуске передать Google до 6 последних реплик и в режиме диспетчера до 8 ID активных задач. Требует включённой памяти.</label><details><summary>Диагностика</summary><pre></pre></details><p>Fast выполняет точные команды локально. Auto предлагает план для сложных запросов. Deep запрашивает согласие на обращение к Gemini. Live передаёт речь Google независимо от маршрута. Локальная диктовка через TinyASR доступна вне звонка.</p>'
 const history=document.createElement('button');history.type='button';history.textContent='История';history.className='vd-history';history.hidden=true
 host.querySelector('.al-subhead').append(history)
 host.append(wrap);view.panel.append(drawer)
 const status=document.createElement('span');status.className='vd-state';status.setAttribute('role','status')
 const meter=document.createElement('meter');meter.max=1;meter.setAttribute('aria-label','Уровень микрофона');meter.hidden=true
 view.dialog.querySelector('.al-status').append(status,meter)
 const get=s=>wrap.querySelector(s),field=get('input'),mode=get('select'),pending=get('.vd-pending'),yes=get('.vd-accept'),no=get('.vd-no'),mic=get('.vd-mic'),abort=get('.vd-abort'),list=drawer.querySelector('select'),resume=drawer.querySelector('input')
 const transcript=host.querySelector('.assistant-transcript')
 let navigating=false,enabled=false,seq=0,current='',proposal='',busy=false,timer,recording,refreshToken=0,request='',last=null
 const selection=()=>({model:document.getElementById('codexModel')?.value||'',effort:document.getElementById('effort')?.value||''})
 function renderRow(r){
  const n=document.createElement('div'),label=document.createElement('strong'),text=document.createElement('span'),time=document.createElement('time')
  n.className='assistant-line';n.dataset.role=r.role==='user'?'user':'assistant'
  if(r.role==='action')n.classList.add('vd-result')
  label.textContent=r.role==='user'?'Вы':r.role==='action'?(r.route||'Чатик'):'Чатик'
  time.textContent=new Date(r.speechAt??r.at).toLocaleString('ru-RU',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'})
  label.append(time);text.textContent=r.text+(r.interrupted?' · прервано':'')
  n.append(label,text);transcript.append(n)
  host.querySelector('.al-intro').hidden=true
  while(transcript.children.length>200)transcript.firstElementChild.remove()
  view.split();view.stick()
 }
 function paint(x){
  if(!x?.active||!Array.isArray(x.rows))return
  enabled=true;wrap.hidden=history.hidden=false;current=x.active
  if(x.mode)mode.value=x.mode
  list.replaceChildren(...x.dialogs.map(d=>new Option(new Date(d.created).toLocaleDateString('ru-RU')+' · '+d.title,d.id)))
  list.value=current;transcript.replaceChildren();view.split()
  host.querySelector('.al-intro').hidden=!!x.rows.length
  for(const row of x.rows)renderRow(row)
 }
 async function refresh(){
  if(!allowed()||busy||proposal)return
  const token=++refreshToken
  try{const x=await call('voice31:open');if(token===refreshToken&&allowed()&&!active()&&!busy&&!proposal)paint(x)}catch{if(enabled)clear()}
 }
 function sync(){
  mic.hidden=active()||busy;mic.disabled=!!proposal;meter.hidden=!active()||!enabled
  list.disabled=resume.disabled=active()||busy||!!proposal
  drawer.querySelectorAll('[data-op]').forEach(x=>x.disabled=active()||busy||!!proposal)
  get('button[type=submit]').disabled=busy||!!proposal||!!recording
  abort.hidden=!busy;field.disabled=busy||!!recording
 }
 function showBusy(value){busy=value;sync()}
 function cancel(){
  ++seq;clearTimeout(timer);request=proposal='';pending.hidden=true;showBusy(false)
  if(enabled)void call('voice31:cancel').catch(()=>{})
 }
 function clear(){
  ++refreshToken;cancel();void stopRecording(false);enabled=false;drawer.hidden=history.hidden=wrap.hidden=meter.hidden=true
  transcript.replaceChildren();view.split();host.querySelector('.al-intro').hidden=false
  list.replaceChildren();status.textContent=field.value=get('pre').textContent=drawer.querySelector('pre').textContent='';resume.checked=false;mode.value='Auto';last=null
 }
 function event(e){
  if(!enabled||!allowed())return
  if(e.kind==='voice31:storage-error'){status.textContent='История не сохранена';return}
  if(e.kind==='voice31:progress'){
   ++refreshToken
   request=e.requestId;status.textContent=e.route?'Deep · жду план':'Проверяю…';showBusy(true);return
  }
  if(e.kind!=='voice31:result')return
  const r=e.result
  if(e.background){renderRow({role:'action',route:r.decision?.route,at:Date.now(),text:r.message});return}
  if(r.requestId&&r.requestId!==request&&r.requestId!==proposal)return
  last=r;showBusy(false)
  const route=r.decision?.route||''
  status.textContent=[route,({pending:'жду ответа',blocked:'нужна проверка',observed:'сводка',cancelled:'отменено',queued:'в очереди',scheduled:'в расписании',requested:'отправлено',selected:'выбрано'})[r.outcome]||''].filter(Boolean).join(' · ')
  if(r.outcome==='pending'){
   if(view.dialog.hasAttribute('data-mini'))view.collapse(false)
   proposal=r.requestId;get('pre').textContent=r.message;pending.hidden=false;yes.disabled=no.disabled=false
   clearTimeout(timer);timer=setTimeout(()=>{if(proposal===r.requestId){cancel();status.textContent='Предложение устарело'}},Math.max(1,r.expiresAt-Date.now()))
  }else if(r.outcome!=='navigate')renderRow({role:'action',route,at:Date.now(),text:r.message})
  sync()
 }
 async function resolve(accept){
  const id=proposal
  if(!id||busy)return
  clearTimeout(timer);yes.disabled=no.disabled=true;showBusy(true);status.textContent='Проверяю цель…'
  try{
   const r=await call('voice31:resolve',{requestId:id,accept})
   if(id!==proposal)return
   if(r.navigation){
    navigating=true
    if(!await navigate?.(r.navigation))throw Error('Переход отменён. Проверьте черновик и выбранный проект.')
    await call('voice31:navigated',{requestId:id})
   }
  }catch(e){status.textContent='Действие не подтверждено';notify(String(e.message))}
  finally{navigating=false;if(proposal===id){pending.hidden=true;proposal='';showBusy(false)}}
 }
 yes.onclick=()=>resolve(true);no.onclick=()=>resolve(false)
 abort.onclick=()=>{cancel();status.textContent='Ожидание остановлено'}
 mode.onchange=()=>{cancel();void call('voice31:mode',{mode:mode.value}).catch(()=>notify('Режим недоступен.'));status.textContent=''}
 get('form').onsubmit=async e=>{
  e.preventDefault()
  const text=field.value.trim()
  if(!text||busy||proposal||!allowed()||recording)return
  const token=++seq;request=crypto.randomUUID()
  field.value='';showBusy(true);renderRow({role:'user',text,at:Date.now()})
  try{await call('voice31:request',{text,requestId:request,mode:mode.value,selection:selection()})}
  catch(e){if(token===seq){field.value=text;notify(String(e.message))}}
  finally{if(token===seq){showBusy(false);field.focus()}}
 }
 function hide(){drawer.hidden=true;history.focus()}
 history.onclick=async()=>{drawer.hidden=false;sync();drawer.querySelector('button').focus();if(!active()&&!proposal)await refresh()}
 drawer.querySelector('button').onclick=hide
 drawer.onkeydown=e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();hide()}}
 drawer.querySelector('details').ontoggle=()=>{
  const t=last?.timing,reason=last?.decision?.reason
  drawer.querySelector('pre').textContent=[reason?'Маршрут · '+(pretty[reason]||reason):'',t?.confirmedMs?'До подтверждения с учётом ожидания '+Math.round(t.confirmedMs)+' мс':'',t?'Локально '+(t.localMs?.toFixed(1)??'—')+' мс · провайдер '+(t.providerMs?.toFixed(1)??'—')+' мс · '+(t.tokens??'—')+' ток.':'',metrics()].filter(Boolean).join('\n')
 }
 async function change(action){
  if(active()||busy||proposal)return notify('Сначала завершите разговор или запрос.')
  if(['clear','delete'].includes(action)&&!window.confirm(action==='delete'?'Удалить диалог с этого ПК?':'Очистить историю диалога?'))return
  try{
   if(action==='export'){
    const token=seq,x=await call('voice31:export',{id:current})
    if(token!==seq||!allowed()||x.active!==current)return
    const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify({id:x.active,rows:x.rows},null,2)],{type:'application/json'}))
    a.download='chatik-voice-'+current+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);return
   }
   const x=await call('voice31:history',{action,id:action==='select'?list.value:current})
   if(allowed()){paint(x);hide()}
  }catch(e){notify(String(e.message))}
 }
 list.onchange=()=>change('select')
 for(const b of drawer.querySelectorAll('[data-op]'))b.onclick=()=>change(b.dataset.op)
 async function stopRecording(use){
  const r=recording;if(!r)return
  recording=null;clearTimeout(r.timer);r.node?.disconnect();r.src?.getTracks().forEach(t=>t.stop());void r.ctx?.close()
  mic.textContent='Микр.';sync();await call('voice:revoke').catch(()=>{})
  if(!use||!allowed()||!r.size||r.stats.counts.lost){if(use)notify('Нет цельной записи. Повторите команду.');return}
  showBusy(true)
  try{
   const pcm=new Float32Array(r.size);let pos=0
   for(const chunk of r.chunks){for(const x of chunk)pcm[pos++]=x/32768;chunk.fill(0)}
   const result=await call('voice:transcribe',{bytes:pcm.buffer,lang:'ru'})
   if(seq===r.token&&allowed()&&!active()){field.value=String(result?.text||'').slice(0,1500);status.textContent='Проверьте команду'}
  }catch{notify('TinyASR недоступен. Проверьте настройки диктовки.')}finally{showBusy(false);field.focus()}
 }
 mic.onclick=async()=>{
  if(recording)return stopRecording(true)
  if(active()||busy||proposal||!allowed())return
  const r=recording={size:0,chunks:[],stats:timing(),token:++seq}
  sync();mic.textContent='Стоп'
  try{
   await call('voice:arm')
   if(r!==recording)return
   const stream=await navigator.mediaDevices.getUserMedia({video:false,audio:{echoCancellation:true,noiseSuppression:true}})
   if(r!==recording){stream.getTracks().forEach(t=>t.stop());return}
   r.src=stream;r.ctx=new AudioContext({sampleRate:48000});await r.ctx.resume()
   r.node=await capture({ctx:r.ctx,source:r.ctx.createMediaStreamSource(stream),current:()=>r===recording,stats:r.stats,level:v=>{meter.hidden=false;meter.value=v},barge:()=>{},backend:()=>{},failure:()=>stopRecording(false),send:({bytes,seq})=>{
    if(r.size+bytes.byteLength/2>480000){void stopRecording(true);return {ok:false}}
    r.chunks.push(new Int16Array(bytes));r.size+=bytes.byteLength/2;return {ok:true,seq}
   }})
   if(r!==recording){r.node.disconnect();return}
   r.timer=setTimeout(()=>stopRecording(true),29000)
  }catch{if(r===recording){void stopRecording(false);notify('Микрофон недоступен.')}}
 }
 return {refresh,sync,event,clear,cancel,scopeChanged(){if(!navigating&&(request||proposal||busy))cancel()},stopRecording,level:v=>{meter.value=v},options:()=>({selection:selection(),mode:mode.value,resume:resume.checked,transport:1})}
}
