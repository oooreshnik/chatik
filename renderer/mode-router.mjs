import './mode-router.css'
import manifest from '../main/mode-manifest.js'
const e=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text)n.textContent=text;return n}
export function mountModeRouter({prompt,allowed,getMode,getNeurooffice,scope,select,openCatalog}){
 if(!prompt)return null
 const host=e('div','mode-router-hint'),label=e('strong'),note=e('small'),apply=e('button','','Выбрать режим'),dismiss=e('button','mr-dismiss','Продолжить в чате')
 host.hidden=true;host.setAttribute('role','status');apply.type=dismiss.type='button';host.append(label,note,apply,dismiss);prompt.before(host)
 let latest=null,discard='',timer=0,busy=false
 const stamp=()=>JSON.stringify([scope?.(),prompt.value,getMode?.()])
 function clear(){clearTimeout(timer);latest=null;discard='';host.hidden=true}
 function refresh(){
  if(!allowed?.()||busy){host.hidden=true;return}
  const key=stamp()
  if(key===discard){host.hidden=true;return}
  const choices=manifest.suggest({text:prompt.value,currentMode:getMode?.(),neuroofficeEnabled:getNeurooffice?.()===true})
  const row=choices[0]
  host.querySelectorAll('.mr-alternative').forEach(b=>b.remove())
  if(!row||discard===JSON.stringify(scope?.())){host.hidden=true;latest=null;return}
  latest={row,key};host.hidden=false;host.dataset.state=row.state
  label.textContent=choices.length>1?'С чего начать?':row.label
  note.textContent=choices.length>1?'В запросе несколько задач. Выберите первую.':row.reason
  apply.textContent=choices.length>1?row.label:'Открыть мастерскую';apply.disabled=false
  for(const other of choices.slice(1)){
   const b=e('button','mr-alternative',other.label);b.type='button';b.onclick=()=>{if(stamp()===key&&!busy){latest={row:other,key};apply.click()}}
   dismiss.before(b)
  }
 }
 function schedule(){if(!prompt.value.trim())discard='';clearTimeout(timer);timer=setTimeout(refresh,260)}
 prompt.addEventListener('input',schedule)
 dismiss.onclick=()=>{discard=JSON.stringify(scope?.());host.hidden=true}
 apply.onclick=async()=>{
  if(!latest||latest.key!==stamp()||!allowed?.()||busy){refresh();return}
  const x=latest
  if(x.row.state!=='available'){openCatalog?.();return}
  busy=true;apply.disabled=true
  try{const accepted=await select?.(x.row.modeId,{draft:prompt.value,scope:scope?.()});if(accepted)clear()}catch{note.textContent="Не удалось сменить режим. Проверьте проект и занятость чата.";discard=JSON.stringify(scope?.())}
  finally{busy=false;refresh()}
 }
 return {refresh,clear,destroy(){clear();prompt.removeEventListener('input',schedule);host.remove()}}
}
