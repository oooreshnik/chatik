// Independent view and draft state. ID-scoped events are never applied to a different chat.
export function chatActivity(){
 const turns=new Map(),byChat=new Map(),drafts=new Map(),status=new Map()
 const key=(root,id)=>id||'landing:'+root
 function remember(root,id,value){drafts.set(key(root,id),value)}
 function restore(root,id){return drafts.get(key(root,id))||{text:'',files:[],queue:[],paused:false,steering:false}}
 function register(t){turns.set(t.id,t);byChat.set(t.chatId,t.id);status.set(t.chatId,{turnId:t.id,status:'preparing',active:false,provider:t.provider,label:t.label});return t}
 function forget(t){if(turns.get(t.id)!==t)return;turns.delete(t.id);if(byChat.get(t.chatId)===t.id)byChat.delete(t.chatId)}
 function event(e){
  if(e.kind!=='agent-work'||!e.turnId||!e.chatId)return false
  const old=status.get(e.chatId)
  if(old?.turnId===e.turnId&&['completed','cancelled','error'].includes(old.status))return false
  if(old?.turnId===e.turnId&&old.status==='stopping'&&e.phase!=='end')return false
  if(e.phase==='end'&&old&&old.turnId!==e.turnId)return false
  if(e.phase==='status'&&(!old||old.turnId!==e.turnId))return false
  status.set(e.chatId,{turnId:e.turnId,status:e.status,active:e.phase!=='end',provider:e.provider,label:e.label})
  return true
 }
 const forChat=id=>turns.get(byChat.get(id))||null
 return {register,forget,forChat,byTurn:id=>turns.get(id)||null,remember,restore,event,status:id=>status.get(id),count:()=>turns.size,any:()=>turns.size>0,all:()=>[...turns.values()],clear(){turns.clear();byChat.clear();drafts.clear();status.clear()}}
}
export const activityText={stopping:'Останавливаю',queued:'В очереди · ждёт свободную папку или слот',preparing:'Подготовка',thinking:'Думает',reading:'Читает файлы',editing:'Редактирует',checking:'Проверяет',tool:'Инструмент',approval:'Ждёт подтверждения',responding:'Отвечает',completed:'Завершено',cancelled:'Остановлено',error:'Ошибка'}
