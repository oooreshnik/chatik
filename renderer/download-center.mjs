// Standalone Download Center panel. All privileged actions use typed work:call.
const el=(tag,cls='',text='')=>{let n=document.createElement(tag);if(cls)n.className=cls;if(text)n.textContent=text;return n}
const button=(text,fn,cls='')=>{let b=el('button',cls,text);b.type='button';b.onclick=fn;return b}
const gib=n=>Number.isFinite(n)?(n/1024**3).toFixed(1)+' ГБ':'не определено'
const names={unusable:'Не прошёл проверку',detected:'Обнаружено', 'not-detected':'Не обнаружено',unknown:'Не проверено',queued:'В очереди','checking-source':'Проверка источника',installing:'Установка','detected-after-install':'Файл обнаружен после установки','installer-exited-unverified':'Завершено без подтверждения','already-detected':'Уже обнаружено',failed:'Не подтверждено; ручной шаг',cancelled:'Отменено','cancel-requested':'Запрошена отмена; проверьте систему','storage-unavailable':'Недостаточно места'}
export function mountDownloadCenter(host,{call,notify=()=>{},subscribe}={}){
 let state=null,selected=new Set(),pending=false,dead=false,plan=null
 const root=el('section','download-center'),head=el('div','dc-head'),intro=el('div'),badge=el('span','dc-badge','УСТАНОВКА ПО ВЫБОРУ')
 intro.append(badge,el('h2','','Центр загрузок'),el('p','','Подготовьте рабочее окружение. Проверяются известные локальные пути, не все переносимые установки. Ничего не устанавливается без вашего выбора.'))
 const refresh=button('Проверить заново',()=>load()),bar=el('div','dc-toolbar'),summary=el('span','dc-summary'),all=button('Выбрать всё доступное',()=>{selected=new Set((state?.catalog||[]).filter(x=>x.autoSupported&&x.status!=='detected').map(x=>x.id));plan=null;draw()}),prepare=button('Проверить выбор',()=>makePlan(),'dc-primary'),cancel=button('Остановить очередь',()=>invoke('cancel',{}),'dc-danger')
 head.append(intro,refresh);bar.append(summary,all,prepare,cancel)
 const content=el('div','dc-grid'),queue=el('div','dc-queue'),confirmation=el('div','dc-plan'),references=el('details','dc-references'),referenceHead=el('summary','','Рекомендации Game Studio (ссылки, не автоматическая установка)'),referenceList=el('div','dc-reference-grid')
 references.append(referenceHead,referenceList);root.append(head,bar,confirmation,queue,content,references);host.replaceChildren(root)
 const api=(op,args={})=>call('download-center:'+op,args)
 const report=()=>notify('Не удалось подтвердить операцию. Проверьте права, источник и свободное место.')
 async function load(){if(pending||dead)return;pending=true;try{state=await api('state');if(!dead)draw()}catch{report()}finally{pending=false;if(!dead)draw()}}
 async function invoke(op,args){if(pending||dead)return;pending=true;try{const v=await api(op,args);if(v?.catalog)state=v;if(op==='cancel')plan=null;draw()}catch{report()}finally{pending=false;draw()}}
 function draw(){
  if(dead)return
  summary.textContent='Свободно: '+gib(state?.freeBytes)
  const busy=state?.busy===true;refresh.disabled=pending||busy;all.disabled=pending||busy||!state?.eligible;prepare.disabled=pending||busy||!state?.eligible||!selected.size;cancel.hidden=!busy;cancel.disabled=pending
  content.replaceChildren()
  for(const item of state?.catalog||[]){
   const card=el('article','dc-card'),title=el('div','dc-card-title'),icon=el('span','dc-icon',({codex:'⬡',ego:'◉',godot:'◇',blender:'◈',unity:'△',unreal:'U',git:'⌘',node:'JS',python:'Py',ffmpeg:'▶'})[item.id]||'◇')
   const checked=el('input');checked.type='checkbox';checked.checked=selected.has(item.id);checked.disabled=pending||busy||!state?.eligible||item.status==='detected';checked.setAttribute('aria-label','Выбрать '+item.name);checked.onchange=()=>{checked.checked?selected.add(item.id):selected.delete(item.id);plan=null;draw()}
   title.append(icon,el('h3','',item.name),checked);card.append(title,el('p','',item.description),el('span','dc-status '+(item.status==='detected'?'dc-ok':''),names[item.status]||'Не проверено'))
   card.append(el('div','dc-detail',item.autoSupported?'Проверяемый пакет · '+item.version+' · резерв '+gib(item.reserve):'Официальная ручная установка'))
   if(item.note)card.append(el('small','',item.note))
   const link=button('Официальная страница',()=>invoke('open',{id:item.id}));link.disabled=pending||!state?.eligible;card.append(link)
   content.append(card)
  }
  queue.replaceChildren()
  if(state?.queue?.length){queue.append(el('h3','','Очередь'));for(const j of state.queue){const row=el('div','dc-queue-row');row.append(el('strong','',j.name+' '+j.version),el('span','',j.message||names[j.state]||'Не подтверждено'));if(Number.isFinite(j.percent)){const bar=el('progress');bar.max=100;bar.value=j.percent;row.append(bar)}else if(['installing','checking-source'].includes(j.state)){const bar=el('progress');bar.max=100;row.append(bar)}queue.append(row)}}
  confirmation.replaceChildren()
  if(plan){confirmation.append(el('h3','','Подтверждение выбора'),el('p','','Резерв свободного места: '+gib(plan.reserve)+'. Godot использует обычное соединение с официальным источником WinGet; Codex — существующий защищённый механизм. Права и лицензию подтверждаете самостоятельно.'))
   for(const x of plan.install)confirmation.append(el('div','dc-plan-row',x.name+' '+x.version+' • '+x.source+' • '+gib(x.reserve)))
   for(const x of plan.manual){const r=el('div','dc-plan-row',x.name+' — ручной шаг');r.append(button('Открыть сайт',()=>invoke('open',{id:x.id})));confirmation.append(r)}
   const start=button('Подтвердить и начать',async()=>{if(!plan||pending)return;const id=plan.planId;plan=null;await invoke('start',{planId:id})},'dc-primary');start.disabled=pending||!plan.install.length||busy;confirmation.append(start,button('Изменить выбор',()=>{plan=null;draw()}))
  }
  referenceList.replaceChildren();for(const x of state?.references||[]){const c=el('article','dc-reference'),b=button('Открыть источник',()=>invoke('open',{id:x.id}));b.disabled=pending||!state?.eligible;c.append(el('strong','',x.name),el('small','',x.description),b);referenceList.append(c)}
 }
 async function makePlan(){if(pending||!selected.size)return;pending=true;draw();try{plan=await api('prepare',{ids:[...selected]})}catch{report()}finally{pending=false;draw()}}
 const event=data=>{if(data?.kind==='download-center:change'&&data.downloadCenter&&!dead){state=data.downloadCenter;draw()}}
 const unsub=typeof subscribe==='function'?subscribe(event):null
 load()
 return {event,refresh:load,destroy(){dead=true;try{if(typeof unsub==='function')unsub()}catch{}root.remove()}}
}
