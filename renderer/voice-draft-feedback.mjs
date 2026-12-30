// Visual acknowledgement of an actual authorized local composer write.
// No typing simulation, scheduled write, text duplication, or message sending.
const same=(a,b)=>!!a&&!!b&&['profileId','root','chatId'].every(k=>a[k]===b[k])
export function mountVoiceDraftFeedback({host,input,getScope,allowed=()=>true,duration=2400}){
 if(!host||!input)return {apply:()=>false,clear(){},sync(){}}
 const node=document.createElement('div')
 node.className='voice-draft-feedback';node.hidden=true
 node.setAttribute('role','status');node.setAttribute('aria-live','polite');node.setAttribute('aria-atomic','true')
 const dot=document.createElement('span');dot.className='voice-draft-dot';dot.setAttribute('aria-hidden','true')
 const label=document.createElement('span');node.append(dot,label);host.prepend(node)
 let active=null,timer=0
 function clear(){clearTimeout(timer);timer=0;active=null;node.hidden=true;node.removeAttribute('data-state');input.removeAttribute('data-voice-draft')}
 function valid(scope){return allowed()&&same(scope,getScope())}
 function sync(){if(active&&!valid(active))clear()}
 function apply(scope,prompt,write){
  clear()
  if(!valid(scope)||typeof prompt!=='string'||!prompt.trim()||typeof write!=='function')return false
  active={...scope};node.hidden=false;node.dataset.state='writing';label.textContent='Записываю поручение…';input.setAttribute('data-voice-draft','writing')
  try{
   write()
   if(!valid(scope)||input.value!==prompt){clear();return false}
   node.dataset.state='written';label.textContent='Поручение записано • не отправлено';input.setAttribute('data-voice-draft','written')
   timer=setTimeout(clear,duration)
   return true
  }catch(e){clear();throw e}
 }
 input.addEventListener('input',clear)
 return {apply,clear,sync}
}
