// The reader owns the viewport until they explicitly return to the tail.
export function follow(view,content,button){
 let pinned=true,last=0,held=0,holdSeq=0
 function update(){
  button.hidden=pinned||view.scrollHeight<=view.clientHeight+4
 }
 function jump(){
  held=0;holdSeq++;pinned=true;view.scrollTop=view.scrollHeight;last=view.scrollTop;update()
 }
 function stick(){if(held){update();return}if(pinned&&view.clientHeight)jump();else update()}
 // Technical panel mutations must not invoke the tail-follow ResizeObserver.
 // Keep the user's visible anchor stable across synchronous and deferred paint.
 function preserve(action,anchor=null,{unpin=false}={}){
  if(typeof action!=='function')return
  const serial=++holdSeq,top=view.scrollTop,oldPinned=pinned
  const rect=view.getBoundingClientRect?.()
  const target=anchor&&view.contains(anchor)?anchor:Array.from(content.children||[]).find(x=>{const r=x.getBoundingClientRect?.();return r&&rect&&r.bottom>rect.top+2&&r.top<rect.bottom})
  const y=target?.getBoundingClientRect?.().top
  held=serial;if(unpin)pinned=false
  const restore=()=>{
   if(held!==serial)return
   if(target?.isConnected&&view.contains(target)&&Number.isFinite(y)){
    const delta=target.getBoundingClientRect().top-y
    if(Math.abs(delta)>1)view.scrollTop+=delta
   }else if(Math.abs(view.scrollTop-top)>1)view.scrollTop=top
   last=view.scrollTop;update()
  }
  let result
  try{result=action()}finally{
   restore()
   const frame=typeof requestAnimationFrame==='function'?requestAnimationFrame:cb=>setTimeout(cb,0)
   frame(()=>{if(held!==serial)return;restore();frame(()=>{if(held!==serial)return;restore();held=0;pinned=unpin?false:oldPinned;last=view.scrollTop;update()})})
  }
  return result
 }
 view.addEventListener('scroll',()=>{
  if(!view.clientHeight)return
  if(held){last=view.scrollTop;update();return}
  const gap=view.scrollHeight-view.clientHeight-view.scrollTop
  if(gap<=5)pinned=true
  else if(view.scrollTop<last||!pinned)pinned=false
  last=view.scrollTop;update()
 })
 view.addEventListener('wheel',e=>{if(held){held=0;holdSeq++}if(e.deltaY<0)pinned=false},{passive:true})
 button.onclick=jump
 const observer=new ResizeObserver(stick)
 observer.observe(content);observer.observe(view)
 return {jump,stick,preserve,get pinned(){return pinned}}
}
const names={Read:'Чтение',Write:'Запись',Edit:'Правки',MultiEdit:'Правки',Grep:'Поиск',Glob:'Поиск',Bash:'Команды',Agent:'Субагент',Task:'Субагент',WebSearch:'Веб-поиск'}
export function category(value){
 const [k,detail='']=value.split('  ')
 if(k==='Bash'&&/\b(test|pytest|vitest|jest|playwright)\b/.test(detail))return 'Тесты'
 return names[k]||k
}
export function groupStep(trail,value,id,make){
 const type=category(value)
 const rows=trail.steps??=new Map()
 if(value.startsWith('Результат  ')){
  const prev=id?rows.get(id):trail.latest
  if(prev&&!prev.querySelector('.outcome')){
   const status=value.slice('Результат  '.length).trim()
   const badge=document.createElement('b')
   badge.className='outcome'+(/Ошибка|Код (?!0$)/.test(status)?' failed':'')
   badge.textContent=status
   prev.firstChild.append(badge)
   if(id)rows.delete(id)
   return
  }
 }
 let group=trail.lastElementChild
 if(group.dataset.category!==type){
  group=document.createElement('details')
  group.dataset.category=type;group.className='stepGroup'
  const head=document.createElement('summary');group.append(head);trail.append(group)
 }
 const row=make(value)
 group.append(row);trail.latest=row
 if(id)rows.set(id,row)
 const n=group.childElementCount-1
 group.firstChild.textContent=type+(n>1?' × '+n:'')+'  ·  '+value.split('  ').slice(1).join(' ').slice(0,100)
 group.firstChild.hidden=n===1;group.open=n===1
 trail.count=(trail.count||0)+1
 trail.firstChild.children[1].textContent='Ход работы · '+trail.count+'  /  '+type
}
