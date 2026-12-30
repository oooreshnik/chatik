// Chat-owned indicator; renderer has no authority, never stores URL/page contents.
import './ego-chat-badge.css'
export function mountEgoChatBadge(host,{call,getScope,notify=()=>{},openPanel=()=>{}}){
 const wrap=document.createElement('span');wrap.className='ego-chat-badge';wrap.hidden=true
 const label=document.createElement('button');label.type='button';label.className='ego-chat-badge-label';label.textContent='Ego Browser';label.title='Внешняя сессия Ego Browser; общие cookies Ego Default, отдельная от защищённого маршрута Nest';label.onclick=openPanel
 const x=document.createElement('button');x.type='button';x.className='ego-chat-badge-close';x.textContent='×';x.title='Закрыть сессию Ego текущего чата';x.setAttribute('aria-label',x.title)
 wrap.append(label,x);host.append(wrap)
 let revision=0,dead=false,closing=false,visible=false,timer=null
 const key=()=>{const s=getScope();return s&&typeof s.chatId==='string'&&typeof s.root==='string'?JSON.stringify([s.chatId,s.root]):null}
 function clear(){revision++;visible=false;wrap.hidden=true;x.disabled=true;clearTimeout(timer);timer=null}
 async function refresh(){
  if(dead)return
  const k=key(),id=++revision;clearTimeout(timer);timer=null
  if(!k){clear();return}
  try{
   const s=await call('integrations:ego-state',{})
   if(dead||id!==revision||key()!==k)return
   visible=s?.owned===true&&s?.connected===true
   wrap.hidden=!visible;x.disabled=!visible||closing
   if(visible)timer=setTimeout(refresh,4000)
  }catch{if(id===revision&&!dead)clear()}
 }
 x.onclick=async()=>{
  if(dead||closing||!visible)return
  const k=key();closing=true;x.disabled=true
  try{
   const result=await call('integrations:ego-disconnect',{})
   if(dead||k!==key())return
   if(result?.cleanupConfirmed===false)notify('Доступ Ego отозван, закрытие внешней вкладки не подтверждено.')
   else notify('Сессия Ego закрыта.')
  }catch{if(!dead&&k===key())notify('Не удалось подтвердить закрытие Ego.')}
  finally{closing=false;void refresh()}
 }
 return {refresh,clear,dispose(){dead=true;clear();wrap.remove()}}
}
