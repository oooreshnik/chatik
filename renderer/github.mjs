const office='oooreshnik/NeuroOffice'
const normalized=id=>id.trim().replace(/^https:\/\/github\.com\//i,'').replace(/\/$/,'').replace(/\.git$/i,'').toLowerCase()
export function githubUI({$,call,context,activate,open,notify,error}){
 const panel=$('githubPanel'),input=$('githubUrl'),setup=$('githubSetup'),submit=$('githubSubmit'),status=$('githubStatus'),cancel=$('githubCancel')
 let pending=false,stopped=false,studioBefore=false,phase='',started=0,timer=null
 const help=$('githubHelp')
 function showPhase(text){phase=text;status.textContent=pending&&started?text+' · '+Math.floor((Date.now()-started)/1000)+' с':text}
 async function waitStage(action,ms){let timer;try{return await Promise.race([Promise.resolve().then(action),new Promise(resolve=>{timer=setTimeout(()=>resolve(false),ms)})])}finally{clearTimeout(timer)}}
 const same=(a,b)=>a&&b&&['profileId','projectId','root','chatId'].every(k=>a[k]===b[k])
 function sync(){
  const {current}=context()
  $('githubLabel').textContent=current?.split('/')[1]||'GitHub'
  $('githubOpen').title=current?'Открыта рабочая копия '+current:'Подключить репозиторий GitHub'
 }
 function update(){
  const studio=normalized(input.value)===office.toLowerCase()
  $('githubPrep').hidden=!studio
  if(!studio)setup.checked=false
  else if(!studioBefore)setup.checked=false
  studioBefore=studio
  submit.disabled=!input.value.trim()
 }
 function show(){
  const {blocked,current}=context()
  if(blocked)return notify(blocked)
  if(panel.open)return
  studioBefore=false;setup.checked=false
  if(help)help.textContent=context().scope?.profileId!=='primary'?'Копия сохранится в папке этого профиля. Публичные репозитории доступны; для закрытых нужна отдельная авторизация, которой пока нет. Системные учётные данные не используются.':'Копия сохранится в «Документы / Chatik GitHub». Для закрытого репозитория заранее войдите через Git Credential Manager. Существующие файлы останутся на месте.'
  input.value=current||''
  status.textContent=''
  submit.textContent='Открыть проект'
  update();panel.showModal();input.select()
 }
 $('githubOpen').onclick=()=>show()
 $('githubProject').onclick=()=>{$('projectList').hidePopover();show()}
 $('githubOffice').onclick=()=>{input.value=office;update();input.focus()}
 input.oninput=update
 function close(){
  if(!pending)return panel.close()
  stopped=true;cancel.disabled=true;showPhase('Останавливаю…')
  call('github:stop').catch(e=>{showPhase('Не удалось подтвердить остановку. Ожидаю завершение операции…');notify(error(e))})
 }
 cancel.onclick=close
 panel.oncancel=e=>{e.preventDefault();close()}
 function busy(value){
  pending=value
  if(value){started=Date.now();timer=setInterval(()=>showPhase(phase),1000)}else{clearInterval(timer);timer=null;started=0;update()}
  for(const node of [input,setup,submit,$('githubOffice')])node.disabled=value
  if(!value)submit.disabled=!input.value.trim()
  cancel.disabled=false;cancel.textContent=value?'Остановить':'Отмена'
  panel.classList.toggle('connecting',value)
 }
 $('githubForm').onsubmit=async e=>{
  e.preventDefault()
  if(pending)return
  stopped=false;phase='Подключаю GitHub…';busy(true);showPhase(phase)
  const origin=context().scope
  try{
   if(!context().local){showPhase('Подтвердите включение локального режима Codex…');await waitStage(activate,45000)}
   if(stopped){status.textContent='Подключение остановлено';return}
   if(!context().local){status.textContent='Локальный режим Codex не подтверждён. Включите его и повторите подключение.';return}
   if(!same(origin,context().scope)){status.textContent='Проект или чат изменился. Повторите подключение.';return}
   showPhase('Подключаю GitHub…')
   const result=await call('github:open',{repo:input.value.trim(),prepare:setup.checked})
   if(stopped){status.textContent='Подключение остановлено';return}
   if(!same(origin,context().scope)){panel.close();return notify('Репозиторий сохранён. Откройте его из списка проектов вручную.') }
   showPhase('Открываю локальный проект…')
   const opened=await waitStage(()=>open(result.root),25000);if(!opened){status.textContent='Рабочая копия сохранена. Открытие не подтверждено; проверьте список проектов.';return}
   sync();panel.close()
   // This is a manual project operation only. Never copy or submit a chat draft.
   if(stopped)return notify('Проект открыт. Подключение уже завершилось.')
   if(result.warning)return notify('Проект открыт. '+result.warning)
   notify(setup.checked?'Нейроофис открыт · Motion Studio готова':'Репозиторий открыт')
  }catch(e){status.textContent=stopped?'Подключение остановлено':error(e)}
  finally{busy(false)}
 }
 return {sync,progress:text=>{if(pending&&!stopped)showPhase(text)}}
}
