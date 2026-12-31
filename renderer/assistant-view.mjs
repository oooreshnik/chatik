import {createElement as glyph,AudioLines,Settings2,X,Minus,Maximize2,Mic,MicOff,VolumeX,PhoneOff,Phone,Clock3,ShieldCheck,
 MessagesSquare,ArrowDown,GripVertical,FolderOpen,MessageSquarePlus,FilePenLine,ChevronLeft,KeyRound,Globe,Brain,Bell,
 Headphones,ChevronRight,Check,Trash2,Info,BookOpen,RotateCcw,Volume2,Unplug,LoaderCircle,Radio,Pause,LockKeyhole} from 'lucide'
import {flight} from '../chatik-assets/flight.mjs'

const icons={AudioLines,Settings2,X,Minus,Maximize2,Mic,MicOff,PhoneOff,Phone,Clock3,ShieldCheck,MessagesSquare,ArrowDown,GripVertical,FolderOpen,MessageSquarePlus,FilePenLine,ChevronLeft,KeyRound,Globe,Brain,Bell,Headphones,ChevronRight,Check,Trash2,Info,BookOpen,RotateCcw,Volume2,Unplug,LoaderCircle,Radio,Pause,LockKeyhole}
const icon=name=>glyph(icons[name],{width:20,height:20,'stroke-width':1.85,'aria-hidden':true})
const el=(tag,cls,text)=>{const n=document.createElement(tag);n.className=cls;if(text)n.textContent=text;return n}
const format=s=>[Math.floor(s/60),s%60].map(n=>String(n).padStart(2,'0')).join(':')

