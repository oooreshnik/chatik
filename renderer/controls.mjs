import {createElement,Check,TriangleAlert,Clock3,Trash2,ShieldCheck,Download,RefreshCw,MessageCircleQuestion,Leaf,Layers,Orbit,Sparkles,Bot,Code2,LockKeyhole,FilePenLine} from 'lucide'
const glyph=i=>createElement(i,{width:17,height:17,'stroke-width':1.8})
const make=(tag,cls,text='')=>{const x=document.createElement(tag);x.className=cls;x.textContent=text;return x}
const info={
 model:{auto:[Sparkles,'По настройкам Claude Code'],sonnet:[Layers,'Для повседневных задач'],opus:[Orbit,'Для сложных задач'],haiku:[Leaf,'Для быстрых ответов']},
 agent:{claude:[Bot,'Claude Code CLI'],codex:[Code2,'OpenAI Codex CLI']},
 effort:{'':[Sparkles,'Выбор модели'],low:[Leaf,'Меньше рассуждений'],medium:[Layers,'Баланс глубины и скорости'],high:[Orbit,'Больше рассуждений']},
 access:{read:[LockKeyhole,'Без изменений проекта'],write:[FilePenLine,'Файлы и команды в рабочей папке']}
}
let active,answer
export const deciding=()=>!!answer
export function decide(title,body,ok='Продолжить',kind='normal'){
 if(answer)return Promise.resolve(false)
 active?.close()
 const d=make('dialog','ndDecision '+kind)
 d.id='decision'
 d.setAttribute('aria-labelledby','decisionTitle');d.setAttribute('aria-describedby','decisionBody')
 const heading=make('h2','',title);heading.id='decisionTitle'
 const copy=make('p','',body);copy.id='decisionBody'
 const sign=make('div','decisionIcon')
 sign.append(glyph(({danger:TriangleAlert,delete:Trash2,schedule:Clock3,access:ShieldCheck,download:Download,replace:RefreshCw})[kind]||MessageCircleQuestion))
 const buttons=make('div','decisionBtns')
 const cancel=make('button','','Отмена'),go=make('button','primary',ok)
 go.id='decisionOK';cancel.id='decisionCancel';cancel.autofocus=true
 if(kind!=='notice')buttons.append(cancel)
 buttons.append(go)
 d.append(sign,heading,copy,buttons);document.body.append(d)
 return new Promise(resolve=>{
  answer=value=>{answer=null;d.close();d.remove();resolve(value)}
  d.oncancel=e=>{e.preventDefault();answer(false)}
  cancel.onclick=()=>answer(false);go.onclick=()=>answer(true)
  d.showModal()
 })
}
export function controls(){
 const match=t=>t?.matches?.('select:not([multiple])')&&!t.disabled&&t.size<=1
 function open(s){
  if(active?.s===s){active.close();return}
  active?.close()
  const opts=Array.from(s.options).filter(x=>!x.hidden)
  if(!opts.length||!s.getClientRects().length)return
  const p=make('div','ndPicker')
  p.id='ndPicker';p.setAttribute('popover','manual')
  const label=s.getAttribute('aria-label')||s.title||'Выберите вариант'
  p.setAttribute('aria-label',label);p.setAttribute('role','listbox')
  const title=make('div','ndPickerTitle',label)
  p.append(title)
  const rows=[]
  let index=-1,typed='',last=0
  function move(i,scroll=true){
   if(!rows[i]||opts[i].disabled||index===i)return
   if(rows[index])rows[index].classList.remove('hot')
   index=i;rows[i].classList.add('hot')
   s.setAttribute('aria-activedescendant',rows[i].id)
   if(scroll)rows[i].scrollIntoView({block:'nearest'})
  }
  function close(){
   if(active?.s!==s)return
   observer.disconnect();active=null
   s.setAttribute('aria-expanded','false');s.removeAttribute('aria-activedescendant');s.removeAttribute('aria-controls')
   p.remove()
  }
  function pick(i){
   if(s.disabled||!opts[i]||opts[i].disabled||!s.contains(opts[i]))return close()
   const changed=s.selectedIndex!==opts[i].index
   s.selectedIndex=opts[i].index;close()
   if(changed)for(const e of ['input','change'])s.dispatchEvent(new Event(e,{bubbles:true}))
  }
  opts.forEach((opt,i)=>{
   const row=make('div','ndChoice');row.id='ndChoice'+i
   row.setAttribute('role','option');row.setAttribute('aria-selected',String(opt.selected))
   row.setAttribute('aria-disabled',String(opt.disabled))
   const detail=info[s.id]?.[opt.value]
   if(Array.isArray(detail))row.append(glyph(detail[0]))
   const name=make('div','ndChoiceName',opt.label)
   if(opt.dataset.caption)name.append(make('small','',opt.dataset.caption))
   else if(Array.isArray(detail))name.append(make('small','',detail[1]))
   row.append(name)
   if(opt.selected)row.append(glyph(Check))
   row.onpointermove=()=>move(i,false)
   row.onmousedown=e=>e.preventDefault()
   row.onclick=()=>pick(i)
   rows.push(row);p.append(row)
  })
  function key(e){
   if(e.key==='Tab'){close();return}
   if(e.ctrlKey||e.metaKey)return
   e.preventDefault();e.stopPropagation()
   if(e.key==='Escape')return close()
   if(['Enter',' '].includes(e.key))return pick(index)
   const reverse=['ArrowUp','End'].includes(e.key)
   if(['Home','End','ArrowDown','ArrowUp'].includes(e.key)){
    let j=['Home','End'].includes(e.key)?(reverse?0:-1):index
    for(let n=0;n<opts.length;n++){
     j=(j+(reverse?-1:1)+opts.length)%opts.length
     if(!opts[j].disabled)return move(j)
    }
   }else if(e.key.length===1){
    const time=Date.now();typed=(time-last>700?'':typed)+e.key.toLowerCase();last=time
    move(opts.findIndex(o=>!o.disabled&&o.label.toLowerCase().startsWith(typed)))
   }
  }
  s.focus({preventScroll:true})
  const host=s.closest('dialog')||document.body
  host.append(p);p.showPopover()
  const r=s.getBoundingClientRect(),above=r.top-18,below=innerHeight-r.bottom-18
  p.style.minWidth=Math.min(innerWidth-24,Math.max(194,r.width))+'px'
  const up=below<p.offsetHeight&&above>below
  p.style.maxHeight=Math.min(410,Math.max(80,up?above:below))+'px'
  p.style.left=Math.max(10,Math.min(innerWidth-p.offsetWidth-10,r.right-p.offsetWidth))+'px'
  p.style.top=(up?r.top-p.offsetHeight-7:r.bottom+7)+'px'
  s.setAttribute('aria-controls',p.id);s.setAttribute('aria-expanded','true')
  const observer=new MutationObserver(()=>{if(s.disabled||s.hidden||host.tagName==='DIALOG'&&!host.open||!s.isConnected||!s.getClientRects().length)close()})
  observer.observe(host,{attributes:true,childList:true,subtree:true,attributeFilter:['disabled','hidden','open']})
  active={s,p,close,key}
  move(opts.findIndex(x=>x.selected&&!x.disabled))
  if(index<0)move(opts.findIndex(x=>!x.disabled))
 }
 document.addEventListener('pointerdown',e=>{if(active&&active.s!==e.target&&!active.p.contains(e.target))active.close()},true)
 document.addEventListener('mousedown',e=>{
  if(match(e.target)&&e.button===0){e.preventDefault();open(e.target)}
 },true)
 document.addEventListener('click',e=>{if(match(e.target)){e.preventDefault();if(!e.detail)open(e.target)}},true)
 document.addEventListener('keydown',e=>{
  if(active)return active.key(e)
  if(match(e.target)&&!e.ctrlKey&&!e.metaKey&&(e.key.length===1||['Enter','ArrowDown','ArrowUp','Home','End','F4'].includes(e.key))){
   e.preventDefault();e.stopPropagation();open(e.target)
   if(e.key.length===1&&e.key!==' ')active?.key(e)
  }
 },true)
 document.addEventListener('focusin',e=>{if(active&&active.s!==e.target&&!active.p.contains(e.target))active.close()},true)
 document.addEventListener('scroll',e=>{if(active&&!active.p.contains(e.target))active.close()},true)
 for(const evt of ['resize','blur'])window.addEventListener(evt,()=>active?.close())
}
