const office='oooreshnik/NeuroOffice'
const normalized=id=>id.trim().replace(/^https:\/\/github\.com\//i,'').replace(/\/$/,'').replace(/\.git$/i,'').toLowerCase()
export function target(prompt){
 if(!/(?:скачай|клонируй|склонируй|подключи|зайди|перейди|подготовь|открой|clone|checkout|download|импортируй)/i.test(prompt))return ''
 const link=prompt.match(/https:\/\/github\.com\/[\w-]+\/[\w.-]+/i)
 if(link)return link[0].replace(/[.]+$/,'')
 return /нейро[\s-]?офис|NeuroOffice/i.test(prompt)?office:''
}
export function githubUI({$,call,context,activate,open,notify,error}){
 const panel=$('githubPanel'),input=$('githubUrl'),setup=$('githubSetup'),submit=$('githubSubmit'),status=$('githubStatus'),cancel=$('githubCancel')
 let pending=false,forward=false,stopped=false
 function sync(){
  const {current}=context()
  $('githubLabel').textContent=current?.split('/')[1]||'GitHub'
  $('githubOpen').title=current?'Открыта рабочая копия '+current:'Подключить репозиторий GitHub'
 }
 function update(){
  const studio=normalized(input.value)===office.toLowerCase()
  $('githubPrep').hidden=!studio
  setup.checked=studio
  submit.disabled=!input.value.trim()
 }
 function show(id='',send=false){
  const {blocked,current}=context()
  if(blocked)return notify(blocked)
  if(panel.open)return
  forward=send
  input.value=id||current||''
  status.textContent=''
  submit.textContent=send?'Открыть и передать запрос':'Открыть проект'
  update();panel.showModal();input.select()
 }
 $('githubOpen').onclick=()=>show()
 $('githubProject').onclick=()=>{$('projectList').hidePopover();show()}
 $('githubOffice').onclick=()=>{input.value=office;update();input.focus()}
 input.oninput=update
 function close(){
  if(!pending)return panel.close()
  stopped=true;cancel.disabled=true;status.textContent='Останавливаю…'
  call('github:stop').catch(e=>notify(error(e)))
 }
 cancel.onclick=close
 panel.oncancel=e=>{e.preventDefault();close()}
 function busy(value){
  pending=value
  for(const node of [input,setup,submit,$('githubOffice')])node.disabled=value
  cancel.disabled=false;cancel.textContent=value?'Остановить':'Отмена'
  panel.classList.toggle('connecting',value)
 }
 $('githubForm').onsubmit=async e=>{
  e.preventDefault()
  if(pending)return
  stopped=false;busy(true)
  const draft=$('prompt').value
  try{
   if(!context().local)await activate()
   if(!context().local||stopped){status.textContent='Нужен локальный режим Codex';return}
   status.textContent='Подключаю GitHub…'
   const result=await call('github:open',{repo:input.value.trim(),prepare:setup.checked})
   if(stopped)return
   if(!await open(result.root))return
   sync()
   panel.close()
   $('prompt').value=draft;$('prompt').dispatchEvent(new Event('input'));$('prompt').focus()
   if(stopped)return notify('Проект открыт. Отправка запроса отменена.')
   if(result.warning)return notify('Проект открыт. '+result.warning)
   if(forward&&context().current===result.id&&normalized(target(draft))===normalized(result.id)&&context().signed)$('composer').requestSubmit()
   else notify(forward?'Проект открыт. Проверь вход в Codex и отправь черновик.':setup.checked?'Нейроофис открыт · Motion Studio готова':'Репозиторий открыт')
  }catch(e){status.textContent=stopped?'Подключение остановлено':error(e)}
  finally{busy(false)}
 }
 return {sync,progress:text=>{if(pending&&!stopped)status.textContent=text},intercept(prompt){
  const id=target(prompt)
  if(!id||normalized(id)===normalized(context().current||'')&&context().local)return false
  show(id,true);return true
 }}
}
