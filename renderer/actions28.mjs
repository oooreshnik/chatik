// The palette delegates to the existing controls. No extra IPC or persisted command history.
const entries=[
 ['new','Новый чат','SquarePen','Ctrl N'],['search','Поиск по чатам','Search','Ctrl K'],
 ['selectProject','Сменить проект','Folder'],['githubOpen','Открыть с GitHub','GitBranch'],
 ['files','Файлы проекта','FolderTree'],['together','Чат и код рядом','Columns2','Ctrl Alt E'],
 ['toggleTerm','Терминал','Terminal','Ctrl `'],['modeCatalogOpen','Каталог рабочих пространств','LayoutGrid'],
 ['windOpen','Команда Windsurf','Cloud'],['openOffice','Чатик Офис · Таблицы','Sheet'],
 ['toolsButton','Инструменты и загрузки','Layers'],['alarmOpen','Будильник','AlarmClock'],
 ['commandCenter','Командный центр','Activity'],['notificationOpen','Уведомления','Bell'],
 ['cloudChat','Облачный чат','Cloud'],['meters','Лимиты и расход','Gauge'],
 ['network','Проверка прокси и браузер','Globe'],['theme','Сменить тему','Sun'],
 ['releaseHistoryOpen','История версий','Clock3'],['openSettings','Настройки','Settings2']
]
const visible=b=>b&&!b.disabled&&!b.closest('[inert],[hidden]')&&b.checkVisibility({visibilityProperty:true})
const normalize=s=>s.toLocaleLowerCase('ru').replaceAll('ё','е').trim()
export function installActions(icon){
 const byId=id=>document.getElementById(id),opener=byId('quickActions')
 const dialog=document.createElement('dialog')
 dialog.id='actionPalette'
 dialog.setAttribute('aria-label','Быстрые команды')
 dialog.innerHTML=`<div class="action-query"><input type="search" role="combobox" aria-label="Поиск команды" aria-controls="actionResults" aria-autocomplete="list" aria-expanded="true" placeholder="Найти команду…" autocomplete="off" autofocus><button type="button" aria-label="Закрыть">Esc</button></div>
 <div id="actionResults" role="listbox" aria-label="Доступные команды"></div>
 <p role="status" hidden>Команд не найдено. Попробуйте другое название.</p>`
 document.body.append(dialog)
 const input=dialog.querySelector('input'),list=byId('actionResults')
 input.before(icon('Search'))
 let index=0,rows=[]
 function select(i){
  if(!rows.length)return
  list.children[index]?.setAttribute('aria-selected','false')
  index=(i+rows.length)%rows.length
  const row=list.children[index]
  row.setAttribute('aria-selected','true')
  input.setAttribute('aria-activedescendant',row.id)
  row.scrollIntoView({block:'nearest'})
 }
 function render(){
  const words=normalize(input.value).split(/\s+/)
  rows=entries.filter(([id,label])=>visible(byId(id))&&words.every(w=>normalize(label).includes(w)))
  input.removeAttribute('aria-activedescendant')
  list.replaceChildren(...rows.map(([id,label,glyph,key])=>{
   const row=document.createElement('div')
   row.id='action-'+id
   row.setAttribute('role','option')
   row.append(icon(glyph),label)
   if(key){const k=document.createElement('kbd');k.textContent=key;row.append(k)}
   return row
  }))
  dialog.querySelector('p').hidden=!!rows.length
  select(0)
 }
 function run(i){
  if(!rows[i])return
  const button=byId(rows[i][0])
  if(!visible(button)){render();return}
  dialog.close()
  button.click()
 }
 opener.onclick=()=>{
  if(document.querySelector('dialog[open]')||opener.closest('[inert],[hidden]'))return
  input.value=''
  dialog.showModal()
  render()
  input.focus()
 }
 dialog.querySelector('button').onclick=()=>dialog.close()
 list.onclick=e=>{
  const option=e.target.closest('[role=option]')
  if(option)run([...list.children].indexOf(option))
 }
 input.oninput=render
 input.onkeydown=e=>{
  if(e.isComposing)return
  if(e.key==='Escape'){e.preventDefault();dialog.close();return}
  if(e.key==='Enter'){e.preventDefault();run(index);return}
  if(['ArrowDown','ArrowUp'].includes(e.key)){e.preventDefault();select(index+(e.key==='ArrowDown'?1:-1))}
 }
}
