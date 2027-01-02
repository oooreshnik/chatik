'use strict'
const fs=require('node:fs'),path=require('node:path'),{randomUUID}=require('node:crypto')
const {unsafe}=require('./voice-router')
const fresh=()=>({id:randomUUID(),created:Date.now(),rows:[]})
function history({home,safe,scope}){
 let key='',state
 function load(){
  const k=scope()
  if(!/^[a-f0-9]{64}$/.test(k||'')||!safe.isEncryptionAvailable())throw Error('Защищённая история недоступна.')
  if(key===k&&state)return state
  const p=file(k)
  let data
  if(fs.existsSync(p)){
   const st=fs.lstatSync(p)
   if(!st.isFile()||st.nlink!==1||st.size>4*1024*1024)throw Error('Проверьте хранилище истории.')
   try{
    data=JSON.parse(safe.decryptString(fs.readFileSync(p)))
    if(data.scope!==k||data.version!==1||!data.dialogs.some(d=>d.id===data.active)||data.dialogs.length>12)throw Error()
   }catch{throw Error('Не удалось открыть историю. Исходный файл сохранён.')}
  }else{
   const d=fresh();data={scope:k,version:1,active:d.id,dialogs:[d]}
  }
  key=k;return state=data
 }
 const file=k=>path.join(home,'voice31-'+k+'.dat')
 function save(){
  if(!key||scope()!==key||!safe.isEncryptionAvailable())throw Error('Контекст изменился.')
  const dst=file(key),tmp=dst+'.'+randomUUID()
  try{
   const data=safe.encryptString(JSON.stringify(state))
   if(data.length>4*1024*1024)throw Error()
   fs.writeFileSync(tmp,data,{flag:'wx',mode:0o600,flush:true})
   fs.renameSync(tmp,dst)
  }catch{try{fs.unlinkSync(tmp)}catch{}state=null;throw Error('История не сохранена. Проверьте защищённое хранилище.')}
 }
 function current(){const v=load();return v.dialogs.find(x=>x.id===v.active)}
 function view(){
  const d=current()
  return {active:d.id,rows:structuredClone(d.rows),dialogs:state.dialogs.map(x=>({id:x.id,created:x.created,title:x.rows.find(r=>r.role==='user')?.text.slice(0,40)||'Новый разговор'}))}
 }
 function change(action,id){
  const d=current()
  if(action==='new'){
   if(state.dialogs.length>=12)throw Error('Лимит 12 диалогов. Удалите один после экспорта.')
   const next=fresh();state.dialogs.unshift(next);state.active=next.id
  }else if(action==='select'&&state.dialogs.some(x=>x.id===id))state.active=id
  else if(action==='clear'&&id===d.id)d.rows=[]
  else if(action==='delete'&&id===d.id){state.dialogs=state.dialogs.filter(x=>x!==d);if(!state.dialogs.length)state.dialogs.push(fresh());state.active=state.dialogs[0].id}
  else throw Error('Диалог изменился.')
  save();return view()
 }
 // Durable claims precede dispatch. On restart only receipts are replayed,
 // never the operation or the provider's proposed arguments.
 function claim(id){
  if(typeof id!=='string'||!/^[\w.:-]{1,128}$/.test(id))return false
  const data=load(),claims=data.claims??=[]
  if(claims.includes(id))return false
  claims.push(id)
  if(claims.length>512)claims.shift()
  save();return true
 }
 function append(role,text,result={}){
  if(!['assistant','user','action'].includes(role)||typeof text!=='string'||!text.trim())return
  const d=current(),row={role,text:unsafe(text)||/(?:пароль|секретный ключ|api key|password|bearer)\s+/i.test(text)?'Скрыто при сохранении':text.slice(0,3000),at:Date.now()}
  if(result.eventId&&d.rows.some(r=>r.eventId===result.eventId))return false
  row.eventId=result.eventId||randomUUID()
  row.seq=state.seq=(state.seq||0)+1
  if(result.providerSession){row.providerSession=result.providerSession;row.generation=result.generation}
  if(Number.isFinite(result.speechAt)&&result.speechAt<=row.at)row.speechAt=result.speechAt
  if(result.interrupted)row.interrupted=true
  if(role==='action'&&result){
   const step=result.steps?.at(-1),target=step?.target
   row.kind=step?.kind||result.kind
   row.requestId=result.requestId
   if(target){
    row.taskId=target.turnId;row.profileId=target.profileId;row.workspaceId=target.projectId
    row.chatId=target.chatId;row.revision=target.revision
   }
   if(['start','steer','stop'].includes(step?.capability))row.commandId=result.receipt?.id
   row.outcome=result.outcome
   row.route=result.decision?.route
   if(result.receipt)row.receipt={state:result.receipt.state,id:result.receipt.id}
  }
  d.rows.push(row)
  d.rows.sort((a,b)=>(a.speechAt??a.at)-(b.speechAt??b.at))
  while(d.rows.length>200||d.rows.reduce((n,x)=>n+x.text.length,0)>42000)d.rows.shift()
  save();return true
 }
 function context(){
  return current().rows.filter(x=>!x.interrupted&&x.role!=='action'&&x.text!=='Скрыто при сохранении').slice(-6).map(x=>({role:x.role,text:x.text.slice(0,240)}))
 }
 return {claim,view,change,append,context,reset(){state=null;key=''}}
}
module.exports={history}
