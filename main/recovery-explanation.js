'use strict'
// Informational UI preference only. No relation to recovery authorization,
// provider outcome, quota evidence, or continuation guards.
const crypto=require('node:crypto')
function keyFor(row){
 if(typeof row?.profile!=='string'||!row.profile||typeof row.accountIdentity!=='string'||!/^[a-f0-9]{64}$/i.test(row.accountIdentity))return null
 return crypto.createHash('sha256').update('recovery-explanation/v1\0'+row.profile+'\0'+row.accountIdentity).digest('hex')
}
function decorate(rows,journal,prefs){
 return rows.map(publicRow=>{
  const original=journal.find(r=>r.id===publicRow.id&&r.profile===publicRow.profile&&r.chatId===publicRow.chatId&&r.projectId===publicRow.projectId&&r.root===publicRow.root)
  const key=keyFor(original)
  return {...publicRow,explanationCanHide:!!key,explanationHidden:!!key&&prefs?.[key]===true}
 })
}
function update(prefs,row,hidden){
 if(typeof hidden!=='boolean')throw Error('Неверная настройка пояснения.')
 const key=keyFor(row);if(!key)throw Error('Исходный аккаунт не подтверждён.')
 const next=Object.fromEntries(Object.entries(prefs||{}).filter(([k,v])=>/^[a-f0-9]{64}$/.test(k)&&v===true).slice(-200))
 if(hidden)next[key]=true;else delete next[key]
 return next
}
module.exports={decorate,update}
