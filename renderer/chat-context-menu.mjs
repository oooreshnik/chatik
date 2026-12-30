// Context menu is a UI affordance, not execution authority; callers revalidate scope.
export function mountChatContextMenu({doc=document,win=window,onRename,onDelete,canAct=()=>true,onError=()=>{}}){
 let active=null
 function close(restore=false){
  if(!active)return
  const {menu,trigger}=active;active=null
  trigger.setAttribute('aria-expanded','false');menu.remove()
  if(restore&&trigger.isConnected)trigger.focus({preventScroll:true})
 }
 function open(event,trigger,target,keyboard=false){
  event.preventDefault();event.stopPropagation()
  close()
  if(!trigger.isConnected)return
  const menu=doc.createElement('div')
  menu.className='chat-context-menu';menu.setAttribute('role','menu');menu.setAttribute('aria-label','Действия с чатом')
  const rows=[]
  for(const [text,handler,danger] of [['Переименовать',onRename,false],['Удалить',onDelete,true]]){
   const b=doc.createElement('button');b.type='button';b.textContent=text;b.setAttribute('role','menuitem');b.tabIndex=-1
   if(danger)b.classList.add('danger')
   b.disabled=!canAct(target);b.title=b.disabled?'Сначала завершите текущую работу':''
   b.addEventListener('click',()=>{
    if(!active||active.target!==target||!canAct(target))return close(true)
    close(true);Promise.resolve().then(()=>handler(target)).catch(onError)
   });rows.push(b);menu.append(b)
  }
  doc.body.append(menu);trigger.setAttribute('aria-expanded','true');active={menu,trigger,target}
  const box=trigger.getBoundingClientRect(),width=menu.offsetWidth,height=menu.offsetHeight
  const x=keyboard?box.left:event.clientX,y=keyboard?box.bottom:event.clientY
  menu.style.left=Math.max(6,Math.min(x,win.innerWidth-width-6))+'px'
  menu.style.top=Math.max(6,Math.min(y,win.innerHeight-height-6))+'px'
  function move(index){const enabled=rows.filter(b=>!b.disabled);if(enabled.length)enabled[(index+enabled.length)%enabled.length].focus({preventScroll:true})}
  menu.addEventListener('keydown',e=>{
   const enabled=rows.filter(b=>!b.disabled),idx=enabled.indexOf(doc.activeElement)
   if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close(true)}
   else if(e.key==='Tab'){close(true)}
   else if(['ArrowDown','ArrowUp','Home','End'].includes(e.key)){e.preventDefault();e.stopPropagation();move(e.key==='Home'?0:e.key==='End'?enabled.length-1:e.key==='ArrowDown'?idx+1:idx-1)}
  })
  if(rows.some(b=>!b.disabled))move(0);else {menu.tabIndex=-1;menu.focus({preventScroll:true})}
 }
 function bind(row,trigger,target){
  trigger.setAttribute('aria-haspopup','menu');trigger.setAttribute('aria-expanded','false')
  row.addEventListener('contextmenu',e=>open(e,trigger,target))
  trigger.addEventListener('keydown',e=>{if(e.key==='ContextMenu'||(e.shiftKey&&e.key==='F10'))open(e,trigger,target,true)})
 }
 doc.addEventListener('pointerdown',e=>{if(active&&!active.menu.contains(e.target))close(false)},true)
 doc.addEventListener('scroll',e=>{if(active&&!active.menu.contains(e.target))close(false)},true)
 win.addEventListener('resize',()=>close(true))
 win.addEventListener('blur',()=>close(false))
 return {bind,close}
}
