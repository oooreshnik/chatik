import {mountDispatcher} from './command-dispatcher.mjs'
import {renderOrchestratorOverview} from './orchestrator-overview.mjs'
import {mascotMark,normalizeIdentity} from './profile-identity.mjs'
export function commandProfileMark(profile){
 try{
  const identity=normalizeIdentity(profile?.identity,{legacy:true})
  if(!identity)return null
  const mark=mascotMark(identity,{size:profile.current?132:35})
  mark.dataset.mascot=identity.mascot
  mark.setAttribute('aria-hidden','true')
  return mark
 }catch{return null}
}
import {mountNotificationCenter} from './notification-center.mjs'
const text={thinking:'Думает',reading:'Читает',editing:'Редактирует',checking:'Проверяет',tool:'Инструмент',approval:'Ждёт подтверждения',responding:'Отвечает',completed:'Завершено',cancelled:'Остановлено',error:'Ошибка','waiting-quota':'Ждёт лимит (восстановление)','limit-stop':'Остановлено лимитом',unknown:'Не подтверждено'}
const num=v=>v==null?'Нет данных':new Intl.NumberFormat('ru-RU').format(v),duration=v=>v==null?'Нет данных':Math.round(v/1000)+' с'
const e=(tag,cls='',value='')=>{const x=document.createElement(tag);if(cls)x.className=cls;if(value!=='')x.textContent=String(value);return x}
export function mountCommandCenter({canDispatch=()=>true,button,call,profileId,openChat,notify,allowed,profiles,openProfile,openResult,openVoice,voiceAvailable,notificationButton,notificationBadge,commandBadge,onVoiceResolved,scheduleContext,createProfile,openTask}){
 const dialog=e('dialog','command-center-dialog cc-v3'),head=e('header'),h=e('h2','','Командный центр'),close=e('button','cc-close','Закрыть'),controls=e('div','cc-filters'),cards=e('div','cc-cards'),chart=e('div','cc-chart'),list=e('div','cc-list'),note=e('p','cc-note')
 h.id='cc-title';dialog.setAttribute('aria-labelledby',h.id)
 const nav=e('nav','cc-jump');nav.setAttribute('aria-label','Разделы командного центра')
 const heading=e('div','cc-title-group')
 heading.append(e('span','cc-eyebrow','КОНТУР'),h)
 close.type='button';close.onclick=()=>dialog.close();head.append(heading,nav,close)
 const select=(title,opts)=>{const label=e('label','',title),s=e('select');s.setAttribute('aria-label',title);opts.forEach(([v,t])=>{const o=e('option','',t);o.value=v;s.append(o)});label.append(s);controls.append(label);return s}
 const profile=select('Профиль',[['local','Текущий'],['all','Все (только сводка)']]),period=select('Период',[['3600000','1 час'],['86400000','24 часа'],['604800000','7 дней']]),project=select('Проект',[['','Все']]),chat=select('Чат',[['','Все']]),provider=select('Агент / провайдер',[['','Все']]),status=select('Состояние',[['','Все'],...Object.entries(text)])
 period.value='86400000'
 const share=e('button','cc-share','Разрешить общую сводку этого профиля');share.type='button';const shareNote=e('small','cc-note','Общие данные только по явному согласию каждого профиля; без названий чатов, токенов и содержимого.')
 const dispatchHost=e('div','ccd-host')
 const dispatcher=mountDispatcher({host:dispatchHost,call,notify,allowed,profileId,profiles,profileMark:commandProfileMark,
  openProfile:openProfile&& (async id=>{if(await openProfile(id)!==false&&dialog.open)dialog.close()}),
  openChat:async ref=>{if(await openChat(ref)&&dialog.open)dialog.close()},
  openResult:openResult&& (async ref=>{if(await openResult(ref)&&dialog.open)dialog.close()}),
  createProfile,openTask:openTask&&(async ref=>{if(await openTask(ref)&&dialog.open)dialog.close()}),openVoice:openVoice&& (()=>{if(dialog.open)dialog.close();return openVoice()}),voiceAvailable,onVoiceResolved,scheduleContext})
 const overviewHost=e('div','co-host')
 const quotaSettingsHost=e('section','co-host cc-quota-settings'),quotaButton=e('button','cc-share','Обмен лимитами Codex'),quotaForm=e('div','co-part')
 quotaButton.type='button';quotaButton.setAttribute('aria-expanded','false');quotaForm.hidden=true
 quotaSettingsHost.append(e('div','cc-section-head','Управление лимитами'),e('p','cc-note','Обмен наблюдениями между разрешёнными профилями.'),quotaButton,quotaForm)
 let quotaPanelEpoch=0
 function closeQuotaPanel(){quotaPanelEpoch++;quotaForm.hidden=true;quotaForm.replaceChildren();quotaButton.setAttribute('aria-expanded','false')}
 function renderQuotaSettings(c){
  quotaForm.replaceChildren()
  if(!c?.available){quotaForm.append(e('p','co-caption','Настройки обмена недоступны.'));return}
  quotaForm.append(e('h4','','Лимиты между профилями'),e('p','co-caption','Только проценты и время сброса. Не управление другими аккаунтами.'))
  const check=(title,checked)=>{const label=e('label','co-row'),box=e('input');box.type='checkbox';box.checked=checked===true;label.append(box,e('span','',title));quotaForm.append(label);return box}
  const shareQuota=check('Делиться лимитами текущего профиля',c.enabled)
  const receive=check('Показывать разрешённые лимиты других профилей',c.receiveEnabled)
  if(!c.canShare)quotaForm.append(e('small','co-caption','Для разрешения обмена нужно свежее подтверждённое чтение Codex.'))
  if(c.accountChanged)quotaForm.append(e('small','co-caption','Аккаунт изменился. Нужно новое согласие.'))
  if(c.revocationPending)quotaForm.append(e('small','co-caption','Отзыв ещё не подтверждён хранилищем; старый снимок может оставаться видимым до 90 секунд.'))
  if((c.enabled||c.receiveEnabled)&&!c.transportReady)quotaForm.append(e('small','co-caption','Защищённый канал пока не готов.'))
  const picks=[]
  for(const p of (Array.isArray(c.profiles)?c.profiles:[]).slice(0,4)){
   const row=e('div','co-row'),recipient=e('input'),device=e('input'),label=e('label','',p.name||'Профиль'),deviceLabel=e('label','','M5')
   recipient.type=device.type='checkbox';recipient.checked=(c.recipients||[]).includes(p.id);device.checked=(c.deviceRecipients||[]).includes(p.id)
   recipient.setAttribute('aria-label','Делиться с '+(p.name||'профилем'));device.setAttribute('aria-label','Разрешить M5 '+(p.name||'профилю'));label.prepend(recipient);deviceLabel.prepend(device);row.append(label,deviceLabel);quotaForm.append(row);picks.push({id:p.id,recipient,device})
  }
  const save=e('button','','Сохранить обмен'),message=e('small','co-caption');save.type='button';quotaForm.append(save,message)
  const syncPicks=()=>{for(const r of picks){r.recipient.disabled=!shareQuota.checked;r.device.disabled=!shareQuota.checked||!r.recipient.checked;if(!r.recipient.checked)r.device.checked=false}
   save.disabled=shareQuota.checked&&(!c.canShare||!picks.some(r=>r.recipient.checked))}
  shareQuota.onchange=syncPicks;for(const r of picks)r.recipient.onchange=syncPicks;syncPicks()
  save.onclick=async()=>{if(!dialog.open||!allowed()||!canDispatch())return;const epoch=quotaPanelEpoch;save.disabled=true
   try{const recipients=shareQuota.checked?picks.filter(r=>r.recipient.checked).map(r=>r.id):[],deviceRecipients=shareQuota.checked?picks.filter(r=>r.recipient.checked&&r.device.checked).map(r=>r.id):[]
    const next=await call('command-center:quota-configure',{enabled:shareQuota.checked,receiveEnabled:receive.checked,recipients,deviceRecipients,expectedRevision:c.revision})
    if(dialog.open&&epoch===quotaPanelEpoch){renderQuotaSettings(next);await refresh()}
   }catch(err){if(epoch===quotaPanelEpoch)message.textContent=String(err.message||err).slice(0,140)}finally{if(epoch===quotaPanelEpoch)syncPicks()}
  }
 }
 quotaButton.onclick=async()=>{if(!quotaForm.hidden){closeQuotaPanel();return}if(!allowed()||!canDispatch())return
  const epoch=++quotaPanelEpoch;quotaForm.hidden=false;quotaButton.setAttribute('aria-expanded','true');quotaForm.replaceChildren(e('p','co-caption','Загрузка…'))
  try{const v=await call('command-center:quota-config',{});if(dialog.open&&epoch===quotaPanelEpoch&&allowed()&&canDispatch())renderQuotaSettings(v)}catch{if(epoch===quotaPanelEpoch)quotaForm.replaceChildren(e('p','co-caption','Настройки недоступны.'))}
 }
 const notificationHost=e('div','nc-host')
 const notifications=notificationButton?mountNotificationCenter({host:notificationHost,localButton:notificationButton,globalButton:button,localBadge:notificationBadge,globalBadge:commandBadge,compactPreview:true,call,profiles,profileId,allowed,notify,openChat:async ref=>{if(await openChat(ref)&&dialog.open)dialog.close()},openProfile:openProfile&& (async id=>{if(await openProfile(id)!==false&&dialog.open)dialog.close()})}):null
 const statsTitle=e('h3','ccd-legacy-heading','Наблюдаемая статистика')
 const jumps=[]
 function setCurrent(active){for(const {b} of jumps){if(b===active)b.setAttribute('aria-current','location');else b.removeAttribute('aria-current')}}
 function moveTo(item,{focus=true}={}){
  if(!item||item.b.hidden||!dialog.open)return
  setCurrent(item.b)
  if(focus)item.target.focus({preventScroll:true})
  const y=item.top?0:dialog.scrollTop+item.target.getBoundingClientRect().top-head.getBoundingClientRect().bottom-14
  dialog.scrollTop=Math.max(0,y)
 }
 const jump=(title,target,top=false)=>{
  if(!target)return null
  const b=e('button','',title);b.type='button';target.tabIndex=-1
  if(!target.id)target.id='cc-section-'+jumps.length
  b.setAttribute('aria-controls',target.id)
  const item={b,target,top};jumps.push(item)
  b.onclick=()=>moveTo(item)
  nav.append(b);return b
 }
 const dispatchJump=jump('Профили',dispatchHost,true)
 const assignmentJump=jump('Назначить',dispatchHost.querySelector('.ccd-detail'))
 assignmentJump.classList.add('cc-assign')
 const queueJump=jump('Очередь',dispatchHost.querySelector('.ccd-queue'))
 const scheduleJump=jump('Расписание',dispatchHost.querySelector('.ct-host'))
 const overviewJump=jump('Пул задач',overviewHost)
 const notificationJump=notifications?jump('Уведомления',notificationHost):null
 const statsJump=jump('Статистика',statsTitle)
 const statsHost=e('section','cc-statistics'),shareRow=e('div','cc-share-row'),statsDesc=e('p','cc-section-desc','Фактические записи текущего профиля. Выберите период и фильтры.')
 shareRow.append(share,shareNote);statsHost.append(statsTitle,statsDesc,controls,shareRow,cards,chart,list,note)
 note.setAttribute('role','status')
 dialog.append(head,dispatchHost,overviewHost,quotaSettingsHost,notificationHost,statsHost);document.body.append(dialog)
 function setDispatchVisibility(){
  const blocked=!canDispatch()||!allowed()
  for(const b of [dispatchJump,assignmentJump,queueJump,scheduleJump,overviewJump])if(b)b.hidden=blocked
  dispatchHost.hidden=overviewHost.hidden=quotaSettingsHost.hidden=blocked
  if(blocked){overviewHost.replaceChildren();closeQuotaPanel()}
 }
 function jumpTo(button,options){moveTo(jumps.find(item=>item.b===button),options)}
 let scrollFrame=0
 dialog.addEventListener('scroll',()=>{
  if(scrollFrame)return
  scrollFrame=requestAnimationFrame(()=>{
   scrollFrame=0;if(!dialog.open)return
   const edge=head.getBoundingClientRect().bottom+24
   let current=null
   for(const item of jumps){
    if(item.b.hidden||item.target.hidden||!item.target.getClientRects().length)continue
    if(!current||item.target.getBoundingClientRect().top<=edge)current=item.b
   }
   if(dialog.scrollTop>0&&dialog.scrollHeight-dialog.scrollTop-dialog.clientHeight<5)current=[...jumps].reverse().find(item=>!item.b.hidden)?.b||current
   if(current)setCurrent(current)
  })
 },{passive:true})
 let snapshot=null,seq=0,timer=null,loading=false
 function updateOptions(s,options,fallback=''){const old=s.value,unchanged=s.options.length===options.length&&options.every(([v,t],i)=>s.options[i].value===v&&s.options[i].textContent===t);if(unchanged)return
  s.replaceChildren(...options.map(([v,t])=>{const o=e('option','',t);o.value=v;return o}));s.value=options.some(x=>x[0]===old)?old:fallback}
 function choices(s,values){updateOptions(s,[['','Все'],...values])}
 function draw(){
  if(!snapshot)return;const now=snapshot.now,from=now-Number(period.value)
  setDispatchVisibility()
  if(!overviewHost.hidden)renderOrchestratorOverview(overviewHost,snapshot.overview)
  const profileOptions=[['local','Текущий'],...(snapshot.sharingAvailable?[['all','Все (только сводка)'],...(snapshot.other||[]).map(p=>[p.id,p.name+' (сводка)'])]:[])]
  updateOptions(profile,profileOptions,'local')
  const all=profile.value!=='local'
  for(const s of [project,chat,provider,status])s.disabled=all
  const raw=snapshot.rows||[],periodRows=raw.filter(r=>(r.endedAt===null||r.endedAt>=from)&&(r.startedAt??r.updatedAt)<=now)
  choices(project,[...new Map(periodRows.map(r=>[r.projectId,r.projectName||'Проект удалён'])).entries()])
  choices(chat,[...new Map(periodRows.filter(r=>!project.value||r.projectId===project.value).map(r=>[r.chatId,r.chatName||'Чат недоступен'])).entries()])
  choices(provider,[...new Map(periodRows.map(r=>[r.provider+':'+r.label,r.label?r.label+' · '+r.provider:r.provider])).entries()])
  const rows=periodRows.filter(r=>(!project.value||r.projectId===project.value)&&(!chat.value||r.chatId===chat.value)&&(!provider.value||r.provider+':'+r.label===provider.value)&&(!status.value||r.status===status.value))
  cards.replaceChildren();chart.replaceChildren();list.replaceChildren()
  share.hidden=shareRow.hidden=!snapshot.sharingAvailable;share.disabled=!snapshot.healthy;share.textContent=snapshot.sharing?'Отключить общую сводку':'Разрешить общую сводку этого профиля';share.setAttribute('aria-pressed',String(!!snapshot.sharing))
  const card=(title,val)=>{const x=e('section'),value=e('strong','',val);if(String(val).startsWith('Нет данных')||String(val).startsWith('Недоступно'))x.dataset.unknown='true';x.append(e('small','',title),value);cards.append(x)}
  if(all){
   const parts=[{id:profileId(),name:'Текущий',summary:snapshot.localSummary,asOf:now},...(snapshot.other||[])].filter(p=>profile.value==='all'||p.id===profile.value)
   const known=parts.filter(p=>p.summary),complete=known.length===parts.length&&known.every(p=>p.summary.coverage==='observed')
   const totals=Object.fromEntries(['completed','cancelled','error'].map(k=>[k,known.length?known.reduce((n,p)=>n+p.summary.observed[k],0):null]))
   card('Работают (подтверждено)',known.length===parts.length&&known.every(p=>p.summary.active!=null)?num(known.reduce((n,p)=>n+p.summary.active,0)):'Нет данных')
   card('Завершено (наблюдалось)',num(totals.completed));card('Остановлено (наблюдалось)',num(totals.cancelled));card('Ошибки (наблюдалось)',num(totals.error));card('Токены / стоимость','Недоступно в общей сводке')
   for(const p of parts){const row=e('article','cc-profile');row.append(e('strong','',p.name),e('span','',p.summary?'Завершено '+num(p.summary.observed.completed)+' · активно '+num(p.summary.active):'Нет разрешённой свежей сводки'));list.append(row)}
   note.textContent=(complete?'Наблюдаемые сводки всех профилей.':'Неполная наблюдаемая сводка: часть профилей или периода недоступна.')+' Интервал сводок до границы 5 минут; активность подтверждается только свежими данными. Для чата переключите профиль.';return
  }
  const ends=rows.filter(r=>r.endedAt!=null&&r.endedAt>=from&&r.endedAt<=now),measured=ends.filter(r=>r.durationMs!=null),reported=ends.filter(r=>r.tokens)
  card('Сейчас работают (наблюдается)',num(!snapshot.healthy&&rows.length===0?null:rows.filter(r=>r.active===true).length));card('Не подтверждено',num(!snapshot.healthy&&rows.length===0?null:rows.filter(r=>r.active===null).length))
  card('Завершено (наблюдалось)',num(ends.filter(r=>(r.outcome||r.status)==='completed').length));card('Остановлено / ошибки',num(ends.filter(r=>(r.outcome||r.status)==='cancelled').length)+' / '+num(ends.filter(r=>(r.outcome||r.status)==='error').length));card('Ждут лимит (подтверждено журналом)',num(rows.filter(r=>r.status==='waiting-quota').length))
  card('Время задач',duration(measured.length?measured.reduce((n,r)=>n+r.durationMs,0):null))
  card('Токены (отчёты)',reported.length?num(reported.reduce((n,r)=>n+r.tokens.input+r.tokens.output,0))+' · '+reported.length+' задач':'Нет данных');card('Стоимость','Нет данных')
  chart.append(e('h3','','Наблюдаемые события'));const bins=Array.from({length:12},()=>({start:0,end:0}))
  for(const r of rows)for(const [key,at] of [['start',r.startedAt],['end',r.endedAt]])if(at!=null&&at>=from&&at<=now)bins[Math.min(11,Math.floor((at-from)/(now-from)*12))][key]++
  const max=Math.max(1,...bins.flatMap(x=>[x.start,x.end])),bars=e('div','cc-bars')
  const timeLabel=t=>new Date(t).toLocaleString('ru-RU',{...(Number(period.value)>=86400000?{day:'2-digit',month:'2-digit'}:{}),hour:'2-digit',minute:'2-digit'})
  bars.setAttribute('role','img');bars.setAttribute('aria-label','За выбранный период: '+bins.reduce((n,b)=>n+b.start,0)+' стартов, '+bins.reduce((n,b)=>n+b.end,0)+' завершений')
  for(const [i,b] of bins.entries()){const col=e('div','cc-bin');col.title=timeLabel(from+(now-from)*i/12)+' — старты: '+b.start+', завершения: '+b.end;for(const k of ['start','end']){const bar=e('div','cc-'+k);bar.style.height=100*b[k]/max+'%';bar.title=(k==='start'?'Старты: ':'Завершения: ')+b[k];col.append(bar)}bars.append(col)}
  const axis=e('div','cc-axis');axis.append(e('span','',timeLabel(from)),e('span','',timeLabel((from+now)/2)),e('span','',timeLabel(now)))
  const legend=e('div','cc-chart-legend');legend.append(e('span','cc-chart-start','Старты'),e('span','cc-chart-end','Исходы'),e('small','cc-note','Нет событий ≠ отсутствие работы.'))
  chart.append(bars,axis,legend)
  for(const r of rows.sort((a,b)=>b.updatedAt-a.updatedAt).slice(0,100)){const row=e('article','cc-task'),jump=e('button','',r.chatName||'Чат недоступен');jump.type='button';jump.disabled=!r.canOpen;jump.onclick=async()=>{if(await openChat({profileId:profileId(),projectId:r.projectId,chatId:r.chatId}))dialog.close()};row.dataset.state=r.status;const fields=[['Проект',r.projectName||'Проект недоступен'],['Агент',r.label||r.provider],['Состояние',text[r.status]||'Не подтверждено'],['Длительность',duration(r.durationMs)]]
   row.append(jump,...fields.map(([title,value])=>{const cell=e('span',title==='Состояние'?'cc-task-state':'',value);cell.dataset.label=title;return cell}));list.append(row)}
  if(!rows.length)list.append(e('p','','Нет наблюдаемых событий по фильтру.'))
  note.textContent=(snapshot.localSummary?.coverage==='observed'?'Наблюдаемые события.':'Неполное наблюдение; история до начала сбора не восстановлена.')+' Время — сумма длительностей задач, не рабочее время человека. Токены только из отчётов провайдера; стоимость не вычисляется.'
 }
 async function refresh(){if(!dialog.open)return;if(!allowed()){setDispatchVisibility();return};if(canDispatch())dispatcher.refresh();notifications?.refresh();if(loading)return;loading=true;const n=++seq
  try{const x=await call('command-center:snapshot',{period:Number(period.value)});if(dialog.open&&n===seq){snapshot=x;draw()}}
  catch(err){if(dialog.open&&n===seq){snapshot=null;overviewHost.replaceChildren();cards.replaceChildren();chart.replaceChildren();list.replaceChildren();share.disabled=true;note.textContent='Статистика недоступна. '+String(err.message||err).slice(0,150)}}finally{loading=false}}
 for(const s of [profile,project,chat,provider,status])s.onchange=draw
 period.onchange=()=>{seq++;snapshot=null;overviewHost.replaceChildren();cards.replaceChildren();chart.replaceChildren();list.replaceChildren();note.textContent='Обновляем период…';refresh()}
 share.onclick=async()=>{try{await call('command-center:sharing',{enabled:!snapshot.sharing});await refresh()}catch(err){notify(String(err.message||err))}}
 function open(scope='all'){
  if(!allowed())return
  if(dialog.open){notifications?.activate(scope);if(scope==='local'&&notificationJump)jumpTo(notificationJump);return}
  setDispatchVisibility();clearInterval(timer);dialog.showModal();dialog.scrollTop=0
  setCurrent(canDispatch()?dispatchJump:notificationJump||statsJump)
  if(canDispatch())dispatcher.activate()
  notifications?.activate(scope);refresh();timer=setInterval(refresh,2000)
  if(scope==='local'&&notificationJump)jumpTo(notificationJump)
 }
 button.onclick=()=>open('all');if(notificationButton)notificationButton.onclick=()=>open('local')
 dialog.addEventListener('close',()=>{if(dialog.open)return;clearInterval(timer);if(scrollFrame)cancelAnimationFrame(scrollFrame);scrollFrame=0;seq++;snapshot=null;dispatcher.deactivate();notifications?.deactivate();closeQuotaPanel();overviewHost.replaceChildren();cards.replaceChildren();list.replaceChildren();chart.replaceChildren()})
 return {refresh,showQueue(){if(!allowed()||!canDispatch())return false;open();jumpTo(queueJump);return true},clear(){if(dialog.open)dialog.close();dispatcher.clear();notifications?.clear();overviewHost.replaceChildren();snapshot=null},sync(){button.hidden=!allowed();setDispatchVisibility();notifications?.sync()},notificationEvent(){notifications?.event()},
  voiceProposal(p,{openPanel=true}={}){if(!allowed()||!canDispatch()||!dispatcher.voiceProposal(p))return false;if(openPanel){open();jumpTo(queueJump)}return true},
  resolveVoice(id,accept){return dispatcher.resolveVoice(id,accept)},
  voiceClear(ids){dispatcher.voiceClear(ids)}}
}
