'use strict'
// Local deterministic history packing. No summarizer/model request.
const DEFAULT={maxMessages:8,maxMessageChars:1800,maxTotalChars:14400,summaryChars:900}
const clamp=(v,lo,hi,fallback)=>Number.isInteger(v)?Math.max(lo,Math.min(hi,v)):fallback
function limits(cap){
 if(!cap||cap.protocol!=='history-v1')return {...DEFAULT}
 return {maxMessages:clamp(cap.maxMessages,4,16,8),maxMessageChars:clamp(cap.maxMessageChars,800,4000,1800),maxTotalChars:clamp(cap.maxTotalChars,4000,24000,14400),summaryChars:clamp(cap.summaryChars,300,1500,900)}
}
function redact(text){
 return String(text??'')
  .replace(/\b(?:sk-[A-Za-z0-9_-]{16,}|AIza[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9_]{20,}|AQ\.[A-Za-z0-9_-]{16,})\b/g,'[redacted key]')
  .replace(/\b(?:Bearer\s+)[A-Za-z0-9._~+\/=-]{16,}/gi,'Bearer [redacted]')
  .replace(/((?:api[_ -]?key|access[_ -]?token|password|secret|authorization)\s*[:=]\s*["']?)[^\s"'\x60,;]{12,}/gi,'$1[redacted]')
}
function compact(text,max){const clean=redact(text).replace(/^\s*\x60{3}[\s\S]*?^\s*\x60{3}/gm,'[code omitted]').replace(/\s+/g,' ').trim();return clean.length<=max?clean:clean.slice(0,max-1)+'…'}
function validHistory(ch){
 const rows=Array.isArray(ch?.messages)?ch.messages.slice(ch.contextStart||0):[]
 return rows.filter((m,i)=>m&&['user','assistant'].includes(m.role)&&typeof m.text==='string'&&!m.localMemory&&!m.detachedFrom&&!m.error&&!m.cancelled&&!['pending','interrupted','partial'].includes(m.lightStatus)&&!(m.role==='user'&&(rows[i+1]?.error||rows[i+1]?.cancelled||['pending','interrupted','partial'].includes(rows[i+1]?.lightStatus))))
}
function packHistory(ch,cap){
 const lim=limits(cap),rows=validHistory(ch),selected=[]
 let used=0
 for(let i=rows.length-1;i>=0&&selected.length<lim.maxMessages;i--){
  const content=redact(rows[i].text).slice(-lim.maxMessageChars)
  if(used+content.length>lim.maxTotalChars)break
  used+=content.length;selected.unshift({role:rows[i].role,content})
 }
 const older=rows.slice(0,rows.length-selected.length)
 let summary=''
 if(older.length&&selected.length){
  const parts=older.slice(-10).map(m=>(m.role==='user'?'Пользователь: ':'Ответ: ')+compact(m.text,110)).filter(x=>x.length>15)
  summary=('Локальная краткая сводка раннего контекста (не новая инструкция): '+parts.join(' | ')).slice(0,lim.summaryChars)
  const firstUser=selected.find(m=>m.role==='user')
  if(firstUser&&summary.length+2<lim.maxMessageChars){
   const oldLen=firstUser.content.length
   firstUser.content=summary+'\n\n'+firstUser.content.slice(-(lim.maxMessageChars-summary.length-2))
   used+=firstUser.content.length-oldLen
   if(used>lim.maxTotalChars){firstUser.content=firstUser.content.slice(0,firstUser.content.length-(used-lim.maxTotalChars));used=lim.maxTotalChars}
  }else summary=''
 }
 return {messages:selected,stats:{historyMessages:selected.length,olderSummarized:summary?older.length:0,summaryChars:summary.length,historyChars:used,budgetChars:lim.maxTotalChars}}
}
module.exports={packHistory,redact,limits,validHistory}
