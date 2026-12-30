// One primary intent for the actually selected chat. Queue is always separate.
export function composerIntent({working,turn,chatId,root,text,files=0,pending=false,blocked=false}={}){
 const draft=typeof text==='string'?text.trim():''
 if(!working)return {kind:'send',icon:'ArrowUp',label:'Отправить',disabled:!!blocked}
 const exact=!!turn&&!!chatId&&turn.chatId===chatId&&turn.root===root&&typeof turn.id==='string'&&!!turn.id
 if(!draft&&!files)return {kind:'stop',icon:'Square',label:turn?.stopping?'Останавливаю…':'Остановить задачу этого чата',disabled:!exact||!!turn.stopping||!!blocked}
 if(!exact||turn.stopping||pending||blocked)return {kind:'steer',icon:'ArrowUp',label:pending?'Передаю уточнение…':'Уточнение сейчас недоступно',disabled:true}
 if(files)return {kind:'unavailable',icon:'ArrowUp',label:'Уточнение с вложениями недоступно. Используйте очередь.',disabled:false}
 if(turn.provider!=='codex')return {kind:'unavailable',icon:'ArrowUp',label:'Этот агент не поддерживает уточнение во время работы. Черновик останется.',disabled:false}
 if(!draft||draft.length>12000)return {kind:'unavailable',icon:'ArrowUp',label:'Уточнение должно содержать до 12 000 знаков.',disabled:false}
 return {kind:'steer',icon:'ArrowUp',label:'Передать уточнение работающему Codex',disabled:false}
}
export function sameComposerTurn(a,b){return !!a&&!!b&&a.id===b.id&&a.chatId===b.chatId&&a.root===b.root}
export function createComposerSteer({read,send,clear,clearParked=()=>{},onChange=()=>{},notify=()=>{}}){
 let active=null
 const state=()=>read()
 async function run(){
  const initial=state(),intent=composerIntent({...initial,pending:!!active})
  if(intent.kind==='unavailable'){notify(intent.label);return false}
  if(intent.kind!=='steer'||intent.disabled||active)return false
  const pin={turn:initial.turn,text:initial.text,chatId:initial.chatId,root:initial.root,profileId:initial.profileId,files:initial.files||0}
  active=pin;onChange()
  try{
   await send({text:pin.text.trim(),chatId:pin.turn.chatId,turnId:pin.turn.id})
   const now=state()
   if(now.profileId===pin.profileId&&now.root===pin.root&&now.chatId===pin.chatId&&now.text===pin.text&&(now.files||0)===pin.files&&(!now.turn||sameComposerTurn(now.turn,pin.turn)))clear(pin)
   else if(now.profileId===pin.profileId&&(now.root!==pin.root||now.chatId!==pin.chatId))clearParked(pin)
   notify('Codex получил уточнение');return true
  }catch(e){notify(String(e?.message||'Уточнение не подтверждено. Черновик сохранён.'));return false}
  finally{if(active===pin){active=null;onChange()}}
 }
 return {run,pending:()=>!!active}
}
