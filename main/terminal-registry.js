'use strict'
// A renderer can address only a terminal it opened in this profile.
const {randomUUID}=require('node:crypto')
function terminals(emit,limit=12){
 const entries=new Map()
 const get=(id,owner)=>{const t=entries.get(id);return t?.owner===owner&&!t?.closing?t:null}
 function close(t){
  if(!t||t.closing)return
  t.closing=true
  try{t.pty.kill()}catch(e){t.closing=false;throw e}
 }
 function open({owner,profileId,projectId,chatId,root,shell,spawn,release}){
  if(entries.size>=limit)throw Error('Закройте один из открытых терминалов.')
  const id=randomUUID(),scope=Object.freeze({terminalId:id,profileId,projectId,chatId,root,shell})
  const t={scope,owner,pty:spawn()}
  entries.set(id,t)
  t.pty.onData(value=>{if(get(id,owner)===t)emit({...scope,kind:'pty',value})})
  t.pty.onExit(()=>{
   if(entries.get(id)!==t)return
   entries.delete(id)
   Promise.resolve().then(release).catch(()=>emit({kind:'warning',message:'Проверьте блокировку терминала.'}))
   emit({...scope,kind:'exit'})
  })
  return scope
 }
 return {open,hasChat:id=>[...entries.values()].some(t=>t.scope.chatId===id),get size(){return entries.size},
  send(owner,op,{terminalId,value,cols,rows}){
   const t=get(terminalId,owner)
   if(!t)return false
   if(op==='close')close(t)
   else if(op==='stdin'&&typeof value==='string'&&value.length<=100000)t.pty.write(value)
   else if(op==='resize'&&[cols,rows].every(n=>Number.isInteger(n)&&n>1&&n<=1000))t.pty.resize(cols,rows)
   else return false
   return true
  },
  closeAll(){for(const t of entries.values())try{close(t)}catch{}}
 }
}
module.exports={terminals}
