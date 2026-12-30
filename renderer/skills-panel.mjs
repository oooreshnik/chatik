import {decide} from './controls.mjs'
import {createElement as glyph,FolderTree,Bug,AppWindow,Shuffle,Gamepad2,Joystick,Timer,Boxes,ListTree,Presentation,ScanSearch,Mic,ArrowUpRight} from 'lucide'
const tasks={
 code:[[FolderTree,'Запуск и структура'],[Bug,'Диагностика и тест'],[AppWindow,'Рабочая первая версия'],[Shuffle,'Правки без смены API']],
 game:[[Gamepad2,'Правила и игровой цикл'],[Joystick,'Управление и рестарт'],[Timer,'Баланс и граничные случаи'],[Boxes,'Инвентаризация ассетов']],
 slides:[[ListTree,'План на 8 слайдов'],[Presentation,'Редактируемый PPTX'],[ScanSearch,'Вёрстка и факты'],[Mic,'Текст и хронометраж']]
}
import './skills-panel.css'
import {modeChangeDecision,renderModeIdentity} from './mode-visual.mjs'

function el(tag, className='', text='') {
  const node=document.createElement(tag)
  if(className)node.className=className
  if(text)node.textContent=text
  return node
}
function button(text, fn, className='') {
  const node=el('button',className,text); node.type='button'; node.addEventListener('click',fn); return node
}
function option(value,text) { const n=el('option','',text);n.value=value;return n }
function message(e) { return String(e?.message||e).split('Error: ').pop().slice(0,500) }
function modeLabel(id,state) { return id==='all'?'Все режимы':state?.modes?.find(m=>m.id===id)?.label||id }

