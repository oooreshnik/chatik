import {renderTurn} from '../dialogue/index.jsx'
import {follow,groupStep} from '../dialogue/flow.mjs'
import {avatar,toolState} from '../chatik-assets/avatar.mjs'
import './room.css'
import {withAgentAmbience} from './ambience.mjs'
import {staticPage,example} from './site.mjs'
export function mountRoom({$,call,api,el,icon,notify,decide,resumeLocal,busy,allowed}){
 const modal=$('room'),invoke=(op,fields={})=>call('room:'+op,{...fields,id:info?.current})
 let info,ready=false,loading=false,page='Chat',provider='claude',file='',before='',existing=false,started=false
 let connecting=false,building=false,known=[],drafts={Chat:'',Shell:''}
 const isHtml=()=>/\.html$/.test($('rFile').value)
 const name=()=>info?.projects.find(p=>p.id===info.current)?.name
 const label=()=>provider==='claude'?'Claude Code':'Codex'
 const note=text=>$('rInfo').textContent=text
 const button=(text,action,symbol,selected=false)=>{
  const b=el('button','',text)
  if(symbol)b.prepend(icon(symbol))
  b.setAttribute('aria-pressed',String(selected));b.onclick=action;return b
 }
 function paint(){
  const shell=page==='Shell',edit=page==='Edit',view=page==='View'
  const html=isHtml(),site=building==='site'&&!shell,script=building==='script'&&!shell
  $('rCurrent').textContent=name()||''
  $('rStatus').textContent=loading?'Выполняется…':ready?'●  Среда готова':'Нет подключения'
  $('rStatus').classList.toggle('ready',ready&&!loading)
  $('rRetry').hidden=ready||loading
  $('rExit').disabled=loading&&!connecting
  $('rEditor').hidden=!edit;$('rPreview').hidden=!view;$('rScroll').hidden=edit||view
  $('rCompose').hidden=edit||view
  $('rFeed').hidden=shell;$('rLog').hidden=!shell
  $('rWelcome').hidden=ready&&(shell?!!$('rLog').childNodes.length:!!$('rFeed').childNodes.length)
  $('rStop').hidden=!loading||!ready
  $('rTitle').textContent=ready?(shell?'Терминал проекта':'С чего начнём?'):loading?'Открываем проект':'Среда недоступна'
  $('rAbout').textContent=ready?(shell?'Команды работают в Linux, в папке /work этого проекта.':'Попробуй готовый пример или опиши задачу помощнику. Файлы останутся в проекте.'):loading?'Первая подготовка Linux и помощников может занять несколько минут.':'Проверь WSL 2 и повтори подключение. Можно вернуться в главное окно.'
  $('rChoices').hidden=!ready||shell
  $('rDemo').hidden=!ready
  $('rIntent').hidden=!site&&!script
  $('rIntentLabel').textContent=script?'Скрипт на Python':$('rInclude').checked?'Новая версия сайта':'Создание сайта'
  $('rHello').hidden=!script
  $('rSiteMode').hidden=$('rScriptMode').hidden=shell||site||script
  $('rView').hidden=!html&&!view
  $('rPlay').hidden=!html&&!/\.(py|mjs|js)$/.test($('rFile').value)
  $('rPlay').textContent=html?'Показать сайт':'Запустить'
  $('rHint').textContent=!ready?'Для среды нужна Windows x64 с WSL 2.':shell?'Linux · Без сети · До 65 секунд · Ctrl + Enter запускает команду':edit?'Сохранение в проекте Linux · Экспорт создаст новый файл в Windows':view?'Статический просмотр · Скрипты и внешние ресурсы отключены':script?'Один запрос к '+label()+' · Сохраню скрипт и проверю синтаксис. Запуск по кнопке.':site?'Один запрос к '+label()+' · Новая страница сохранится в проекте отдельным HTML-файлом':'Каждый запрос отправляется отдельно · Можно приложить открытый файл'
  $('rAuth').hidden=edit||shell||view
  $('rAuth').textContent='Войти в '+label()
  $('rPrompt').placeholder=shell?'Команда, например  ls -la':script?'Например, посчитай ежемесячный платёж по кредиту и покажи расчёт…':site?($('rInclude').checked?'Что изменить на странице?':'Например, сделай сайт пекарни с меню и ценами…'):'Спроси '+label()+' о проекте…'
  $('rRun').firstChild.textContent=shell?'Запустить ':script?'Создать скрипт ':site?($('rInclude').checked?'Изменить сайт ':'Создать сайт '):'Отправить '
  for(const id of ['rClaude','rCodex']){$(id).hidden=shell;$(id).disabled=loading}
  $('rAttach').hidden=shell||!file
  $('rAttached').textContent=file
  for(const id of ['Chat','Shell','Edit','View'])$('r'+id).setAttribute('aria-pressed',String(page===id))
  for(const id of ['Claude','Codex'])$('r'+id).setAttribute('aria-pressed',String(provider===id.toLowerCase()))
  modal.querySelectorAll('.rGrid button:not(#rStop):not(#rSendCode),textarea,#rName,#rFile,#rInclude').forEach(e=>e.disabled=!ready||loading)
 }
 function showError(e){
  const msg=String(e.message||e).split('Error: ').pop()
  if(/заново|потеряна|Остановлено|не ответила|Сеанс завершён|Не удалось запустить среду|выполнить операцию/.test(msg))ready=false
  note(/ENOENT|EACCES|EPERM|fetch failed|EEXIST/.test(msg)?'Проверьте сеть, доступ к файлу и свободное место. Для экспорта укажите новое имя.':msg.slice(0,320))
 }
 async function wait(fn){
  if(loading)return
  loading=true;note('');paint()
  try{await fn()}catch(e){showError(e)}
  finally{loading=false;$('rCodeBox').hidden=true;$('rCode').value='';paint()}
 }
 function setFile(f='',text='',exists=false){
  file=f;before=exists?text:'';existing=exists
  $('rFile').value=f;$('rText').value=text;$('rInclude').checked=false
 }
 const dirty=()=>$('rText').value!==before||$('rFile').value!==file
 const leave=()=>!dirty()||decide('Закрыть черновик?','Несохранённые изменения пропадут.','Закрыть черновик','danger')
 function switchPage(p){
  if(page==='Chat'||page==='Shell')drafts[page]=$('rPrompt').value
  page=p;$('rPrompt').value=drafts[p]||'';note('');paint()
 }
 // Keep each project's chat, terminal and draft separate for this window's lifetime.
 const feeds=new Map()
 const tail=button('К ответу',()=>{},'ArrowDown')
 tail.className='roomTail';tail.hidden=true
 $('rScroll').after(tail)
 const flow=follow($('rScroll'),$('rFeed'),tail)
 let stream
 function roomEvent(e){
  const turn=stream
  if(!turn||e.turn!==turn.id||e.id!==info.current||turn.stopping)return
  if(e.kind==='roomTool'){
   turn.actor.show(toolState(e.value))
   turn.trail.hidden=false
   groupStep(turn.trail,e.value,e.toolId,v=>{
    const row=el('details','stepTool');row.append(el('summary','',v.split('  ')[0]),el('pre','',v));return row
   })
  }
  if(e.kind==='roomDelta'){
   turn.actor.show('text')
   turn.text+=e.value
   turn.timer??=setTimeout(()=>{
    turn.timer=null
    if(turn===stream)renderTurn(turn.node,turn.text,'running',turn.opts)
   },52)
  }
 }
 function post(title,text,copy=false,turn){

  const box=turn?.box||el('article')
  if(!turn){
   box.append(el('b','',title),el('pre','',text))
   if(page==='Chat'&&title.startsWith('Вы')){
    const draft=button('В черновик',()=>{
     if(loading||$('rPrompt').value.trim())return note('Сначала освободите поле ввода')
     $('rPrompt').value=text;$('rPrompt').focus()
    },'SquarePen')
    box.append(draft,button('Копировать',()=>navigator.clipboard.writeText(text).then(()=>note('Скопировано')),'Copy'))
   }
  }
  else renderTurn(turn.node,text,'done',turn.opts)
  if(copy){
   const code=text.match(/^```[^\n]*\n([\s\S]*?)\n```\s*$/m)?.[1]??text
   const target=file,original=$('rText').value,workspace=info.current
   const actions=el('div','rBar')
   actions.append(button('В редактор',async()=>{
    if(loading||!ready||workspace!==info.current)return
    if(file!==target||$('rText').value!==original){note('Файл изменился. Скопируйте нужный фрагмент вручную.');return}
    if(original&&!await decide('Заменить черновик?',(target||'Новый файл')+' · Изменения попадут в проект только после сохранения.','В редактор','replace'))return
    $('rText').value=code;switchPage('Edit')
    note('Проверьте текст перед сохранением')
   },'FileCode2'))
   box.append(actions)
   actions.append(button('Скопировать',()=>navigator.clipboard.writeText(text).then(()=>note('Скопировано')).catch(()=>note('Выделите ответ и нажмите Ctrl+C')),'Copy'))
  }
  if(!turn)$(page==='Shell'?'rLog':'rFeed').append(box);$('rWelcome').hidden=true
  if(turn)flow.stick();else flow.jump()
 }
 async function files(){
  const list=known=await invoke('list')
  $('rFiles').replaceChildren(...list.filter(f=>/\.(html|css|js|mjs|jsx|tsx|ts|py|md|txt|json|sh|svg)$/.test(f)).map(f=>button(f,async()=>{
   if(!await leave())return
   wait(async()=>{setFile(f,await invoke('read',{file:f}),true);if(isHtml())showSite();else switchPage('Edit');for(const item of $('rFiles').children)item.setAttribute('aria-pressed',String(item.textContent===f))})
  },'FileText',file===f)))
 }
 async function connect(which='init',a={}){
  if(loading||which!=='init'&&!await leave())return
  connecting=true
  await wait(async()=>{
   ready=false;paint()
   const next=await invoke(which,a)
   if(!started||info?.current!==next.current){
    if(started){
     if(page==='Chat'||page==='Shell')drafts[page]=$('rPrompt').value
     feeds.set(info.current,{chat:[...$('rFeed').children],shell:[...$('rLog').children],drafts,provider})
    }
    const restored=feeds.get(next.current)
    feeds.delete(next.current)
    setFile();$('rFeed').replaceChildren(...restored?.chat||[]);$('rLog').replaceChildren(...restored?.shell||[]);$('rFrame').removeAttribute('srcdoc')
    building=false;drafts=restored?.drafts||{Chat:'',Shell:''};provider=restored?.provider||'claude';page='Chat';$('rPrompt').value=drafts.Chat;paint();flow.jump()
   }
   info=next;started=true
   $('rProjects').replaceChildren(...info.projects.map(p=>button(p.name,()=>p.id!==info.current&&connect('switch',{next:p.id}),'Folder',p.id===info.current)))
   await files();ready=true;note('')
  })
  connecting=false
 }
 async function enter(){
  if(!allowed())return
  if(loading||modal.open)return
  if(busy())return notify('Сначала сохраните черновики и завершите задачи и локальный терминал.')
  try{info=await invoke('enter')}catch(e){notify(String(e.message));return}
  if(!$('rArt').childNodes.length)$('rArt').append(document.querySelector('.horizon svg').cloneNode(true))
  modal.showModal()
  await connect()
 }
 $('roomOpen').onclick=enter
 $('rRetry').onclick=()=>connect()
 modal.oncancel=e=>e.preventDefault()
 $('rExit').onclick=async()=>{
  if(loading&&!connecting)return
  if(!await decide('Открыть главное окно NestDesk?','Здесь останутся проект и черновик. В главном окне чат, терминал и расписания работают с файлами Windows. Чтобы вернуться, нажмите ⋯ у названия проекта и выберите «Среда проекта».','В главное окно','access'))return
  if(loading&&connecting){
   note('Возвращаемся в главное окно…')
   await invoke('stop').catch(showError)
   while(loading)await new Promise(resolve=>setTimeout(resolve,35))
  }
  await wait(async()=>{
   await invoke('exit')
   ready=false
   modal.close()
   $('projectMore').focus()
   resumeLocal()
  })
 }
 $('rNew').onclick=()=>{$('rCreate').hidden=!$('rCreate').hidden;$('rName').focus()}
 $('rCreate').onsubmit=e=>{e.preventDefault();const name=$('rName').value.trim();if(name){$('rCreate').hidden=true;$('rName').value='';connect('new',{name})}}
 $('rBlank').onclick=async()=>{if(await leave()){setFile();switchPage('Edit');$('rFile').focus()}}
 $('rImport').onclick=async()=>{if(await leave())wait(async()=>{const r=await invoke('import');if(r){setFile(r.file,r.text);switchPage('Edit')}})}
 $('rAskFile').onclick=()=>{
  if(!file||$('rFile').value!==file)return note('Сначала сохраните файл в проекте.')
  building=false;$('rInclude').checked=true;switchPage('Chat');$('rPrompt').focus()
 }
 function showSite(){
  if(!isHtml())return
  $('rPreviewName').textContent=$('rFile').value+(dirty()?' · Черновик':'')
  $('rFrame').srcdoc=staticPage($('rText').value)
  switchPage('View')
 }
 function device(phone){
  $('rCanvas').classList.toggle('phone',phone)
  $('rDesktop').setAttribute('aria-pressed',String(!phone))
  $('rPhone').setAttribute('aria-pressed',String(phone))
 }
 device(false)
 $('rDesktop').onclick=()=>device(false)
 $('rPhone').onclick=()=>device(true)
 $('rView').onclick=showSite
 $('rSource').onclick=()=>switchPage('Edit')
 $('rFile').oninput=paint
 $('rInclude').onchange=paint
 function build(revision=false){
  building='site'
  $('rInclude').checked=revision
  switchPage('Chat')
  $('rPrompt').focus()
 }
 $('rBuild').onclick=$('rSiteMode').onclick=()=>build()
 $('rRevise').onclick=()=>{
  if(!file||$('rFile').value!==file)return note('Сначала сохраните файл в редакторе.')
  build(true)
 }
 $('rClear').onclick=()=>{building=false;paint();$('rPrompt').focus()}
 async function saveSite(source,sample=false){
  const text=staticPage(source,true)
  const base=sample?'volna':'index'
  let n=1,f=base+'.html'
  while(known.includes(f))f=base+'-'+(++n)+'.html'
  note('Сохраняем '+f+'…')
  await invoke('write',{file:f,existing:false,text})
  setFile(f,text,true)
  building=false
  showSite()
  await files()
  note('Сохранено в проекте · '+f)
 }
 $('rExample').onclick=async()=>{
  if(await leave())wait(()=>saveSite(example,true))
 }
 $('rStartFile').onclick=$('rScriptMode').onclick=()=>{
  building='script';$('rInclude').checked=false;switchPage('Chat');$('rPrompt').focus()
 }
 async function saveScript(raw){
  const text=raw.trim().replace(/^```(?:python3?|py)?\s*/i,'').replace(/\s*```$/,'')+'\n'
  if(!text.trim())throw Error('Помощник не вернул программу.')
  let f='main.py',n=1
  while(known.includes(f))f='main-'+(++n)+'.py'
  note('Сохраняем '+f+'…')
  await invoke('write',{file:f,existing:false,text})
  setFile(f,text,true)
  building=false;switchPage('Edit')
  await files()
  note('Проверяем синтаксис Python…')
  const r=await invoke('syntax',{file:f,text})
  note(r.code?'Ошибка синтаксиса. '+r.text.slice(-300):'Синтаксис проверен. Просмотри код и нажми «Запустить».')
 }
 $('rHello').onclick=async()=>{
  if(!await leave())return
  let f='hello.py',n=1
  while(known.includes(f))f='hello-'+(++n)+'.py'
  building=false
  setFile(f,'print("Привет из NestDesk!")\n')
  switchPage('Edit')
  note('Измени текст и нажми «Запустить». Файл сохранится в проекте.')
 }
 async function saveEditor(){
  const text=$('rText').value,f=$('rFile').value
  await invoke('write',{text,file:f,existing:existing&&file===f,before})
  setFile(f,text,true)
  await files()
  note('Сохранено в проекте')
 }
 $('rPlay').onclick=()=>{
  if(isHtml())return showSite()
  wait(async()=>{
   if(!await decide('Запустить файл в Linux?',($('rFile').value||'Файл')+' будет сохранён в проекте. Программа сможет менять файлы этого проекта. Запускай только проверенный код.','Запустить','access'))return
   if(dirty()||!existing)await saveEditor()
   switchPage('Shell')
   post('Запуск · '+file,'Выполняется в Linux…')
   const r=await invoke('execute',{file,text:before})
   post('Linux · Код '+r.code,r.text||'Готово')
   await files()
  })
 }
 $('rSave').onclick=()=>wait(saveEditor)
 $('rExport').onclick=()=>wait(async()=>{if(await invoke('export',{file:$('rFile').value,text:$('rText').value}))note('Файл экспортирован')})
 for(const id of ['Chat','Shell','Edit'])$('r'+id).onclick=()=>{if(page!==id)switchPage(id)}
 for(const id of ['Claude','Codex'])$('r'+id).onclick=()=>{provider=id.toLowerCase();paint()}
 $('rAuth').onclick=()=>wait(async()=>{note(await invoke('login',{provider}))})
 $('rSendCode').onclick=async()=>{try{await invoke('code',{code:$('rCode').value.trim()});$('rCode').value='';$('rCodeBox').hidden=true;note('Проверяем вход…')}catch(e){showError(e)}}
 $('rStop').onclick=()=>{if(stream){stream.stopping=true;note('Останавливаю…')}invoke('stop').catch(showError)}
 const send=()=>wait(async()=>{
  const text=$('rPrompt').value.trim()
  if(!text)return note('Сначала напиши задачу.')
  const shell=page==='Shell'
  if(!shell&&building&&dirty()&&!await decide('Открыть новый файл?','После успешной генерации новый файл заменит несохранённый черновик в редакторе. Сохраните важные правки заранее.','Продолжить','replace'))return
  const attach=!shell&&file&&$('rInclude').checked
  const prompt=text+(attach?'\n\nФайл '+file+'\n'+$('rText').value:'')
  if(attach&&!await decide('Отправить открытый файл?',file+' · '+label()+'\nБудет отправлен весь текст редактора, включая несохранённые правки. Проверьте, нет ли секретов.','Отправить','access'))return
  post(shell?'Терминал · /work':'Вы'+(attach?' · '+file:''),text)
  const progress=el('div','chatikProgress')
  $(shell?'rLog':'rFeed').append(progress)
  if(!shell){$('rPrompt').value='';drafts.Chat=''}
  const actor=avatar(progress)
  actor.show(shell?'shell':building?'write':'wait')
  $('rWelcome').hidden=true
  $('rScroll').scrollTop=$('rScroll').scrollHeight
  let outcome='done'
  try{
  if(shell){
   const r=await invoke('terminal',{text})
   if(r.code)outcome='error'
   post('Linux · Код '+r.code,r.text||'Готово')
   await files()
  }else if(building){
   const script=building==='script'
   note(label()+(script?' пишет программу…':' готовит страницу…'))
   const output=await withAgentAmbience('room',()=>invoke(building,{prompt,provider}))
   try{if(script)await saveScript(output);else await saveSite(output)}catch(e){post(label(),output,true);throw e}
   drafts.Chat=''
  }else{
   const id=crypto.randomUUID(),box=el('article'),node=el('div','prose'),trail=el('details','runTrail')
   const summary=el('summary')
   summary.append(icon('Activity'),el('span'),icon('ChevronDown'));trail.append(summary);trail.hidden=true
   box.append(el('b','',label()),trail,node);$('rFeed').append(box)
   const opts={prompt:text,notify,link:(url,check)=>{if(!check&&/^https?:/.test(url))navigator.clipboard.writeText(url).then(()=>note('Ссылка скопирована'));return false},
    cancel:async()=>{if(stream?.id===id)$('rStop').click()}}
   stream={id,box,node,trail,actor,text:'',opts}
   const answer=await withAgentAmbience('room',()=>invoke('ask',{prompt,provider,turn:id}))
   post(label(),answer,true,stream)
  }
  }catch(e){
   outcome=/остановлен|abort|cancel/i.test(String(e))?'stop':'error'
   if(!shell)$('rPrompt').value=text
   if(stream){
    renderTurn(stream.node,stream.text,outcome,stream.opts)
    stream.box.append(el('small','warning',outcome==='stop'?'Остановлено':'Не удалось завершить ответ. Запрос оставлен в поле ввода.'))
   }
   throw e
  }finally{
   clearTimeout(stream?.timer);stream=null
   actor.show(outcome)
   setTimeout(()=>progress.remove(),3100)
  }
  if($('rPrompt').value.trim()===text)$('rPrompt').value='';$('rInclude').checked=false
 })
 $('rRun').onclick=send
 $('rPrompt').addEventListener('keydown',e=>{if(page==='Chat'&&e.key==='Enter'&&!e.isComposing&&!e.shiftKey&&!e.ctrlKey&&!e.metaKey){e.preventDefault();send()}})
 $('rDemo').onclick=()=>wait(async()=>{
  switchPage('Shell')
  const r=await invoke('terminal',{text:'pwd && python3 --version && node --version && git --version'})
  post(r.code?'Ошибка проверки':'Инструменты проекта',r.text)
 })
 $('rPrompt').onkeydown=e=>{if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();send()}}
 api.event(e=>{if(e.kind==='roomDelta'||e.kind==='roomTool')roomEvent(e);if(e.kind==='room'&&modal.open){note(e.message);$('rCodeBox').hidden=!e.code}})
 async function transfer(agent,text,shell=false){
  if(!allowed())return
  if(text&&!await decide('Перенести запрос в среду проекта?','Перенесётся только текст в черновик. У среды отдельные файлы и аккаунты. Проверьте проект перед отправкой.','Перенести','access'))return
  await enter()
  if(!modal.open||!ready)return
  provider=agent
  switchPage(shell?'Shell':'Chat')
  if(text){
   if($('rPrompt').value.trim()&&!await decide('Заменить черновик среды?', 'В среде уже есть неотправленный текст.', 'Заменить','replace'))return
   $('rPrompt').value=text
   building=false;$('rInclude').checked=false;paint()
  }
  $('rPrompt').focus()
 }
 return {enter,transfer,lock(){ready=false;modal.close();$('rCode').value=''}}
}


