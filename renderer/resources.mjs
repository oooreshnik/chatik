const formatter=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:1})
const number=n=>formatter.format(n)
const valid=n=>Number.isFinite(n)&&n>=0
export const memory=n=>!valid(n)?'—':n>=1073741824?number(n/1073741824)+' ГБ':Math.round(n/1048576)+' МБ'
export const cpu=n=>valid(n)?number(n)+'%':'—'
export const time=n=>!valid(n)?'—':Math.floor(n/3600)+' ч '+Math.floor(n/60)%60+' мин '+Math.floor(n%60)+' с'
export function monitor(api){
 const id=n=>document.getElementById(n),box=id('resources'),button=id('resourcesToggle'),list=id('resourceAgents')
 let timer,busy=false,active=false
 function row(title,detail){
  const node=document.createElement('div'),b=document.createElement('b'),span=document.createElement('span')
  b.textContent=title;span.textContent=detail;node.append(b,span);return node
 }
 async function refresh(){
  if(!active||document.hidden||busy)return
  busy=true
  try{
   const detail=box.matches(':popover-open'),s=await api.resources(detail)
   if(!active)return
   button.hidden=false
   id('resourceRam').textContent=memory(s.ram);id('resourceCpu').textContent=cpu(s.cpu)
   button.title='Ресурсы Чатика · RAM '+memory(s.ram)+' · CPU '+cpu(s.cpu)
   if(!box.matches(':popover-open'))return
   id('resourceApp').textContent='PID '+s.pid+' · процессов '+s.count+' · '+time(s.uptime)
   id('resourceTotal').textContent=memory(s.ram)+' · '+cpu(s.cpu)
   if(!s.trees){list.textContent='Измеряю…';return}
   const scroll=list.scrollTop,open=new Set([...list.querySelectorAll('details[open]')].map(d=>d.dataset.pid))
   const focus=list.contains(document.activeElement)?document.activeElement.parentElement.dataset.pid:null
   const content=document.createDocumentFragment()
   for(const g of s.trees){
    const d=document.createElement('details'),head=document.createElement('summary')
    d.dataset.pid=String(g.pid);d.open=open.has(d.dataset.pid)
    head.append(row(g.provider+' · PID '+g.pid,memory(g.ram)+' · '+cpu(g.cpu)))
    const note=document.createElement('small');note.textContent='Дерево · процессов '+g.processes.length+' · '+time(g.seconds)
    head.append(note);d.append(head)
    for(const p of g.processes)d.append(row((p.pid===g.pid?'Основной ':'↳ ')+'PID '+p.pid,memory(p.ram)+' · '+cpu(p.cpu)))
    content.append(d)
   }
   list.replaceChildren(content)
   if(s.unavailable)list.append('Часть метрик недоступна.')
   else if(!s.trees.length)list.textContent='Нет активных локальных агентов'
   if(focus)list.querySelector('details[data-pid="'+focus+'"] summary')?.focus({preventScroll:true})
   list.scrollTop=scroll
  }catch{button.hidden=true;box.hidePopover()}finally{busy=false}
 }
 function schedule(){
  clearInterval(timer)
  if(active&&!document.hidden){refresh();timer=setInterval(refresh,3500)}
 }
 box.addEventListener('toggle',e=>{if(e.newState==='open'){list.textContent='Измеряю…';schedule()}})
 document.addEventListener('visibilitychange',schedule)
 const layout=id('workbench').closest('.layout')
 function sync(){active=!layout.hidden&&!layout.inert;if(!active){button.hidden=true;box.hidePopover();list.replaceChildren()}schedule()}
 new MutationObserver(sync).observe(layout,{attributes:true,attributeFilter:['hidden','inert']})
 sync()
}
