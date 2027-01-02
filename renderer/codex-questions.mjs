import './codex-questions.css'
export function mountQuestions({call,scope,composer,changed=()=>{}}){
 const host=document.createElement('section'),queue=new Map()
 host.className='nd-questions';host.hidden=true;host.setAttribute('aria-label','Агент ждёт ответа')
 composer.before(host)
 let shown=null
 const node=(tag,text,cls='')=>{const el=document.createElement(tag);el.className=cls;el.textContent=text;return el}
 const key=e=>JSON.stringify([e.profileId,e.root,e.chatId,e.turnId])
 function sync(focus=false){
  const s=scope()
  const e=s?.turnId&&[...queue.values()].find(x=>key(x)===key(s))
  if(e&&e===shown)return
  const returnFocus=host.contains(document.activeElement)
  host.replaceChildren();host.hidden=!e;shown=e||null
  changed(e?.blocking===true)
  if(!e){if(returnFocus)composer.querySelector('textarea,[contenteditable=true]')?.focus();return}
  const head=node('header',e.blocking?'Агент ждёт ответа':'Вопрос агента')
  const count=node('small',e.expiresAt?'До '+new Date(e.expiresAt).toLocaleTimeString('ru-RU'):'Codex')
  head.append(count);host.append(head)
  const form=node('form',''),body =node('div','','nd-q-body'),footer=node('footer','')
  form.autocomplete='off'
  const controls=e.questions.map((q,i)=>{
   const field=node('fieldset',''),legend=node('legend',q.header)
   field.append(legend,node('p',q.question))
   const options=[]
   for(const [index,o] of q.options.entries()){
    const label=node('label',''),radio=document.createElement('input')
    radio.type='radio';radio.name='q'+i;radio.value=String(index)
    radio.checked=e.choices[i]===index
    const caption=node('span',o.label)
    if(o.description)caption.append(node('small',o.description))
    label.append(radio,caption);field.append(label);options.push(radio)
    radio.onchange=()=>{e.choices[i]=index;validate()}
   }
   if(q.free){
    const custom=document.createElement('input')
    custom.type=q.isSecret?'password':'text';custom.placeholder=q.options.length?'Свой вариант':'Ответ'
    custom.setAttribute('aria-label',custom.placeholder+' · '+q.header)
    custom.autocomplete=q.isSecret?'new-password':'off';custom.maxLength=4000
    custom.value=e.custom[i]||''
    custom.oninput=()=>{e.custom[i]=custom.value;e.choices[i]=null;options.forEach(r=>r.checked=false);validate()}
    for(const radio of options)radio.addEventListener('change',()=>{e.custom[i]='';custom.value=''})
    field.append(custom)
   }
   body.append(field);return field
  })
  const error=node('small','','nd-q-error'),submit=node('button','Подтвердить ответ')
  error.setAttribute('role','status');submit.type='submit';footer.append(error,submit)
  const cancel=node('button','Отменить','nd-q-cancel')
  cancel.type='button';footer.append(cancel)
  form.append(body,footer);host.append(form)
  const values=()=>e.questions.map((q,i)=>q.options[e.choices[i]]?.label||e.custom[i]||'')
  function validate(){
   cancel.disabled=e.sending
   submit.disabled=e.sending||values().some(x=>!x.trim())
   submit.textContent=e.sending?'Жду подтверждения Codex…':'Подтвердить ответ'
   controls.forEach(f=>f.disabled=e.sending)
  }
  validate()
  cancel.onclick=ev=>respond(ev,true)
  form.onsubmit=ev=>respond(ev,false)
  async function respond(ev,abort){
   ev.preventDefault()
   if(!abort&&submit.disabled||e.sending||shown!==e||key(scope())!==key(e))return
   if(e.expiresAt&&Date.now()>=e.expiresAt){error.textContent='Время ответа истекло.';submit.disabled=true;return}
   const {profileId,root,chatId,turnId,id}=e
   e.sending=true;validate()
   try{
    const pin={profileId,root,chatId,turnId,id}
    const ok=abort?await call('question:cancel',pin):await call('question:answer',{...pin,values:values()})
    if(ok!==true)throw Error()
    e.custom=[];if(shown===e)body.querySelectorAll('input[type=password]').forEach(n=>n.value='')
   }catch{if(queue.has(id)){e.sending=false;error.textContent='Запрос изменился. Проверьте задачу.';validate()}}
  }
  form.onkeydown=ev=>{
   ev.stopPropagation()
   if(ev.key==='Escape'){ev.preventDefault();composer.querySelector('textarea,[contenteditable=true]')?.focus()}
   if(ev.key==='Enter'&&ev.target!==submit&&ev.target!==cancel){ev.preventDefault();if(!submit.disabled)submit.focus();else controls.find((f,i)=>!values()[i].trim())?.querySelector('input')?.focus()}
  }
  if(focus&&(document.activeElement===document.body||composer.contains(document.activeElement)&&!document.activeElement.value))host.querySelector('input')?.focus({preventScroll:true})
 }
 function event(e){
  if(e.kind==='question'&&!queue.has(e.id))queue.set(e.id,{...e,custom:[],choices:[],sending:false})
  if(e.kind==='question-end'&&queue.has(e.id)&&key(queue.get(e.id))===key(e))queue.delete(e.id)
  if(e.kind==='agent-work'&&e.phase==='end')for(const [id,q] of queue)if(q.turnId===e.turnId&&q.chatId===e.chatId&&q.root===e.root)queue.delete(id)
  sync(e.kind==='question')
 }
 return {sync,event,clear(){queue.clear();sync()}}
}
