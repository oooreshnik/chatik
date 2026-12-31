'use strict'
const {rootsOverlap}=require('./chat-activity')
// Hold a reservation during asynchronous checks, including the gap before
// chatWork.begin. Jobs waiting for a different root need not block each other.
function admission({limit,active,notify}){
 const requests=new Map()
 const conflicts=(a,b)=>a.chatId===b.chatId||((a.write||b.write)&&rootsOverlap(a.executionRoot,b.executionRoot))
 function busy(input){
  return [...active(),...requests.values()].some(t=>conflicts(input,t))
 }
 function pump(){
  const running=active(),blocked=[]
  for(const r of requests.values())if(r.started&&!running.some(t=>t.turnId===r.turnId))running.push(r)
  for(const r of requests.values()){
   if(r.started)continue
   if(running.length>=limit||[...running,...blocked].some(t=>conflicts(t,r))){
    blocked.push(r)
    if(!r.queued){r.queued=true;notify(r,'queued')}
    continue
   }
   r.started=true;running.push(r);r.resolve()
  }
 }
 async function reserve(input){
  if(requests.size>=32||requests.has(input.turnId)||[...requests.values(),...active()].some(t=>t.chatId===input.chatId||t.turnId===input.turnId))throw Error('Чат уже занят или очередь заполнена.')
  let resolve,reject
  const ready=new Promise((yes,no)=>{resolve=yes;reject=no})
  const r={...input,resolve,reject}
  requests.set(r.turnId,r)
  pump()
  await ready
  return {check(){if(r.cancelled)throw Error('Запуск отменён.')},release(){requests.delete(r.turnId);pump()}}
 }
 function cancel({chatId,turnId}){
  const r=requests.get(turnId)
  if(!r||r.chatId!==chatId)return false
  r.cancelled=true
  if(!r.started){requests.delete(turnId);r.reject(Error('Задача снята с очереди.'));pump()}
  return true
 }
 return {get size(){return requests.size},reserve,busy,pump,cancel,clear(){for(const r of [...requests.values()].reverse())cancel(r)}}
}
module.exports={admission}
