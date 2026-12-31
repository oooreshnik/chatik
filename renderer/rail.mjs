// The file tree has one owner. Moving the original node preserves expansion,
// filters, drag handlers and the current file across sidebar switches.
export function mountRail({$,layout,icon,treeOpen}){
 const rail=$('rail'),tree=$('treePanel'),slot=$('sideTree')
 const anchor=document.createComment('right file tree')
 tree.before(anchor)
 function tab(files){
  if(files&&layout.classList.contains('noleft'))compact(false)
  if(files){
   slot.append(tree)
   treeOpen(false)
  }else if(tree.parentElement===slot)anchor.after(tree)
  slot.hidden=!files
  $('sessions').hidden=files
  $('chatTab').setAttribute('aria-pressed',String(!files))
  $('fileTab').setAttribute('aria-pressed',String(files))
 }
 function compact(value){
  if(value)tab(false)
  layout.classList.toggle('noleft',value)
  $('collapse').title=value?'Развернуть панель · Ctrl B':'Свернуть панель · Ctrl B'
  $('collapse').setAttribute('aria-expanded',String(!value))
  localStorage.setItem('ndCompactRail',value?'1':'0')
 }
 $('chatTab').onclick=()=>tab(false)
 $('fileTab').onclick=()=>tab(true)
 $('collapse').onclick=()=>compact(!layout.classList.contains('noleft'))
 $('expand').onclick=()=>{treeOpen(false);compact(false)}
 $('recentDock').onclick=()=>{compact(false);tab(false)}
 $('fileDock').onclick=()=>tab(true)
 $('files').onclick=()=>{
  const move=!slot.hidden
  if(move)tab(false)
  treeOpen(move||layout.classList.contains('noright'),true)
 }
 $('hideTree').onclick=()=>{if(slot.hidden)treeOpen(false,true);else tab(false)}
 for(const id of ['new','search'])$(id).addEventListener('click',()=>tab(false),true)
 function menu(trigger,panel,up=false){
  const button=$(trigger),pop=$(panel)
  button.setAttribute('aria-controls',panel)
  button.setAttribute('aria-expanded','false')
  button.setAttribute('aria-haspopup','dialog')
  function place(){
   if(!pop.matches(':popover-open'))return
   const r=button.getBoundingClientRect(),dock=layout.classList.contains('noleft')
   const card=(panel==='projectMenu'||panel==='projectList')?rail.querySelector('.projectCard')?.getBoundingClientRect():null
   const railBox=rail.getBoundingClientRect(),anchorBox=card||r
   const gap=6,pad=8,side=railBox.right+gap
   let x=dock?side:card?card.left:railBox.left+10
   let y=dock?r.top:up?r.top-pop.offsetHeight-gap:anchorBox.bottom+gap
   if(card&&!dock){
    pop.style.removeProperty('max-height')
    pop.style.width=(panel==='projectList'?Math.min(Math.max(320,card.width),innerWidth-2*pad):Math.max(160,Math.min(235,card.width)))+'px'
    const free=innerHeight-anchorBox.bottom-gap-pad
    if(free<pop.offsetHeight&&side+pop.offsetWidth<=innerWidth-pad){x=side;y=anchorBox.top}
    else if(free<pop.offsetHeight&&free>=72){pop.style.maxHeight=free+'px'}
    else if(free<72){y=Math.max(pad,anchorBox.top-pop.offsetHeight-gap)}
   }
   pop.style.left=Math.max(pad,Math.min(x,innerWidth-pop.offsetWidth-pad))+'px'
   pop.style.top=Math.max(pad,Math.min(y,innerHeight-pop.offsetHeight-pad))+'px'
   pop.style.visibility='visible'
  }
  pop.addEventListener('toggle',()=>{const open=pop.matches(':popover-open');button.setAttribute('aria-expanded',String(open));if(open)place();else{pop.style.removeProperty('visibility');pop.style.removeProperty('width');pop.style.removeProperty('max-height')}})
  button.popoverTargetElement=pop
  pop.addEventListener('beforetoggle',e=>{if(e.newState==='open'){pop.style.visibility='hidden';requestAnimationFrame(place)}})
  pop.addEventListener('click',e=>{if(e.target.closest('button'))pop.hidePopover()},true)
  window.addEventListener('resize',place)
  rail.addEventListener('scroll',place)
  pop.addEventListener('keydown',e=>{
   if(!['ArrowDown','ArrowUp'].includes(e.key))return
   const choices=[...pop.querySelectorAll('button:not(:disabled)')].filter(x=>x.offsetWidth)
   const n=choices.indexOf(document.activeElement)
   e.preventDefault();choices[(n+(e.key==='ArrowDown'?1:-1)+choices.length)%choices.length]?.focus()
  })
  button.addEventListener('keydown',e=>{
   if(e.key==='ArrowDown'||e.key==='ArrowUp'){
    e.preventDefault();if(!pop.matches(':popover-open'))pop.showPopover();place()
    const choices=[...pop.querySelectorAll('button:not(:disabled)')].filter(x=>x.offsetWidth)
    choices.at(e.key==='ArrowUp'?-1:0)?.focus()
   }
  })
 }
 $('localStatus').onclick=()=>$('roomOpen').click()
 menu('selectProject','projectList')
 menu('projectMore','projectMenu')
 menu('toolsButton','toolsMenu',true)
 const sel=$('ndWorkMode'),wrap=sel.closest('.nd-work-modes')
 $('toolsMenu').append(wrap.querySelector('.nd-library-btn'))
 $('modeSlot').prepend(wrap)
 const mark=document.createElement('span')
 mark.className='modeMark';wrap.prepend(mark)
 const sync=()=>mark.replaceChildren(icon(({code:'Braces',game:'Gamepad2',slides:'Presentation'})[sel.value]||'Layers'))
 new MutationObserver(sync).observe(sel,{childList:true,attributes:true})
 sel.addEventListener('change',sync);sync()
 compact(localStorage.getItem('ndCompactRail')==='1')
 return {tab,compact}
}
