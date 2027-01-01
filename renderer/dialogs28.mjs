const byId=id=>document.getElementById(id)

// Keep the approval request intact. Only display fields from this request and its source chat.
export function describePermission(request,chat){
 const {name,input:args}=request, input=args||{}
 const command=name==='Bash'||name==='Codex · Выполнение команды'
 const write=['Write','Edit','MultiEdit','Codex · Разрешение на запись'].includes(name)
 const changes=Array.isArray(input.changes)?input.changes:[]
 const destructive=changes.some(change=>change?.kind?.type==='delete')||
   command&&/(?:^|[\s;&|])(rm|rmdir|del|remove-item|erase|unlink|git\s+(clean|reset|restore))\b/i.test(input.command)
 const read=['Read','Glob','Grep'].includes(name)
 const network=input.network||['WebSearch','WebFetch'].includes(name)
 const extra=!!(input.permissions||input.grantRoot)
 const title=command?'Выполнить команду?':write?'Разрешить запись?':read?'Разрешить чтение?':'Разрешить действие?'
 const risk=destructive?'Возможны удаление файлов и потеря несохранённых изменений.':
  command?'Команда может изменить файлы, запустить программы или передать данные.':
  write?'Агент сможет создать, заменить или удалить файлы. Проверьте пути и изменения.':
  read?'Содержимое файлов может попасть в контекст агента. Проверьте, нет ли секретов.':
  'Проверьте все параметры и возможные последствия перед подтверждением.'
 byId('permissionTitle').textContent=title
 byId('toolName').textContent=name
 byId('permissionRisk').textContent=[risk,network?'Запрошен доступ к сети.':'',extra?'Проверьте дополнительные права.':''].filter(Boolean).join(' ')
 const facts=byId('permissionFacts')
 facts.replaceChildren()
 function fact(label,value){
  if(value==null||value==='')return
  const key=document.createElement('dt'),data=document.createElement('dd')
  key.textContent=label
  data.textContent=typeof value==='string'?value:JSON.stringify(value)
  data.dir='ltr'
  facts.append(key,data)
 }
 fact('Чат',chat?.title||request.chatId)
 const root=request.folder||request.root||chat?.root
 fact('Проект',root)
 if(input.cwd!==root)fact('Папка',input.cwd)
 fact('Команда',input.command)
 fact('Путь',input.file_path||input.path)
 fact('Файлы',changes.map(c=>c?.path).filter(Boolean).join('\n'))
 fact('Доступ',input.grantRoot)
 fact('Сеть',input.network||input.url)
 fact('Причина',input.reason)
 byId('permissionDetails').open=!!(destructive||extra||network||!facts.childElementCount||(!command&&!write&&!read)||command&&!input.command||write&&!changes.length&&!input.file_path&&!input.path)
}

function settingsNavigation(){
 const settings=byId('settings'),nav=settings.querySelector('.settings-tabs')
 const tabs=[...nav.querySelectorAll('[data-settings-tab]')]
 const compact=matchMedia('(max-width:680px)')
 const orient=()=>nav.setAttribute('aria-orientation',compact.matches?'horizontal':'vertical')
 compact.addEventListener('change',orient)
 orient()
 for(const tab of tabs){
  tab.id='prefs-'+tab.dataset.settingsTab
  byId(tab.getAttribute('aria-controls')).setAttribute('aria-labelledby',tab.id)
 }
 const sync=()=>{
  for(const tab of tabs)tab.tabIndex=tab.getAttribute('aria-selected')==='true'?0:-1
  settings.querySelector('.settings-content').scrollTop=0
 }
 sync()
 nav.addEventListener('click',e=>e.target.closest('[data-settings-tab]')?.focus())
 new MutationObserver(sync).observe(nav,{attributes:true,subtree:true,attributeFilter:['aria-selected']})
 new MutationObserver(()=>{
  if(settings.open&&document.activeElement===byId('closeSettings'))nav.querySelector('[aria-selected=true]')?.focus()
 }).observe(settings,{attributes:true,attributeFilter:['open']})
 nav.addEventListener('keydown',e=>{
  if(e.ctrlKey||e.altKey||e.metaKey)return
  const visible=tabs.filter(tab=>tab.getClientRects().length)
  const i=visible.indexOf(document.activeElement)
  if(i<0)return
  const next=({ArrowUp:i-1,ArrowLeft:i-1,ArrowRight:i+1,ArrowDown:i+1,Home:0,End:visible.length-1})[e.key]
  if(next==null)return
  e.preventDefault()
  const tab=visible[(next+visible.length)%visible.length]
  tab.focus()
  tab.click()
 })
}

function finderNavigation(){
 const finder=byId('finder'),query=byId('query'),results=byId('results')
 byId('closeFinder').onclick=()=>finder.close()
 new MutationObserver(()=>{
  const n=results.childElementCount
  byId('foundCount').textContent=n?'Чатов · '+n:''
  results.setAttribute('role',n?'group':'status')
 }).observe(results,{childList:true})
 finder.addEventListener('keydown',e=>{
  if(e.isComposing||e.altKey||e.ctrlKey||e.metaKey||!['ArrowDown','ArrowUp','Enter'].includes(e.key))return
  const list=[...results.querySelectorAll('button')]
  const i=list.indexOf(e.target)
  if(!list.length||i<0&&e.target!==query)return
  if(e.key==='Enter'){if(e.target===query){e.preventDefault();list[0].click()}return}
  e.preventDefault()
  const n=i<0&&e.key==='ArrowUp'?list.length-1:i+(e.key==='ArrowDown'?1:-1)
  const target=list[n]||query
  target.focus()
 })
}

// Provider reset timestamps are absolute milliseconds. Never infer usage from missing data.
function resetTimes(){
 const limits=byId('limits'),bars=byId('bars')
 let timer
 function refresh(){
  clearTimeout(timer)
  if(!limits.open)return
  for(const node of bars.querySelectorAll('[data-reset-at]')){
   const date=new Date(Number(node.dataset.resetAt))
   if(!Number.isFinite(date.getTime()))continue
   const mins=Math.ceil((date-Date.now())/60000)
   const countdown=mins>0?'Через '+(mins>=60?Math.floor(mins/60)+' ч ':'')+mins%60+' мин':'Время сброса прошло · обновите данные'
   node.title=date.toUTCString()
   node.dataset.countdown=countdown
   node.setAttribute('aria-label',node.textContent+'. '+countdown)
  }
  timer=setTimeout(refresh,30000)
 }
 new MutationObserver(refresh).observe(limits,{attributes:true,attributeFilter:['open']})
 new MutationObserver(refresh).observe(bars,{childList:true})
}

export function initDialogs28(){
 settingsNavigation()
 finderNavigation()
 resetTimes()
}