// Only static interface copy is parsed as HTML. Speech, server errors, URLs and
// user input are inserted separately with textContent.
export function assistantView(button){
 const autoControl=el('section','al-auto-approval')
 const autoTitle=el('div','al-auto-summary','Автоподтверждение разрешённых действий · этот чат')
 const autoToggle=el('button','al-auto-toggle','Выкл');autoToggle.type='button';autoToggle.setAttribute('role','switch');autoToggle.setAttribute('aria-label','Автоподтверждение разрешённых действий в этом чате');autoToggle.setAttribute('aria-checked','false');autoToggle.disabled=true
 const autoNote=el('small','al-auto-note','Только в активном голосовом разговоре с выбранным чатом.')
 autoControl.append(autoTitle,autoToggle,autoNote);autoControl.dataset.autoEnabled='false'
 const reasonText={ 'live-session-required':'Начните голосовой разговор.', 'selected-chat-required':'Выберите чат; в общем режиме нет автоподтверждения.', 'selection-not-verified':'Связь с выбранным чатом не подтверждена.', 'scope-changed':'Чат изменился, разрешение отозвано.', 'expired':'Срок разрешения истёк.', 'limit-reached':'Разрешённые действия исчерпаны.', 'not-confirmed':'Разрешение не подтверждено.' }
 function setAutoState(state={},busy=false){
  const enabled=state.enabled===true,eligible=state.eligible===true
  autoControl.dataset.autoEnabled=String(enabled);autoToggle.setAttribute('aria-checked',String(enabled));autoToggle.textContent=enabled?'Вкл':'Выкл';autoToggle.disabled=busy||!eligible&&!enabled
  autoNote.textContent=enabled?'Только черновик, этот чат и безопасное превью. Осталось '+(Number.isSafeInteger(state.remaining)?state.remaining:'—')+' действий; до '+(Number.isFinite(state.expiresAt)?new Date(state.expiresAt).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit',second:'2-digit'}):'окончания разрешения')+'.':eligible?'Только черновик, этот чат и безопасное превью. Отправка задач и другие рисковые действия требуют подтверждения.':reasonText[state.reason]||'Доступно только в активном голосовом разговоре с выбранным чатом.'
 }
 const reduced=matchMedia('(prefers-reduced-motion: reduce)')
 const shade=el('div','al-shade')
 shade.hidden=true
 const dialog=el('dialog','assistant-live')
 dialog.id='assistantLiveDialog';dialog.setAttribute('aria-labelledby','alTitle')
 dialog.innerHTML=`
 <div class="al-head">
  <span class="al-emblem" data-g="AudioLines"></span><h2 id="alTitle">Голосовой Чатик</h2>
  <div class="al-clock" title="Время сеанса"><button class="al-drag" aria-label="Переместить мини-окно стрелками" title="Перетащите мини-окно · стрелки" data-g="GripVertical" hidden></button><i data-g="Clock3"></i><time>00:00</time><small></small></div>
  <button class="al-tool al-settings" aria-label="Настройки разговора" aria-controls="alConfig" aria-expanded="false" title="Настройки разговора" data-g="Settings2"></button>
  <button class="al-tool al-mini" aria-label="Свернуть" title="Свернуть" data-g="Minus"></button>
  <button class="al-tool al-close" aria-label="Закрыть" title="Закрыть" data-g="X"></button>
 </div>
 <div class="al-body">
  <section class="al-scene">
   <div class="al-stage">
    <button class="al-hero" aria-label="Подбросить звёздочку" title="Подбросить звёздочку"><span class="al-art" aria-hidden="true"></span><span class="al-fx" aria-hidden="true"></span></button>
   </div>
   <div class="al-status" role="status">
    <h3 class="assistant-live-state"></h3><span class="al-detail"></span><span class="al-task-context" hidden aria-live="polite"></span>
   </div>
   <div class="assistant-live-controls">
    <button class="al-start al-action" disabled><i data-g="Phone"></i>Начать</button>
    <button class="al-setup al-action" hidden><i data-g="KeyRound"></i>Добавить ключ</button>
    <button class="al-mute" disabled hidden></button>
    <button class="al-interrupt" disabled hidden title="Отключить озвучку текущей реплики" aria-label="Отключить озвучку текущей реплики"></button>
    <button class="al-stop" hidden disabled aria-label="Завершить разговор" title="Завершить разговор"><i data-g="PhoneOff"></i><span>Завершить</span></button>
   </div>
  </section>
  <section class="al-panel">
   <div class="al-conversation">
    <div class="al-subhead"><i data-g="MessagesSquare"></i><h3>Разговор</h3>
     <button class="al-help" title="Доступные команды" aria-expanded="false"><i data-g="BookOpen"></i>Что я умею</button>
    </div>
    <label class="al-dispatch-consent"><input type="checkbox" name="dispatcher" aria-describedby="alDispatcherNote"><span>Диспетчер профилей<small id="alDispatcherNote">Разрешить Gemini видеть названия и состояние доступных рабочих профилей только в этом разговоре. Действия требуют подтверждения.</small></span></label>
    <div class="al-dock"></div>
    <div class="al-scroll" tabindex="0" aria-label="История разговора">
     <div class="al-intro">
      <strong>Попробуй сказать</strong>
      <div><i data-g="FolderOpen"></i>«Какие у меня есть проекты?»</div>
      <div><i data-g="MessageSquarePlus"></i>«Создай новый чат»</div>
      <div><i data-g="FilePenLine"></i>«Подготовь задачу для Codex»</div>
      <small><i data-g="ShieldCheck"></i>Перед действием я попрошу твоё подтверждение.</small>
     </div>
     <div class="assistant-transcript" role="log" aria-label="Расшифровка разговора"></div>
     <div class="assistant-sources"></div>
    <div class="al-memory-review" hidden>
      <button class="al-memory-review-open" type="button"><i data-g="Brain"></i>Сохранить полезную мысль</button>
      <div class="al-memory-draft" hidden><label>Что запомнить<textarea class="al-memory-text" maxlength="1600" rows="3" placeholder="Например, предпочтение, договорённость или факт"></textarea></label>
       <label>Область<select class="al-memory-scope"><option value="account">Личная память профиля</option><option value="project">Этот проект</option><option value="chat">Этот чат</option></select></label>
       <small>Проверьте текст. Он сохранится локально; история разговора не передаётся.</small><div class="al-memory-review-actions"><button type="button" class="al-memory-review-cancel">Отменить</button><button type="button" class="al-memory-review-save">Сохранить</button></div>
      </div>
    </div>
    </div>
    <div class="al-manual" hidden tabindex="0">
     <strong>Могу рассказать</strong>
     <p>Какой проект и чат открыты, какие есть проекты и чаты, идёт ли задача. С разрешения могу обратиться к включённой памяти.</p>
     <strong>С твоим подтверждением</strong>
     <p>Создать или открыть чат, сменить проект, подготовить черновик, отправить или остановить задачу, открыть превью файла, добавить или удалить запись памяти.</p>
     <p>Сначала покажу детали. Подтверди или отклони их кнопкой в карточке. В резервном режиме команды недоступны.</p>
    </div>
    <button class="al-latest" hidden><i data-g="ArrowDown"></i>К последней реплике</button>
   </div>
   <section id="alConfig" class="assistant-config" hidden>
    <div class="al-subhead"><button class="al-tool al-back" aria-label="Вернуться к разговору" title="Назад" data-g="ChevronLeft"></button><h3>Настройки разговора</h3></div>
    <div class="al-fields" tabindex="0">
     <p class="al-feedback" role="status" hidden></p>
     <div class="al-keyhead"><label for="alKey">Ключ Google Gemini API</label><button class="al-remove"><i data-g="Trash2"></i>Удалить ключ</button></div>
     <input id="alKey" type="password" maxlength="2048" placeholder="Ключ из Google AI Studio" autocomplete="off" spellcheck="false">
     <div class="al-pair">
      <label>Голос<select aria-label="Голос"><option>Kore</option><option>Puck</option><option>Aoede</option><option>Charon</option><option>Zephyr</option></select></label>
      <label>Лимит, сек.<input type="number" min="30" max="600" step="1" value="180" aria-label="Максимальная длительность в секундах"></label>
     </div>
     <label class="al-option"><i data-g="Globe"></i><span>Поиск Google<small>Может оплачиваться отдельно</small></span><input type="checkbox" name="search" role="switch"></label>
     <label class="al-option"><i data-g="Bell"></i><span>Сообщать о завершении задач</span><input type="checkbox" name="completion" role="switch"></label>
     <label class="al-option"><i data-g="Brain"></i><span>Передавать Google выбранную память</span><input type="checkbox" name="memory" role="switch"></label>
     <button class="al-memory-open"><i data-g="Brain"></i>Личная память<i data-g="ChevronRight"></i></button><button class="al-reserve"><i data-g="Headphones"></i>Резервный режим<i data-g="ChevronRight"></i></button>
     <div class="al-safety"><strong>Данные и расходы</strong>
      <div class="assistant-live-info"></div>
      <p>Во время разговора звук с микрофона передаётся Google Gemini Live. По запросу доступны названия проектов и чатов, состояние задач. Изменения требуют подтверждения.</p>
      <p>Подходят ключи Google AI Studio AQ. и AIza. Доступ через AI STAR не подтверждён. Сохранённый ключ скрыт.</p>
     </div>
    </div>
    <div class="al-savebar"><button class="al-save al-action"><i data-g="Check"></i>Сохранить</button><small hidden>Изменения доступны после завершения разговора.</small></div>
   </section>
  </section>
 </div>
 <div class="al-foot"><i data-g="ShieldCheck"></i><span></span></div>`
 for(const b of dialog.querySelectorAll('button'))b.type='button'
 for(const n of dialog.querySelectorAll('[data-g]'))n.append(icon(n.dataset.g))
 button.replaceChildren(icon('AudioLines'))
 document.body.append(shade,dialog)
 const q=s=>dialog.querySelector(s)
 const interrupt=q('.al-interrupt')
 interrupt.append(glyph(VolumeX,{'aria-hidden':true,width:20,height:20}))
 const start=q('.al-start'),stop=q('.al-stop'),mute=q('.al-mute'),close=q('.al-close'),controls=q('.assistant-live-controls')
 const form=q('.assistant-config'),key=q('#alKey'),voice=q('.assistant-config select'),duration=q('[type=number]'),save=q('.al-save'),remove=q('.al-remove'),fallbackButton=q('.al-reserve')
 const search=q('[name=search]'),completion=q('[name=completion]'),memory=q('[name=memory]'),dispatcher=q('[name=dispatcher]')
 const transcript=q('.assistant-transcript'),refs=q('.assistant-sources'),info=q('.assistant-live-info')
 const screen=q('.al-conversation'),scroll=q('.al-scroll'),intro=q('.al-intro'),latest=q('.al-latest'),manual=q('.al-manual'),help=q('.al-help')
 const gear=q('.al-settings'),mini=q('.al-mini'),setup=q('.al-setup'),hero=q('.al-hero'),fields=q('.al-fields'),dragGrip=q('.al-drag')
 const clock=q('time'),limit=q('.al-clock small'),caption=q('.al-detail'),status=q('.assistant-live-state'),foot=q('.al-foot span')
 const feedback=q('.al-feedback'),panel=q('.al-panel'),dock=q('.al-dock')
 let phase='idle',configured=false,loaded=false,busy=false,muted=false,rig,interval,epoch=null,seconds=180
 let lastRole='',lastLine,follow=true,sessionBreak=false,closing=false,savedConfig=null,openedOnce=false,sessionNumber=0,memoryCandidate=''
 const updateTime=()=>{if(epoch!==null)clock.textContent=format(Math.floor((performance.now()-epoch)/1000))}
 function timer(run=false,max=seconds){
  updateTime();clearInterval(interval);epoch=null
  if(run){epoch=performance.now();limit.textContent='/ '+format(max);updateTime();interval=setInterval(updateTime,250)}
 }
 function setState(mode,label='',note=''){
  const pose={idle:'idle',connecting:'checking',listen:'listen',think:'think',speak:'speak',off:'idle',ended:'idle',error:'error',fallback:'idle'}
  if(dialog.dataset.pose!==mode){dialog.dataset.pose=mode;if(!dialog.hasAttribute('data-dragging')||drag?.target!==hero)rig?.set(pose[mode])}
  const text=label||({idle:'Привет, я Чатик!',connecting:'Подключаюсь…',listen:'Слушаю…',think:'Думаю…',speak:'Говорю…',off:'Микрофон выключен',ended:'Разговор завершён',error:'Разговор прерван',fallback:'Резервный режим'})[mode]
  if(status.textContent!==text)status.textContent=text
  const hint=note||(mode==='idle'?(!loaded?'Проверяю настройки…':configured?'О чём поговорим?':'Для разговора нужен ключ Google'):mode==='fallback'?'Запиши реплику или введи текст':muted?'Микрофон выключен':mode==='listen'?'Можешь говорить':mode==='think'?'Готовлю ответ':mode==='speak'?'Можешь перебить меня':mode==='ended'?'Можно начать новый разговор':'')
  if(caption.textContent!==hint){caption.textContent=hint;caption.title=hint}
  close.title=phase==='idle'?'Закрыть':'Завершить и закрыть'
  close.setAttribute('aria-label',close.title)
 }
 function setTaskSnapshot(snapshot){
  const n=q('.al-task-context'),labels={idle:'Нет активной задачи',preparing:'Подготовка',thinking:'Агент думает',reading:'Агент читает',editing:'Агент вносит правки',checking:'Агент проверяет',tool:'Агент использует инструмент',approval:'Ожидает подтверждения',responding:'Агент отвечает',running:'Задача выполняется',working:'Задача выполняется',queued:'В очереди',waiting:'Ожидание',stopping:'Останавливается',completed:'Последняя задача завершена',cancelled:'Последняя задача остановлена',error:'Последняя задача с ошибкой',unknown:'Состояние не подтверждено'}
  n.hidden=!snapshot
  n.textContent=snapshot?.bound?'Этот чат · '+(labels[snapshot.status]||labels.unknown)+(snapshot.pending?' · '+Math.min(4,snapshot.pending)+' подтвержд.':''):'Чат не привязан'
  n.title=n.textContent
 }
 function feedbackText(text,error=false){
  feedback.hidden=!text;feedback.textContent=text;feedback.classList.toggle('bad',error)
  if(text)fields.scrollTop=0
 }
 function dirty(){return !!savedConfig&&(!!key.value.trim()||voice.value!==savedConfig.voice||Number(duration.value)!==savedConfig.seconds||search.checked!==savedConfig.search||completion.checked!==savedConfig.completion||memory.checked!==savedConfig.memory)}
 function restore(){
  key.value=''
  if(savedConfig){voice.value=savedConfig.voice;duration.value=savedConfig.seconds;search.checked=savedConfig.search;completion.checked=savedConfig.completion;memory.checked=savedConfig.memory}
 }
 function lock(){
  const idle=phase==='idle',fallback=phase==='fallback',live=phase==='ready',changed=dirty()
  dialog.dataset.phase=phase
  const lite=dialog.hasAttribute('data-lite')
  autoControl.hidden=!live||lite
  if(lite){dispatcher.checked=false;search.checked=false;completion.checked=false}
  dispatcher.closest('label').hidden=lite;search.closest('label').hidden=lite;completion.closest('label').hidden=lite;fallbackButton.hidden=lite
  memory.closest('label').querySelector('span').textContent=lite?'Передавать Google только найденную память этого чата':'Передавать Google выбранную память'
  dockCards()
  button.dataset.active=String(!idle)
  controls.hidden=fallback
  gear.hidden=mini.hidden=fallback
  start.hidden=!idle||loaded&&(!configured||changed)
  setup.hidden=!idle||!loaded||configured&&!changed
  const setupText=configured?'Сохранить настройки':'Добавить ключ'
  if(setup.textContent!==setupText)setup.replaceChildren(icon('KeyRound'),setupText)
  setup.disabled=busy
  start.disabled=!idle||!configured||!loaded||busy||changed
  gear.toggleAttribute('data-unsaved',changed)
  mute.hidden=!live;mute.disabled=!live;stop.hidden=idle||fallback;stop.disabled=idle
  interrupt.hidden=!live
  if(!live)interrupt.disabled=true
  const text=muted?'Включить микрофон':'Выключить микрофон'
  mute.replaceChildren(icon(muted?'MicOff':'Mic'),el('span','al-sr',text))
  mute.title=text;mute.setAttribute('aria-label',text);mute.setAttribute('aria-pressed',String(muted))
  dialog.toggleAttribute('data-muted',muted)
  for(const node of [key,voice,duration,search,completion,memory,dispatcher,save,remove,fallbackButton])node.disabled=!idle||busy||!loaded
  remove.hidden=!configured
  save.hidden=!idle;q('.al-savebar small').hidden=idle
  screen.hidden=!form.hidden||fallback
  foot.textContent=fallback?'В Google передаётся проверенный текст. Генерация и облачная озвучка могут оплачиваться.':
   (idle?'Во время разговора звук передаётся Google Gemini Live. ':muted?'Микрофон выключен. Google Gemini Live. ':'Звук передаётся Google Gemini Live. ')+'Возможен расход платной квоты.'+(savedConfig?.search?' Поиск включён.':'')+(savedConfig?.memory?' Память разрешена.':'')+(dispatcher.checked?' Диспетчер профилей разрешён на этот разговор.':'')
 }
 function settings(open,focus=true){
  if(phase==='fallback')return
  form.hidden=!open;screen.hidden=open;gear.setAttribute('aria-expanded',String(open))
  if(focus)(open?(phase==='idle'&&!configured?key:q('.al-back')):gear).focus({preventScroll:true})
  lock();if(!open)stick()
 }
 for(const field of [key,voice,duration,search,completion,memory,dispatcher]){field.addEventListener('input',lock);field.addEventListener('change',lock)}
 gear.onclick=()=>settings(form.hidden)
 q('.al-back').onclick=()=>settings(false)
 setup.onclick=()=>settings(true)
 function configure(x){
  loaded=true;configured=!!x.configured;seconds=x.seconds
  savedConfig={voice:x.voice,seconds,search:!!x.search,completion:!!x.completion,memory:!!x.memory};restore()
  key.placeholder=configured?'Ключ сохранён · вставь новый для замены':'Ключ из Google AI Studio'
  limit.textContent='/ '+format(seconds)
  info.textContent=(x.lite?'Lite · личный ключ Google (отдельная тарификация) · ':'')+'Gemini Live 1 · до '+seconds+' с · возможен расход платной квоты.'
  if(dialog.dataset.pose==='idle')setState('idle')
  lock()
 }
 function toggleHelp(open){
  manual.hidden=!open;scroll.hidden=open;help.setAttribute('aria-expanded',String(open))
  help.replaceChildren(icon(open?'ChevronLeft':'BookOpen'),open?'К диалогу':'Что я умею')
  if(open)manual.focus({preventScroll:true});else stick()
 }
 help.onclick=()=>toggleHelp(manual.hidden)
 function stick(){
  if(!follow||!scroll.clientHeight||!manual.hidden)return
  scroll.scrollTop=scroll.scrollHeight;latest.hidden=true
 }
 scroll.addEventListener('scroll',()=>{
  if(!scroll.clientHeight)return
  follow=scroll.scrollHeight-scroll.scrollTop-scroll.clientHeight<=22
  if(follow)latest.hidden=true
 },{passive:true})
 latest.onclick=()=>{follow=true;stick();scroll.focus({preventScroll:true})}
 new ResizeObserver(stick).observe(scroll)
 function split(){lastRole='';lastLine=null}
 function captureMemoryCandidate(){
  if(lastRole!=='user'||lastLine?.dataset.voiceSession!==String(sessionNumber))return
  const utterance=lastLine.lastElementChild?.textContent?.trim()||''
  // Local, explicit preference cue only. No whole-transcript summarization,
  // no storage until the user reviews and presses Save.
  if(!/^(?:пожалуйста[, ]+)?(?:запомни|зафиксируй на будущее|мне важно|я предпочитаю|мы договорились)(?=\s|[:,.!?]|$)/iu.test(utterance))return
  if(/(?:password|пароль|api[ _-]?key|токен|token|секрет|private key|sk-[A-Za-z0-9_-]{12,}|AIza[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9_]{15,})/iu.test(utterance))return
  memoryCandidate=utterance.slice(0,1600)
 }
 function line(role,text,done){
  if(!text){if(done){captureMemoryCandidate();split()}return}
  intro.hidden=true
  if(sessionBreak){transcript.append(el('div','al-break','Новый разговор'));sessionBreak=false}
  if(role!==lastRole||!lastLine){
   lastLine=el('div','assistant-line')
   lastLine.dataset.role=role;lastLine.dataset.voiceSession=String(sessionNumber)
   const label=el('strong','',role==='user'?'Вы':'Чатик')
   label.append(el('time','',clock.textContent))
   lastLine.append(label,el('span',''));transcript.append(lastLine);lastRole=role
  }
  // Append runs rather than rebuilding the conversation or changing selection.
  const body=lastLine.lastElementChild
  if(body.lastChild)body.lastChild.appendData(text);else body.append(document.createTextNode(text))
  if(done){captureMemoryCandidate();split()}
  if(!follow)latest.hidden=false
  stick()
 }
 const memoryReview=q('.al-memory-review'),memoryDraft=q('.al-memory-draft'),memoryField=q('.al-memory-text'),memoryScope=q('.al-memory-scope'),memoryReviewSave=q('.al-memory-review-save')
 function memoryReviewAvailable(value){memoryReview.hidden=!value;if(!value){memoryDraft.hidden=true;memoryField.value='';memoryCandidate=''}}
 q('.al-memory-review-open').onclick=()=>{
  const selected=getSelection(),a=selected?.anchorNode?.parentElement?.closest?.('.assistant-line[data-role=user]'),b=selected?.focusNode?.parentElement?.closest?.('.assistant-line[data-role=user]')
  memoryField.value=a&&a===b&&a.dataset.voiceSession===String(sessionNumber)?selected.toString().trim().slice(0,1600):memoryCandidate
  memoryScope.value=dialog.hasAttribute('data-lite')?'chat':'account';memoryDraft.hidden=false;memoryField.focus({preventScroll:true});memoryReviewSave.scrollIntoView({block:'nearest'})
 }
 q('.al-memory-review-cancel').onclick=()=>{memoryDraft.hidden=true;memoryField.value=''}
 function memoryReviewDone(){memoryDraft.hidden=true;memoryField.value='';memoryCandidate=''}
 function dockCards(){
  const stack=document.querySelector('.assistant-proposals')
  if(!stack)return
  const compact=dialog.open&&dialog.hasAttribute('data-mini'),expanded=dialog.open&&!compact
  const host=expanded?dock:document.body
  if(stack.parentElement!==host)host.append(stack)
  stack.toggleAttribute('data-al-mini',compact)
  if(compact&&phase==='ready'){if(autoControl.parentElement!==stack)stack.append(autoControl)}
  else{if(autoControl.parentElement!==q('.al-conversation'))dock.before(autoControl);if(!compact)for(const k of ['--al-proposal-left','--al-proposal-top','--al-proposal-width','--al-proposal-max-height'])stack.style.removeProperty(k)}
 }
 dock.before(autoControl)
 new MutationObserver(()=>{
  if(!dock.querySelector('.assistant-proposal'))return
  if(!form.hidden)settings(false,false)
  if(!manual.hidden)toggleHelp(false)
 }).observe(dock,{childList:true,subtree:true})
 // Session-local position. Drag the existing presentation, never a new call.
 let miniFrame=0,miniPreferred=null,drag=null,suppressHeroClick=false
 const miniObserver=new ResizeObserver(()=>placeMini())
 const miniCards=new MutationObserver(()=>placeMini())
 const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n))
 function miniBounds(){
  const pad=12,gap=10
  const visibleRect=id=>{const n=document.getElementById(id),r=n?.getBoundingClientRect();return r&&r.width>0&&r.height>0?r:null}
  const area=visibleRect('code')||visibleRect('workbench')||visibleRect('center')
  const left=area?Math.max(pad,area.left+pad):pad
  const right=area?Math.min(innerWidth-pad,area.right-pad):innerWidth-pad
  const top=Math.max(52,area?.top!=null?area.top+pad:pad)
  const bottom=Math.min(innerHeight-pad,area?.bottom??innerHeight-pad)
  dialog.style.setProperty('--al-mini-width',Math.max(230,Math.min(304,right-left))+'px')
  const w=dialog.offsetWidth,h=dialog.offsetHeight
  const stack=document.querySelector('.assistant-proposals[data-al-mini]')
  const reserve=stack?Math.min(320,stack.scrollHeight,Math.max(0,bottom-top-h-gap)):0
  const topBase=top,topWithCards=top+reserve+(reserve?gap:0)
  const maxX=Math.max(left,right-w),maxY=Math.max(topWithCards,bottom-h)
  const obstacles=[{rect:visibleRect('inputArea'),weight:8}].filter(o=>o.rect&&o.rect.width>0&&o.rect.height>0)
  return {left,top:topWithCards,topBase,maxX,maxY,w,h,gap,obstacles,stack,reserve}
 }
 function chooseMini(b){
  const wantedX=b.left+(b.maxX-b.left)*(miniPreferred?.x??1),wantedY=b.top+(b.maxY-b.top)*(miniPreferred?.y??1)
  const xs=[wantedX,b.left,b.maxX],ys=[wantedY,b.top,b.maxY]
  for(const {rect:r} of b.obstacles){xs.push(r.left-b.w-b.gap,r.right+b.gap);ys.push(r.top-b.h-b.gap,r.bottom+b.gap)}
  let best
  for(const rawX of xs)for(const rawY of ys){
   const x=clamp(rawX,b.left,b.maxX),y=clamp(rawY,b.top,b.maxY)
   const area=b.obstacles.reduce((n,{rect:r,weight})=>n+weight*Math.max(0,Math.min(x+b.w,r.right+b.gap)-Math.max(x,r.left-b.gap))*Math.max(0,Math.min(y+b.h,r.bottom+b.gap)-Math.max(y,r.top-b.gap)),0)
   const distance=(x-wantedX)**2+(y-wantedY)**2
   if(!best||area<best.area||area===best.area&&distance<best.distance)best={x,y,area,distance}
  }
  return best
 }
 function moveMini(x,y){
  const b=miniBounds()
  miniPreferred={x:clamp((x-b.left)/Math.max(1,b.maxX-b.left),0,1),y:clamp((y-b.top)/Math.max(1,b.maxY-b.top),0,1)}
  placeMini()
 }
 function placeMini(){
  if(!dialog.open||!dialog.hasAttribute('data-mini')||miniFrame)return
  miniFrame=requestAnimationFrame(()=>{
   miniFrame=0
   if(!dialog.open||!dialog.hasAttribute('data-mini'))return
   const b=miniBounds(),pos=chooseMini(b)
   if(!pos)return
   dialog.style.setProperty('--al-mini-bottom',Math.max(0,innerHeight-pos.y-b.h)+'px')
   dialog.style.setProperty('--al-mini-right',Math.max(0,innerWidth-pos.x-b.w)+'px')
   if(b.stack){
    const available=Math.max(0,pos.y-b.topBase-b.gap),height=Math.min(320,b.stack.scrollHeight,available)
    b.stack.style.setProperty('--al-proposal-left',pos.x+'px')
    b.stack.style.setProperty('--al-proposal-top',Math.max(b.topBase,pos.y-b.gap-height)+'px')
    b.stack.style.setProperty('--al-proposal-width',b.w+'px')
    b.stack.style.setProperty('--al-proposal-max-height',height+'px')
   }
  })
 }
 function moveFull(x,y){
  const r=dialog.getBoundingClientRect(),pad=10
  dialog.style.setProperty('--al-full-left',clamp(x,pad,Math.max(pad,innerWidth-r.width-pad))+'px')
  dialog.style.setProperty('--al-full-top',clamp(y,pad,Math.max(pad,innerHeight-r.height-pad))+'px')
  dialog.setAttribute('data-al-full-placed','')
 }
 function restoreHeroPose(){const pose={idle:'idle',connecting:'checking',listen:'listen',think:'think',speak:'speak',off:'idle',ended:'idle',error:'error',fallback:'idle'};rig?.set(pose[dialog.dataset.pose]||'idle')}
 const onDragMove=e=>{
  if(drag?.id!==e.pointerId)return
  const dx=e.clientX-drag.startX,dy=e.clientY-drag.startY
  if(!drag.moved){if(Math.hypot(dx,dy)<5)return;drag.moved=true;if(drag.target===hero){suppressHeroClick=true;rig?.set('hold')}dialog.setAttribute('data-dragging','')}
  e.preventDefault()
  const x=drag.left+dx,y=drag.top+dy
  if(dialog.hasAttribute('data-mini'))moveMini(x,y);else moveFull(x,y)
 }
 const onDragEnd=e=>{if(drag?.id===e.pointerId)stopDrag()}
 function stopDrag(){
  document.removeEventListener('pointermove',onDragMove,true)
  document.removeEventListener('pointerup',onDragEnd,true)
  document.removeEventListener('pointercancel',onDragEnd,true)
  if(drag){const old=drag;drag=null;try{if(old.target.hasPointerCapture(old.id))old.target.releasePointerCapture(old.id)}catch{};if(old.target===hero&&old.moved){restoreHeroPose();setTimeout(()=>suppressHeroClick=false,250)}}
  dialog.removeAttribute('data-dragging')
 }
 function beginDrag(e,target){
  if(e.button!==0||!dialog.open||phase==='fallback'||closing||target===dragGrip&&!dialog.hasAttribute('data-mini'))return
  stopDrag();const r=dialog.getBoundingClientRect()
  drag={id:e.pointerId,target,startX:e.clientX,startY:e.clientY,left:r.left,top:r.top,moved:target===dragGrip}
  document.addEventListener('pointermove',onDragMove,true);document.addEventListener('pointerup',onDragEnd,true);document.addEventListener('pointercancel',onDragEnd,true)
  try{target.setPointerCapture(e.pointerId)}catch{}
  if(target===dragGrip){dialog.setAttribute('data-dragging','');e.preventDefault()}
 }
 dragGrip.addEventListener('pointerdown',e=>beginDrag(e,dragGrip))
 hero.addEventListener('pointerdown',e=>beginDrag(e,hero))
 dragGrip.addEventListener('lostpointercapture',onDragEnd);hero.addEventListener('lostpointercapture',onDragEnd)
 window.addEventListener('blur',stopDrag)
 dragGrip.addEventListener('keydown',e=>{
  if(!dialog.hasAttribute('data-mini')||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home'].includes(e.key))return
  e.preventDefault();e.stopPropagation()
  if(e.key==='Home'){miniPreferred=null;placeMini();return}
  const r=dialog.getBoundingClientRect(),step=e.shiftKey?40:12
  moveMini(r.left+(e.key==='ArrowRight'?step:e.key==='ArrowLeft'?-step:0),r.top+(e.key==='ArrowDown'?step:e.key==='ArrowUp'?-step:0))
 })
 function stopMiniLayout(){
  stopDrag();cancelAnimationFrame(miniFrame);miniFrame=0;miniObserver.disconnect();miniCards.disconnect()
  dialog.style.removeProperty('--al-mini-right');dialog.style.removeProperty('--al-mini-bottom');dialog.style.removeProperty('--al-mini-width')
 }
 window.addEventListener('resize',()=>{placeMini();if(dialog.open&&!dialog.hasAttribute('data-mini')&&dialog.hasAttribute('data-al-full-placed')){const r=dialog.getBoundingClientRect();moveFull(r.left,r.top)}})
 function watchMini(){
  stopMiniLayout()
  const composer=document.getElementById('inputArea'),cards=document.querySelector('.assistant-proposals')
  if(composer)miniObserver.observe(composer)
  for(const id of ['code','workbench','center']){const n=document.getElementById(id);if(n)miniObserver.observe(n)}
  if(cards){miniObserver.observe(cards);miniCards.observe(cards,{childList:true,subtree:true})}
  placeMini()
 }
 function collapse(on){
  if(!dialog.open||phase==='fallback'||closing)return
  dialog.toggleAttribute('data-mini',on)
  dragGrip.hidden=!on
  shade.hidden=on
  mini.replaceChildren(icon(on?'Maximize2':'Minus'))
  mini.title=on?'Развернуть':'Свернуть';mini.setAttribute('aria-label',mini.title)
  dockCards()
  if(on)watchMini();else{stopMiniLayout();stick()}
 }
 mini.onclick=()=>collapse(!dialog.hasAttribute('data-mini'))
 shade.onclick=()=>{if(phase!=='fallback'){collapse(true);mini.focus()}}
 hero.onclick=e=>{if(suppressHeroClick){e.preventDefault();suppressHeroClick=false;return}rig?.launch()}
 function open(){
  if(closing)return
  if(dialog.open){if(phase!=='fallback')collapse(true);(dialog.hasAttribute('data-mini')?mini:gear).focus({preventScroll:true});return}
  const compact=openedOnce;openedOnce=true
  shade.hidden=compact;dialog.show();collapse(compact)
  if(!rig){
   try{rig=flight(hero,q('.al-art'),q('.al-fx'),reduced,dialog)}
   catch{q('.al-art').replaceChildren(document.createElement('img'));q('.al-art img').src='bird.svg'}
  }
  if(!loaded)setState('idle')
  lock();stick()
  ;(compact?mini:gear).focus({preventScroll:true})
 }
 async function dismiss(){
  if(closing||!dialog.open)return
  closing=true;dispatcher.checked=false;restore();lock()
  if(!reduced.matches&&!document.hidden)await dialog.animate([{opacity:1},{opacity:0,translate:'0 7px'}],{duration:130}).finished.catch(()=>{})
  dialog.close();shade.hidden=true;dockCards();dialog.removeAttribute('data-mini');dialog.removeAttribute('data-al-full-placed');dialog.style.removeProperty('--al-full-left');dialog.style.removeProperty('--al-full-top');dragGrip.hidden=true;stopMiniLayout()
  settings(false,false);closing=false
  if(!button.hidden)button.focus({preventScroll:true})
 }
 dialog.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!e.defaultPrevented){
   e.preventDefault();e.stopPropagation()
   if(!form.hidden&&!dialog.hasAttribute('data-mini'))settings(false)
   else if(!manual.hidden&&!dialog.hasAttribute('data-mini'))toggleHelp(false)
   else close.click()
  }
  if(e.key==='Tab'&&!dialog.hasAttribute('data-mini')){
   const items=[...dialog.querySelectorAll('button:enabled,input:enabled,select:enabled,textarea:enabled,[tabindex="0"]')].filter(n=>n.getClientRects().length)
   if(e.shiftKey&&e.target===items[0]||!e.shiftKey&&e.target===items.at(-1)){e.preventDefault();items[e.shiftKey?items.length-1:0]?.focus()}
  }
 })
 dialog.addEventListener('cancel',e=>{e.preventDefault();close.click()})
 new MutationObserver(()=>dialog.toggleAttribute('data-covered',!!document.querySelector('dialog:modal'))).observe(document.body,{subtree:true,attributes:true,attributeFilter:['open']})
 setState('idle');lock()
 return {dialog,panel,open,dismiss,collapse,close,autoToggle,setAutoState,setTaskSnapshot,memoryOpen:q('.al-memory-open'),memoryReviewAvailable,memoryReviewDone,memoryField,memoryScope,memoryReviewSave,key,voice,duration,search,completion,memory,dispatcher,save,remove,fallbackButton,info,refs,start,mute,stop,settings,configure,feedbackText,setState,timer,line,split,stick,
  interrupt,
  setLite(v){if(dialog.hasAttribute('data-lite')!==!!v){dialog.toggleAttribute('data-lite',!!v);lock()}},
   setBusy(v){busy=v;lock()},
  setPhase(v,isMuted){phase=v;muted=isMuted;lock()},
  newSession(){sessionNumber++;memoryReviewAvailable(false);split();follow=true;sessionBreak=!!transcript.childElementCount;refs.replaceChildren();info.textContent='Жду отчёт о расходах от Google.';toggleHelp(false);feedbackText('');settings(false,false)},
  clear(){setAutoState();setTaskSnapshot(null);memoryReviewAvailable(false);key.value='';dispatcher.checked=false;miniPreferred=null;openedOnce=false;savedConfig=null;transcript.replaceChildren();refs.replaceChildren();intro.hidden=false;loaded=configured=false;follow=true;sessionBreak=false;latest.hidden=true;split();timer();clock.textContent='00:00';setState('idle');lock()},
  resetDispatcher(){dispatcher.checked=false;lock()},
   ready:()=>loaded&&configured&&!busy&&!dirty()}
}