export function mountSkillsPanel({call, getRoot, isBusy=()=>false, notify=()=>{}, libraryEnabled=true,getMode=()=>undefined,getDisplayMode=getMode,internalNeuroOffice=false,onChooseMode=null}) {
  if(typeof call!=='function'||typeof getRoot!=='function')throw new Error('Skills panel: missing workspace API')
  const rail=document.getElementById('rail')
  const composer=document.getElementById('composer')
  if(!rail||!composer)throw new Error('Skills panel: workspace missing')
  const wrap=el('section','nd-work-modes')
  const label=el('label','nd-mode-caption','Рабочий режим');label.htmlFor='ndWorkMode'
  const mode=el('select','nd-mode-select');mode.id='ndWorkMode';mode.setAttribute('aria-label','Рабочий режим NestDesk');mode.disabled=true
  mode.append(option('','Загрузка…'))
  const status=el('small','nd-mode-status','Скиллы выключены')
  const libraryButton=button('Библиотека скиллов',()=>openLibrary(),'nd-library-btn')
  libraryButton.title='Встроенные и импортированные скиллы'
  const recovery=el('div','nd-mode-recovery')
  const fallbackButton=button('Работать без скиллов',()=>{
    if(state||loading||pending)return
    fallback=true;fallbackButton.disabled=true
    summaryText.textContent='Code · без контекста'
    status.textContent='Без режима и скиллов; исходные настройки сохранены.'
    notify('Следующий запрос будет отправлен без контекста NestDesk.')
  })
  const retryButton=button('Повторить',()=>refresh())
  recovery.append(fallbackButton,retryButton);recovery.hidden=true
  status.setAttribute('role','status');status.setAttribute('aria-live','polite')
  wrap.append(label,mode,libraryButton,status,recovery)
  libraryButton.hidden=!libraryEnabled
  const search=document.getElementById('search')
  if(search&&search.parentNode===rail)search.after(wrap);else rail.append(wrap)
  const summary=el('div','nd-skill-summary')
  const summaryText=el('span','','Режим Code')
  const summaryButton=button('Скиллы',()=>openLibrary(),'nd-skill-link') 
  summaryButton.title='Просмотреть контекст следующего запроса'
  summaryText.setAttribute('role','status');summaryText.setAttribute('aria-live','polite')
  summary.append(summaryText,summaryButton);composer.prepend(summary)
  summaryButton.hidden=!libraryEnabled

  const dialog=el('dialog','nd-skills-dialog');dialog.id='ndSkillsLibrary';dialog.setAttribute('aria-label','Библиотека скиллов')
  const head=el('div','nd-skill-head')
  const heading=el('div');heading.append(el('h2','','Библиотека скиллов'),el('p','','Скиллы добавляют экспертные подсказки к следующим запросам в текущем проекте.'))
  const close=button('×',()=>dialog.close(),'nd-close');close.setAttribute('aria-label','Закрыть библиотеку')
  head.append(heading,close)
  const tools=el('div','nd-skill-tools')
  const query=el('input');query.type='search';query.placeholder='Поиск по названию и описанию…';query.setAttribute('aria-label','Поиск скиллов');query.maxLength=120
  const filter=el('select');filter.setAttribute('aria-label','Фильтр режимов')
  filter.append(option('current','Текущий режим'),option('all','Все режимы'),option('code','Code'),option('game','Game Dev'),option('slides','Presentations'),option('active','Включённые'),option('custom','Импортированные'))
  const importMode=el('select');importMode.setAttribute('aria-label','Категория импортируемого скилла')
  importMode.title='Категория по умолчанию для импортируемого SKILL.md'
  importMode.append(option('all','Импорт: все режимы'),option('code','Импорт: Code'),option('game','Импорт: Game Dev'),option('slides','Импорт: Presentations'))
  const importButton=button('＋ Импорт',async()=>{
    const result=await mutate('skills:import',{mode:importMode.value})
    if(result?.importedId) {
      query.value='';filter.value='all';renderList()
      notify('Скилл добавлен. Сначала просмотрите его инструкции.')
      await reviewSkill(result.importedId)
    }
  },'nd-import primary')
  tools.append(query,filter,importMode,importButton)
  const info=el('div','nd-skill-info');info.setAttribute('role','status');info.setAttribute('aria-live','polite')
  const list=el('section','nd-skill-list');list.setAttribute('aria-label','Скиллы')
  const foot=el('small','nd-skill-foot','Поддерживаются SKILL.md и экспортированные JSON (до 48 КБ, инструкции до 12 КБ). Файлы — только текст: скрипты, плагины и команды сами не выполняются.')
  foot.textContent+=' Новые настройки применяются к следующим запросам. Для полностью нового контекста начните новый чат.'
  dialog.append(head,tools,info,list,foot)

  const review=el('dialog','nd-skills-dialog nd-skill-review')
  review.id='ndSkillReview';review.setAttribute('aria-label','Просмотр скилла')
  const reviewHead=el('div','nd-skill-head')
  const reviewTitles=el('div')
  const reviewTitle=el('h2'),reviewSubtitle=el('p')
  reviewTitles.append(reviewTitle,reviewSubtitle)
  const closeReview=button('×',()=>review.close(),'nd-close');closeReview.setAttribute('aria-label','Закрыть просмотр скилла')
  reviewHead.append(reviewTitles,closeReview)
  const warning=el('p','nd-skill-warning')
  const instruction=el('pre','nd-skill-instruction');instruction.tabIndex=0;instruction.setAttribute('aria-label','Полный текст инструкции скилла')
  const consent=el('label','nd-skill-consent')
  const ack=el('input');ack.type='checkbox'
  consent.append(ack,document.createTextNode(' Я прочитал инструкции и разрешаю использовать их в следующих запросах этого проекта.'))
  const reviewActions=el('div','nd-skill-review-actions')
  const exportReview=button('Скачать JSON',()=>downloadSkill(reviewed?.id))
  const activateReview=button('Включить скилл',async()=>{
    if(!ack.checked||!reviewed||getRoot()!==reviewRoot)return
    const detail=reviewed
    const result=await mutate('skills:activate',{id:detail.id,enabled:true,reviewedDigest:detail.digest})
    if(result){review.close();notify('Скилл включён для этого проекта')}
  },'primary')
  const disableReview=button('Отключить',async()=>{
    if(!reviewed||getRoot()!==reviewRoot)return
    const result=await mutate('skills:activate',{id:reviewed.id,enabled:false})
    if(result){review.close();notify('Скилл отключён')}
  })
  reviewActions.append(exportReview,disableReview,activateReview)
  review.append(reviewHead,warning,instruction,consent,reviewActions)
  document.body.append(dialog,review)

  let state=null, loading=false, serial=0, pending=false, reviewed=null, reviewRoot=null, fallback=false
  query.addEventListener('input',renderList)
  filter.addEventListener('change',renderList)
  ack.addEventListener('change',()=>{activateReview.disabled=!ack.checked||pending})
  review.addEventListener('close',()=>{reviewed=null;reviewRoot=null;ack.checked=false;instruction.textContent=''})
  const displayModes=()=>state?(internalNeuroOffice?[...state.modes,{id:'neurooffice',label:'Нейроофис'}]:state.modes):[]
  const selectedMode=()=>{const id=getDisplayMode();return displayModes().some(m=>m.id===id)?id:state?.mode}
  mode.addEventListener('change',async()=>{
    const next=mode.value,current=selectedMode()
    if(!state||!modeChangeDecision({next,current,modes:displayModes(),pending,loading,internalNeuroOffice})){if(state)mode.value=current;return}
    mode.value=current
    if(!onChooseMode)return
    const root=getRoot();setPending(true)
    let changed=false
    try{changed=await onChooseMode(next)}catch(e){notify(message(e))}
    finally{setPending(false)}
    if(changed&&root===getRoot()){await refresh();document.getElementById('prompt')?.focus()}
  })

  function renderWelcome() {
    const picked=state?.modes?.find(m=>m.id===state.mode)
    if(!picked)return
    const welcome=document.getElementById('welcome')
    const h=welcome?.querySelector('h1'), p=welcome?.querySelector('p')
    if(h)h.textContent=picked.heading
    if(p)p.textContent=picked.description
    const ideas=welcome?.querySelector('.ideas')
    let actions=[...(welcome?.querySelectorAll('[data-task]')||[])]
    while(ideas&&actions.length<picked.examples.length){
      const extra=button('',()=>{const prompt=document.getElementById('prompt');if(prompt){prompt.value=extra.dataset.task;prompt.focus()}},'nd-mode-extra')
      extra.dataset.task='';ideas.append(extra);actions.push(extra)
    }
    actions.forEach((b,i)=>{
      const item=picked.examples?.[i];b.hidden=!item;if(!item)return
      b.dataset.task=item[1]
      const [symbol,detail]=tasks[picked.id]?.[i]||[i?ScanSearch:ListTree,'Вставить пример в чат']
      const text=el('span','taskText')
      text.append(el('strong','',item[0]),el('small','',detail))
      b.title=item[1]
      b.replaceChildren(glyph(symbol),text,glyph(ArrowUpRight))
      welcome.dataset.mode=picked.id

    })
  }
  function apply(next) {
    if(!next||!Array.isArray(next.modes)||!Array.isArray(next.skills))return false
    state=next;fallback=false;recovery.hidden=true
    mode.replaceChildren(...displayModes().map(m=>option(m.id,({code:'Разработка',game:'Игры',slides:'Презентации'})[m.id]||m.label)))
    mode.value=selectedMode();mode.disabled=pending||loading
    const count=state.effectiveIds.length
    const enabled=state.activeIds.length
    status.textContent=!libraryEnabled?'Подсказки режима применяются к следующему запросу':count?('Активно в режиме: '+count+(enabled!==count?' из '+enabled:'')):(enabled?'Скиллы включены в другом режиме':'Скиллы не включены')
    summaryText.textContent='Режим '+modeLabel(state.mode,state)+(libraryEnabled?' · скиллов '+count:'')
    const names=state.skills.filter(skill=>state.effectiveIds.includes(skill.id)).map(skill=>skill.title)
    summaryText.textContent=names.length?count+' · '+names.join(' / '):''
    summaryText.title=names.join(' / ')
    summaryButton.textContent=count?'Изменить':'+ Скиллы';summaryButton.title=count?'Просмотреть активные скиллы':'Подключить скилл к запросам'
    wrap.dataset.mode=state.mode;renderModeIdentity(state.mode);summary.dataset.mode=state.mode
    renderWelcome();renderList()
    return true
  }
  function card(skill) {
    const active=state.activeIds.includes(skill.id)
    const effective=state.effectiveIds.includes(skill.id)
    const node=el('article','nd-skill-card'+(effective?' nd-skill-active':''))
    const top=el('div','nd-skill-card-top')
    const h=el('h3','',skill.title)
    const tag=el('span','nd-skill-badge',modeLabel(skill.mode,state))
    top.append(h,tag)
    const description=el('p','nd-skill-description',skill.description||'Пользовательские инструкции')
    const meta=el('small','nd-skill-card-meta',skill.builtin?'Встроенный • '+(effective?'включён':active?'в другом режиме':'не включён'):'Импортирован • '+(effective?'включён':active?'в другом режиме':'не включён'))
    const actions=el('div','nd-skill-card-actions')
    const read=button(active?'Просмотр':'Просмотр и включение',()=>reviewSkill(skill.id),active?'':'nd-skill-preview')
    const download=button('Скачать',()=>downloadSkill(skill.id));download.title='Сохранить текст скилла как JSON'
    actions.append(read,download)
    if(active)actions.append(button('Отключить',async()=>{
      if(await mutate('skills:activate',{id:skill.id,enabled:false}))notify('Скилл отключён')
    }))
    if(!skill.builtin)actions.append(button('Удалить',async()=>{
      if(!await decide('Удалить скилл?','Он будет удалён из библиотеки и всех проектов.','Удалить','delete'))return
      if(await mutate('skills:remove',{id:skill.id,confirmed:true}))notify('Скилл удалён')
    },'nd-danger'))
    for(const b of actions.querySelectorAll('button'))b.disabled=pending
    node.append(top,description,meta,actions);return node
  }
  function renderList() {
    if(!state){
      info.textContent=loading?'Загружаем библиотеку…':'Библиотека пока недоступна'
      list.replaceChildren();if(!loading){const retry=button('Повторить загрузку',()=>refresh());list.append(retry)}return
    }
    const selected=filter.value
    const q=query.value.trim().toLocaleLowerCase('ru')
    const match=state.skills.filter(skill=>{
      const category=selected==='current'?state.mode:selected
      if(selected==='active'&&!state.activeIds.includes(skill.id))return false
      if(selected==='custom'&&skill.builtin)return false
      if(!['all','active','custom'].includes(selected)&&skill.mode!=='all'&&skill.mode!==category)return false
      return !q||([skill.title,skill.description,skill.mode].join('\n')).toLocaleLowerCase('ru').includes(q)
    })
    info.textContent='Режим: '+modeLabel(state.mode,state)+' · подключено к проекту '+state.activeIds.length+' / '+state.limits.maxActive+' · активны сейчас '+state.effectiveIds.length
    list.replaceChildren(...match.map(card))
    if(!match.length){
      const empty=el('div','nd-skill-empty')
      empty.append(el('p','',selected==='active'?'В этом проекте пока нет включённых скиллов.':selected==='custom'?'Нет импортированных скиллов. Добавьте свой SKILL.md или JSON.':'По выбранным фильтрам скиллы не найдены.'))
      empty.append(button('Сбросить фильтры',()=>{query.value='';filter.value='all';renderList();query.focus()}))
      list.append(empty)
    }
  }
  async function refresh() {
    const root=getRoot(),workMode=getMode()
    const seq=++serial
    if(!root)return
    loading=true;fallback=false;mode.disabled=true;recovery.hidden=true;renderList()
    try {
      const result=await call('skills:state',{workMode})
      if(seq===serial&&getRoot()===root&&getMode()===workMode&&!pending)apply(result)
    } catch(e) {
      if(seq===serial){state=null;mode.disabled=true;fallback=false;fallbackButton.disabled=false;recovery.hidden=false;summaryText.textContent='Скиллы недоступны';status.textContent='Ошибка загрузки';notify(message(e))}
    } finally {if(seq===serial){loading=false;mode.disabled=pending||!state;renderList()}}
  }
  async function openLibrary() {
    if(!libraryEnabled)return
    if(!dialog.open){query.value='';filter.value='current';dialog.showModal();query.focus()}
    renderList();await refresh()
  }
  function setPending(value) {
    pending=value;mode.disabled=value||loading||!state;importButton.disabled=value
    activateReview.disabled=value||!ack.checked;disableReview.disabled=value;exportReview.disabled=value
    renderList()
  }
  async function mutate(op,data) {
    if(pending||loading||isBusy()){notify('Дождитесь загрузки или завершения текущего запроса');return null}
    const root=getRoot(), seq=++serial
    if(!root)return null
    setPending(true)
    try{
      const result=await call(op,data)
      if(root!==getRoot()||seq!==serial){return null}
      if(result?.skills){const workMode=getMode();apply(workMode?await call('skills:state',{workMode}):result)}
      return result
    }catch(e){notify(message(e));return null}
    finally{setPending(false);if(root!==getRoot()||seq!==serial)refresh()}
  }
  async function reviewSkill(id) {
    if(pending||loading||!state)return
    const root=getRoot(), token=++serial
    try {
      const detail=await call('skills:detail',{id})
      if(token!==serial||root!==getRoot()||!detail)return
      reviewed=detail;reviewRoot=root;ack.checked=false
      const active=state.activeIds.includes(id)
      reviewTitle.textContent=detail.title
      reviewSubtitle.textContent=modeLabel(detail.mode,state)+' · '+(detail.builtin?'Встроенный скилл':'Импортированный скилл')+(detail.description?' · '+detail.description:'')
      instruction.textContent=detail.instructions
      warning.textContent=detail.builtin?'Скилл добавляет контекст к запросу. Он не меняет права доступа и не запускает код автоматически.':'Импортированный текст может содержать недоверенные инструкции. Проверьте его целиком перед включением. Не добавляйте секреты; действия Claude по-прежнему требуют действующих разрешений.'
      consent.hidden=active
      activateReview.hidden=active
      disableReview.hidden=!active
      activateReview.disabled=true
      if(!review.open)review.showModal()
      closeReview.focus()
    } catch(e){notify(message(e))}
  }
  async function downloadSkill(id) {
    if(!id||pending||loading)return
    if(isBusy()){notify('Дождитесь завершения текущего запроса');return}
    const root=getRoot()
    setPending(true)
    try {
      const r=await call('skills:export',{id})
      if(r?.exported)notify('Скилл сохранён в JSON')
    }catch(e){notify(message(e))}
    finally{setPending(false);if(root!==getRoot())refresh()}
  }

  let syncKey
  function syncChat(){const key=getRoot()+'|'+(getMode()||'')+'|'+(getDisplayMode()||'');if(state)mode.value=selectedMode();if(syncKey!==key&&!pending){syncKey=key;return refresh()}}
  return {refresh,syncChat,currentMode:()=>getMode()||state?.mode,openLibrary,canSend:()=>!pending&&!loading&&(state!==null||fallback),withoutContext:()=>fallback}
}
