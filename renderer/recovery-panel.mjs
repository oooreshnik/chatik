// Optional compact chat-local recovery card. Main remains authoritative.
const make=(tag,cls='',text='')=>{const el=document.createElement(tag);el.className=cls;el.textContent=text;return el}
const LABEL={prepared:'Сохранено',dispatching:'Отправляется',running:'Работает','waiting-quota':'Остановлено по лимиту',uncertain:'Требует проверки','not-started':'Не отправлялось','review-required':'Требуется проверка',completed:'Завершено',error:'Ошибка',cancelled:'Остановлено',abandoned:'Закрыто'}
const NEED=new Set(['waiting-quota','uncertain','not-started','review-required'])
const DECISION_LABELS={clarification:'Уточнение',waiting_approval:'Ожидание решения',blocked:'Блокер',review_required:'Нужна проверка',paused:'Пауза'}
const DECISION_TEMPLATES={clarification:'Какой проверяемый результат считаем достаточным?',waiting_approval:'Какое именно решение нужно принять перед продолжением?',blocked:'Что мешает продолжить и что снимет блокер?',review_required:'Какой уже выполненный шаг требуется проверить?',paused:'Какое условие позволит продолжить работу?'}
const freshDecision=()=>({kind:'clarification',question:'',suggestion:'',answer:''})
export function mountRecovery({mount,call,scopedCall=call,context,confirm,notify,onResult=()=>{}}){
 const container=make('section','recovery-cards');container.setAttribute('aria-label','Восстановление задач');mount.append(container)
 let seq=0,rows=[],checks=new Map(),busy=new Set(),goal=null,goalReady=false,goalBusy=false,goalDraft={title:'',criteria:''},goalOpen=false,decisionOpen=false,decisionDraft=freshDecision(),goalVersion=0,capability=null,capBusy=false,capTimer=0,viewKey='',handoffs=new Map()
 const key=()=>{const c=context()||{};return JSON.stringify([c.profile,c.projectId,c.root,c.chatId,c.epoch])}
 function matches(row){const c=context()||{};return row.profile===c.profile&&row.projectId===c.projectId&&row.root===c.root&&row.chatId===c.chatId}
 const button=(label,fn)=>{const b=make('button','',label);b.type='button';b.onclick=fn;return b}
 function scope(){const c=context()||{};return c.profile&&c.projectId&&c.root&&c.chatId&&c.epoch?{profile:c.profile,projectId:c.projectId,root:c.root,chatId:c.chatId,epoch:c.epoch}:null}
 function switchContext(){const k=key();if(k!==viewKey){viewKey=k;goal=null;goalReady=false;goalBusy=false;goalDraft={title:'',criteria:''};goalOpen=false;decisionOpen=false;decisionDraft=freshDecision();handoffs.clear();checks.clear();rows=[];goalVersion++;capability=null;capBusy=false;clearTimeout(capTimer);render()}return k}
 async function goalAction(op,args,scopeAtStart){
  const k=key();if(goalBusy||!scopeAtStart||scopeAtStart.epoch!==scope()?.epoch)return
  goalBusy=true;goalVersion++;render()
  try{const result=await scopedCall('recovery:goal-'+op,{...scopeAtStart,...args});if(k===key()){goal=result;goalReady=true;goalOpen=true;if(op==='add')goalDraft={title:'',criteria:''};if(op.startsWith('decision-')||op==='archive'){decisionDraft=freshDecision();decisionOpen=false;checks.clear();handoffs.clear()}}}
  catch(e){if(k===key())notify(String(e.message||e))}
  finally{if(k===key()){goalBusy=false;goalVersion++;render()}}
 }
 async function probeCapability(){const s=scope(),model=context()?.model||'',k=key();if(!s||capBusy)return
  capBusy=true;capability=null;render()
  try{const value=await scopedCall('recovery:goal-capabilities',{...s,model});if(k===key()&&model===(context()?.model||'')&&value?.schemaVersion===1&&Number.isFinite(value.expiresAt)&&value.expiresAt>Date.now()){capability={value,model};clearTimeout(capTimer);capTimer=setTimeout(()=>{if(k===key()){capability=null;render()}},Math.max(1,value.expiresAt-Date.now()))}}
  catch(e){if(k===key())notify(String(e.message||e))}finally{if(k===key()){capBusy=false;render()}}
 }
 const pendingGoalDecision=()=>goal?.status!=='archived'&&goal?.decisions?.find(d=>d.state==='open')||null
 function decisionCard(g){
  const detail=make('section','goal-decision'),pending=pendingGoalDecision()
  if(pending){
   detail.append(make('strong','','Цель ожидает: '+(DECISION_LABELS[pending.kind]||'решение')),make('p','',pending.question))
   if(pending.suggestion)detail.append(make('small','','Вариант: '+pending.suggestion))
   detail.append(make('small','','Отметка критериев и возобновление из карточки восстановления этой цели ожидают вашего ответа. Запущенные задачи и обычные сообщения не останавливаются. Ответ не заменяет разрешение на внешнее действие.'))
   const answer=make('input','goal-input');answer.value=decisionDraft.answer;answer.maxLength=500;answer.placeholder='Решение или результат проверки';answer.setAttribute('aria-label','Ответ на уточнение');answer.oninput=()=>{decisionDraft.answer=answer.value};detail.append(answer)
   const resolve=button('Сохранить ответ и снять ожидание',async()=>{const s=scope();if(!s||!await confirm('Снять ожидание цели?','Сохраняется только локальный ответ. Агент не запускается, разрешения внешних операций не меняются.','Сохранить ответ','normal')||s.epoch!==scope()?.epoch)return;void goalAction('decision-resolve',{id:g.id,revision:g.revision,decisionId:pending.id,dismiss:false,answer:decisionDraft.answer,consent:true},s)})
   const dismiss=button('Снять ожидание без ответа',async()=>{const s=scope();if(!s||!await confirm('Снять ожидание без ответа?','Причина останется в журнале. Автоматического продолжения нет.','Снять ожидание','normal')||s.epoch!==scope()?.epoch)return;void goalAction('decision-resolve',{id:g.id,revision:g.revision,decisionId:pending.id,dismiss:true,consent:true},s)})
   resolve.disabled=dismiss.disabled=goalBusy;detail.append(resolve,dismiss)
  }else if(g.status==='active'){
   const form=make('details','goal-decision-form');form.open=decisionOpen;form.ontoggle=()=>{if(form.isConnected)decisionOpen=form.open};form.append(make('summary','','Уточнение / пауза цели (GrillMe)'))
   const body=make('div','goal-body');form.append(body);body.append(make('small','','Один вопрос за раз, локальные шаблоны и ваш вариант решения. Новый запрос агенту не отправляется.'))
   const select=make('select','goal-input');select.setAttribute('aria-label','Тип ожидания');for(const [id,label] of Object.entries(DECISION_LABELS)){const option=make('option','',label);option.value=id;select.append(option)}select.value=decisionDraft.kind
   const question=make('input','goal-input');question.maxLength=280;question.placeholder='Ваш вопрос или причина паузы';question.value=decisionDraft.question;question.setAttribute('aria-label','Вопрос для уточнения');question.oninput=()=>{decisionDraft.question=question.value}
   select.onchange=()=>{decisionDraft.kind=select.value};const template=button('Вставить шаблон вопроса',()=>{question.value=DECISION_TEMPLATES[select.value];decisionDraft.question=question.value;question.focus()})
   const suggestion=make('input','goal-input');suggestion.maxLength=280;suggestion.placeholder='Вариант решения (необязательно)';suggestion.value=decisionDraft.suggestion;suggestion.setAttribute('aria-label','Вариант решения');suggestion.oninput=()=>{decisionDraft.suggestion=suggestion.value}
   const hold=button('Зафиксировать ожидание цели',async()=>{const s=scope();if(!s||!await confirm('Зафиксировать ожидание?','До ответа или снятия ожидания критерии цели и её возобновление после лимита будут недоступны. Обычные чаты и уже запущенные задачи не блокируются.','Зафиксировать','normal')||s.epoch!==scope()?.epoch)return;void goalAction('decision-open',{id:g.id,revision:g.revision,kind:decisionDraft.kind,question:decisionDraft.question,suggestion:decisionDraft.suggestion,consent:true},s)});hold.disabled=goalBusy
   body.append(select,question,template,suggestion,hold);detail.append(form)
  }
  const history=(g.decisions||[]).filter(d=>d.state!=='open')
  if(history.length){const past=make('details','goal-decision-history');past.append(make('summary','','История решений · '+history.length));const list=make('div','goal-body');for(const d of history.slice().reverse()){list.append(make('strong','',(DECISION_LABELS[d.kind]||'Решение')+' · '+new Date(d.resolvedAt).toLocaleString('ru-RU')),make('small','',d.question),make('p','',d.resolution||'Ответ не сохранён.'))}past.append(list);detail.append(past)}
  return detail
 }
 function goalCard(){
  if(!goalReady||!scope())return null
  const card=make('details','recovery-card goal-card');card.open=goalOpen
  const active=goal&&goal.status!=='archived',pending=pendingGoalDecision(),count=active?goal.steps.filter(s=>s.confirmedAt!==null).length:0
  card.append(make('summary','',active?'Цель · '+count+'/'+goal.steps.length+' критериев'+(pending?' · ожидает решения':''):'Цель задачи'))
  card.ontoggle=()=>{if(card.isConnected)goalOpen=card.open}
  const body=make('div','goal-body');card.append(body)
  body.append(make('small','','Цель хранится в этом чате. Проверка агента и ваше подтверждение учитываются отдельно.'))
  if(active){
   const progress=make('progress','goal-progress');progress.max=goal.steps.length||1;progress.value=count;progress.setAttribute('aria-label','Подтверждённые критерии')
   card.dataset.pending=String(!!pending)
   body.append(make('strong','',goal.title),progress,decisionCard(goal))
   if(goal.verifiedResult)body.append(make('small','','Есть подтверждённое завершение turn · '+new Date(goal.verifiedResult.completedAt).toLocaleString('ru-RU')+'. Его можно привязать к критерию после проверки результата.'))
   if(goal.status==='completed')body.append(make('small','','Все критерии подтверждены пользователем.'))
   for(const step of goal.steps){
    const label=make('label','goal-criterion'),box=make('input');box.type='checkbox';box.checked=step.confirmedAt!==null;box.disabled=goalBusy||!!pending
    box.onchange=async()=>{const value=box.checked,s=scope(),g=goal;box.checked=step.confirmedAt!==null
     if(!g||!s||!await confirm(value?'Подтвердить критерий?':'Снова открыть критерий?',step.label,value?'Подтвердить':'Открыть','normal')||s.epoch!==scope()?.epoch)return
     void goalAction('confirm',{id:g.id,revision:g.revision,stepId:step.id,confirmed:value,consent:true},s)
    };label.append(box,make('span','',step.label));body.append(label)
    if(step.evidence)body.append(make('small','','Привязан подтверждённый turn · '+new Date(step.evidence.completedAt).toLocaleString('ru-RU')+'. Соответствие критерию отмечено пользователем.'))
    else if(step.confirmedAt===null&&goal.verifiedResult){const attach=button('Подтвердить по результату turn',async()=>{const s=scope(),g=goal;if(!s||!g||!await confirm('Привязать подтверждённый turn?','Я самостоятельно проверил критерий: '+step.label,'Подтвердить и привязать','normal')||s.epoch!==scope()?.epoch)return;void goalAction('confirm',{id:g.id,revision:g.revision,stepId:step.id,confirmed:true,useVerifiedResult:true,receiptId:g.verifiedResult?.id,receiptCompletedAt:g.verifiedResult?.completedAt,consent:true},s)});attach.disabled=goalBusy||!!pending;body.append(attach)}
   }
   const close=button('Архивировать цель',async()=>{const s=scope(),g=goal;if(!s||!g||!await confirm('Архивировать цель?','Критерии и открытые решения останутся в локальном журнале. Локальное ожидание завершится; история чата и файлы не изменятся.','Архивировать','normal')||s.epoch!==scope()?.epoch)return;void goalAction('archive',{id:g.id,revision:g.revision,consent:true},s)});close.disabled=goalBusy;body.append(close)
  }else{
   if(goal?.status==='archived')body.append(make('small','','Последняя архивная цель: '+goal.title+' ('+goal.steps.filter(s=>s.confirmedAt!==null).length+'/'+goal.steps.length+')'))
   const title=make('input','goal-input');title.maxLength=240;title.placeholder='Конкретный ожидаемый результат';title.value=goalDraft.title;title.setAttribute('aria-label','Цель');title.oninput=()=>{goalDraft.title=title.value}
   const criteria=make('textarea','goal-input');criteria.maxLength=2412;criteria.rows=3;criteria.placeholder='Критерии проверки, каждый с новой строки';criteria.value=goalDraft.criteria;criteria.setAttribute('aria-label','Критерии');criteria.oninput=()=>{goalDraft.criteria=criteria.value}
   const add=button('Зафиксировать цель',()=>goalAction('add',{title:goalDraft.title,criteria:goalDraft.criteria.split('\n').map(s=>s.trim()).filter(Boolean)},scope()));add.disabled=goalBusy
   add.classList.add('goal-save')
   const fields=make('div','goal-fields')
   const result=make('label','','Результат'),checks=make('label','','Критерии проверки')
   result.append(title);checks.append(criteria);fields.append(result,checks)
   body.append(fields,add)
  }
  const probe=button(capBusy?'Проверяем Codex…':'Проверить нативные Goal / Persistence',probeCapability);probe.disabled=capBusy||goalBusy;body.append(probe)
  const v=capability?.value
  if(v&&capability.model===(context()?.model||'')&&v.expiresAt>Date.now()){
   const labels={observed:'Обнаружен', 'not-advertised':'Не объявлен',unknown:'Не подтверждён','requires-thread':'Нужен исходный разговор'}
   body.append(make('small','','Goal: '+(labels[v.goal?.state]||'Не подтверждён')+' · '+(v.goal?.reason||'')),make('small','','Persistence: '+(labels[v.persistence?.state]||'Не подтверждён')+' · '+(v.persistence?.reason||'')),make('small','','В этом кандидате цель локальная, продолжение только после проверки и согласия.'))
  }
  return card
 }
 async function showHandoff(row){const s=scope(),k=key();if(!s||!matches(row)||busy.has(row.id))return
  busy.add(row.id);render()
  try{const result=await scopedCall('recovery:handoff',{...s,id:row.id,revision:row.revision});if(k===key()&&matches(row)){handoffs.set(row.id,{revision:row.revision,result});render()}}
  catch(e){if(k===key())notify(String(e.message||e))}finally{busy.delete(row.id);if(k===key())render()}
 }
 function render(){
  container.replaceChildren()
  const g=goalCard();if(g)container.append(g)

  for(const row of rows.filter(r=>matches(r)&&(NEED.has(r.status)||(['running','awaiting-approval','dispatching'].includes(r.status)&&r.parachutePoints?.length)))){
   const card=make('article','recovery-card'),head=make('strong','',LABEL[row.status]||'Восстановление')
   card.dataset.status=row.status
   card.append(head,make('div','',row.label||'Исходная задача'),make('small','',row.message||''))
   // Hiding this informational explanation never suppresses main risk checks
   // or the separate explicit review required to continue a task.
   const explanation=make('p','recovery-explanation','Задача могла успеть изменить файлы или выполнить внешнее действие до остановки. Проверка не отправляет исходный запрос повторно: она сверяет известный исход, доступный лимит и исходный контекст.')
   explanation.hidden=row.explanationHidden===true;card.append(explanation)
   if(row.explanationCanHide===true){
    const toggle=button(row.explanationHidden?'Показать пояснение':'Не повторять пояснение для этого аккаунта',async()=>{
     const k=key();if(k!==key()||!matches(row))return
     try{await call('recovery:explanation',{id:row.id,revision:row.revision,hidden:row.explanationHidden!==true});if(k===key())await refresh()}catch(e){notify(String(e.message||e))}
    });toggle.className='recovery-explanation-toggle';card.append(toggle)
   }
   if(row.checkpointBefore)card.append(make('small','',row.checkpointBefore.partial?'Контрольная точка неполная; проверьте файлы.':'Исходная контрольная точка сохранена.'))
   if(row.quotaResetAt)card.append(make('small','','Последний подтверждённый сброс: '+new Date(row.quotaResetAt).toLocaleString('ru-RU')))
   if(row.parachutePoints?.length){for(const p of row.parachutePoints)card.append(make('small','','Парашют: зафиксировано '+p.percent+'% лимита ('+(p.durationMins===300?'5 часов':'7 дней')+'). Последнее наблюдение '+new Date(p.observedAt).toLocaleTimeString('ru-RU')+'. Это не прогноз и не новая копия файлов.'))}
   if(scope()){
    const handoff=button('Парашют · открыть снимок передачи',()=>showHandoff(row));handoff.disabled=busy.has(row.id);card.append(handoff)
    const h=handoffs.get(row.id);if(h?.revision===row.revision){const preview=make('textarea','goal-input handoff-preview');preview.readOnly=true;preview.rows=7;preview.setAttribute('aria-label','Снимок передачи');preview.value=JSON.stringify(h.result,null,2);card.append(make('small','','Просмотрите текст перед копированием. Ничего не отправляется и не запускается автоматически.'),preview,button('Выделить текст',()=>{preview.focus();preview.select()}))}
   }
   if(!NEED.has(row.status)){container.append(card);continue}
   const checked=checks.get(row.id)
   if(checked)card.append(make('p','',checked.reason||''))
   const actions=make('div','recovery-actions')
   const check=button(busy.has(row.id)?'Проверяем…':'Проверить, что уже сделано и доступен ли лимит',()=>checkRow(row));check.disabled=busy.has(row.id);actions.append(check)
   if(checked?.ready&&checked.row?.revision===row.revision){
    const go=button('Продолжить',()=>resumeRow(row,checked));go.disabled=busy.has(row.id)||!!pendingGoalDecision();actions.append(go)
   }else if(checked?.manualInspect)card.append(make('small','','Автоматического повтора нет. Проверьте уже выполненные изменения; затем сформулируйте безопасное поручение вручную.'))
   actions.append(button('Не продолжать',async()=>{
    const k=key();if(!await confirm('Закрыть запись восстановления?','История, файлы и контрольные точки не удаляются.','Закрыть запись','normal')||k!==key())return
    try{await call('recovery:abandon',{id:row.id,revision:row.revision,consent:true});await refresh()}catch(e){notify(String(e.message||e))}
   }));card.append(actions);container.append(card)
  }
  container.hidden=!container.childNodes.length
 }
 async function refresh(){const n=++seq,k=switchContext(),s=scope(),version=goalVersion;try{
  const [next,g]=await Promise.all([call('recovery:list'),s?scopedCall('recovery:goal-get',s).then(value=>({value,ready:true}),()=>({ready:false})):Promise.resolve({ready:false})])
  if(n!==seq||k!==key())return;rows=Array.isArray(next)?next:[]
  for(const [id,c] of checks)if(!rows.some(r=>r.id===id&&r.revision===c.row?.revision))checks.delete(id)
  for(const [id,h] of handoffs)if(!rows.some(r=>r.id===id&&r.revision===h.revision))handoffs.delete(id)
  if(!goalBusy&&version===goalVersion){const changed=goal?.revision!==g.value?.revision||goalReady!==g.ready;goal=g.value||null;goalReady=g.ready;if(changed)handoffs.clear()}
  // Avoid replacing a user's input selection on telemetry-only refreshes.
  if(!goalReady||!container.contains(document.activeElement)||!document.activeElement?.classList.contains('goal-input')||document.activeElement.classList.contains('handoff-preview')&&!handoffs.size)render()
 }catch{if(n===seq&&k===key()){rows=[];goalReady=false;render()}}}

 async function checkRow(row){
  const k=key();if(busy.has(row.id)||!matches(row))return
  busy.add(row.id);render()
  try{const c=await call('recovery:check',{id:row.id,revision:row.revision});if(k===key()&&matches(row)){checks.set(row.id,c);render()}}
  catch(e){if(k===key())notify(String(e.message||e))}
  finally{busy.delete(row.id);if(k===key())render()}
 }
 async function resumeRow(row,checked){
  const k=key();if(busy.has(row.id)||!matches(row)||!checked?.ready)return
  const body=(checked.requiresReview?'Я проверил уже выполненные изменения и возможные внешние действия. ':'')+
   'Будет новый turn в исходном проверенном разговоре, с прежним проектом, моделью и правами. Исходный промпт не отправляется повторно.'
  if(!await confirm('Продолжить исходную задачу?',body,'Продолжить','access')||k!==key())return
  busy.add(row.id);render()
  try{const result=await call('recovery:continue',{id:row.id,revision:row.revision,consent:true,reviewedExternal:checked.requiresReview===true});checks.delete(row.id);onResult(result);await refresh()}
  catch(e){notify(String(e.message||e));await refresh()}
  finally{busy.delete(row.id);render()}
 }
 return {refresh,clear(){seq++;rows=[];checks.clear();handoffs.clear();goal=null;goalReady=false;goalBusy=false;goalDraft={title:'',criteria:''};goalOpen=false;decisionOpen=false;decisionDraft=freshDecision();capability=null;capBusy=false;clearTimeout(capTimer);viewKey='';render()},dispose(){seq++;clearTimeout(capTimer);container.remove()}}
}
