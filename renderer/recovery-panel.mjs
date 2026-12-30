// Optional compact chat-local recovery card. Main remains authoritative.
const make=(tag,cls='',text='')=>{const el=document.createElement(tag);el.className=cls;el.textContent=text;return el}
const LABEL={prepared:'Сохранено',dispatching:'Отправляется',running:'Работает','waiting-quota':'Остановлено по лимиту',uncertain:'Требует проверки','not-started':'Не отправлялось','review-required':'Требуется проверка',completed:'Завершено',error:'Ошибка',cancelled:'Остановлено',abandoned:'Закрыто'}
const NEED=new Set(['waiting-quota','uncertain','not-started','review-required'])
export function mountRecovery({mount,call,context,confirm,notify,onResult=()=>{}}){
 const container=make('section','recovery-cards');container.setAttribute('aria-label','Восстановление задач');mount.append(container)
 let seq=0,rows=[],checks=new Map(),busy=new Set()
 const key=()=>{const c=context()||{};return [c.profile,c.projectId,c.root,c.chatId].join('|')}
 function matches(row){const c=context()||{};return row.profile===c.profile&&row.projectId===c.projectId&&row.root===c.root&&row.chatId===c.chatId}
 const button=(label,fn)=>{const b=make('button','',label);b.type='button';b.onclick=fn;return b}
 function render(){
  container.replaceChildren()
  for(const row of rows.filter(r=>matches(r)&&NEED.has(r.status))){
   const card=make('article','recovery-card'),head=make('strong','',LABEL[row.status]||'Восстановление')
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
   const checked=checks.get(row.id)
   if(checked)card.append(make('p','',checked.reason||''))
   const actions=make('div','recovery-actions')
   const check=button(busy.has(row.id)?'Проверяем…':'Проверить, что уже сделано и доступен ли лимит',()=>checkRow(row));check.disabled=busy.has(row.id);actions.append(check)
   if(checked?.ready&&checked.row?.revision===row.revision){
    const go=button('Продолжить',()=>resumeRow(row,checked));go.disabled=busy.has(row.id);actions.append(go)
   }else if(checked?.manualInspect)card.append(make('small','','Автоматического повтора нет. Проверьте уже выполненные изменения; затем сформулируйте безопасное поручение вручную.'))
   actions.append(button('Не продолжать',async()=>{
    const k=key();if(!await confirm('Закрыть запись восстановления?','История, файлы и контрольные точки не удаляются.','Закрыть запись','normal')||k!==key())return
    try{await call('recovery:abandon',{id:row.id,revision:row.revision,consent:true});await refresh()}catch(e){notify(String(e.message||e))}
   }));card.append(actions);container.append(card)
  }
  container.hidden=!container.childNodes.length
 }
 async function refresh(){const n=++seq,k=key();try{const next=await call('recovery:list');if(n!==seq||k!==key())return;rows=Array.isArray(next)?next:[];for(const [id,c] of checks)if(!rows.some(r=>r.id===id&&r.revision===c.row?.revision))checks.delete(id);render()}catch{if(n===seq){rows=[];render()}}}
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
 return {refresh,clear(){seq++;rows=[];checks.clear();render()},dispose(){seq++;container.remove()}}
}
