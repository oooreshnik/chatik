'use strict'
const {randomUUID}=require('node:crypto')
const text=(v,max=256)=>typeof v==='string'&&v.trim()&&v.length<=max&&!/[\x00-\x08\x0b-\x1f\u202a-\u202e\u2066-\u2069]/.test(v)
function parse(p){
 if(!text(p?.itemId)||typeof p.isBlocking!=='boolean'||!Array.isArray(p.questions)||p.questions.length<1||p.questions.length>3)return
 if(p.autoResolutionMs!=null&&(!Number.isSafeInteger(p.autoResolutionMs)||p.autoResolutionMs<0||p.autoResolutionMs>2147483647))return
 const questions=[],ids=new Set()
 for(const q of p.questions){
  if(!text(q?.id)||ids.has(q.id)||!text(q.header)||!text(q.question,4096)||['isOther','isSecret'].some(k=>q[k]!==undefined&&typeof q[k]!=='boolean'))return
  const opts=q.options??[]
  if(!Array.isArray(opts)||opts.length>20||opts.some(o=>!text(o?.label,1024)||typeof o.description!=='string'||o.description!==''&&!text(o.description,2048))||new Set(opts.map(o=>o.label)).size!==opts.length)return
  ids.add(q.id)
  questions.push({id:q.id,header:q.header,question:q.question,isSecret:q.isSecret===true,free:!opts.length||q.isOther===true,options:opts.map(({label,description})=>({label,description}))})
 }
 return questions
}
// One instance per app-server child. Raw RPC ids and thread binding never come from the renderer.
function requests({send,emit,current,now=Date.now}){
 const seen=new Set(),pending=new Map()
 function remove(r){
  clearTimeout(r.timer);pending.delete(r.id);emit({kind:'question-end',id:r.id})
 }
 function receive(raw,p){
  const validId=Number.isSafeInteger(raw)||!!text(raw)
  if(!validId)return
  if(seen.has(raw))return
  const questions=parse(p)
  if(!questions||!current(p)||pending.size>=6||seen.size>=256){send({id:raw,error:{code:-32602,message:'Invalid or inactive input request'}});return}
  seen.add(raw)
  const id=randomUUID(),expiresAt=p.autoResolutionMs==null?null:now()+p.autoResolutionMs
  const r={raw,id,questions,threadId:p.threadId,turnId:p.turnId,expiresAt}
  pending.set(id,r)
  if(expiresAt!==null){
   const expire=()=>{
    if(!pending.has(id)||r.sent)return
    if(current(r))send({id:raw,error:{code:-32000,message:'Input request expired'}})
    remove(r)
   }
   if(expiresAt<=now())return expire()
   r.timer=setTimeout(expire,p.autoResolutionMs);r.timer.unref?.()
  }
  emit({kind:'question',id,questions,blocking:p.isBlocking,expiresAt})
 }
 function answer(id,values){
  const r=pending.get(id)
  if(!r||r.sent||!current(r)||r.expiresAt!==null&&now()>=r.expiresAt||!Array.isArray(values)||values.length!==r.questions.length)return false
  const answers=Object.create(null)
  for(const [i,q] of r.questions.entries()){
   const value=values[i]
   if(!text(value,4000)||!q.free&&!q.options.some(o=>o.label===value))return false
   answers[q.id]={answers:[value]}
  }
  r.sent=true;clearTimeout(r.timer)
  send({id:r.raw,result:{answers}})
  return true
 }
 function cancel(id){
  const r=pending.get(id)
  if(!r||r.sent||!current(r)||r.expiresAt!==null&&now()>=r.expiresAt)return false
  r.sent=true
  send({id:r.raw,error:{code:-32000,message:'Input cancelled by user'}})
  remove(r);return true
 }
 function resolved(raw){for(const r of pending.values())if(r.raw===raw&&current(r)){remove(r);return true}return false}
 function clear(){for(const r of pending.values())remove(r)}
 return {receive,answer,cancel,resolved,clear}
}
module.exports={requests,parse}
