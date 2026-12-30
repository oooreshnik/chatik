// Pure contract shared by main and renderer; no IPC, persistence, provider or DOM.
'use strict'
const ID=/^[A-Za-z0-9._:-]{1,128}$/
const validText=v=>typeof v==='string'&&v.trim().length>0&&v.length<=12000
const int=v=>Number.isSafeInteger(v)&&v>=0
const validId=v=>typeof v==='string'&&ID.test(v)&&!v.startsWith('legacy:')
function accepted(record){
 if(!record||record.v!==1||!validId(record.id)||!validText(record.text)||!int(record.at)||!int(record.offset))return null
 return {v:1,id:record.id,text:record.text,at:record.at,offset:record.offset}
}
// Called only AFTER successful turn/steer RPC. Main supplies its own ID/time
// and samples the accepted position from the actual concatenated reply text.
function makeAcceptedSteer({id,text,at},replyText){
 const a=accepted({v:1,id,text,at,offset:typeof replyText==='string'?replyText.length:-1})
 if(!a)throw Error('Invalid accepted steer')
 return a
}
function addAcceptedSteer(history,record){
 const next=accepted(record)
 if(!next)throw Error('Invalid accepted steer')
 const rows=Array.isArray(history)?history:[]
 const prior=rows.map(accepted).find(x=>x?.id===next.id)
 if(prior)return {steers:rows,added:false,conflict:prior.text!==next.text||prior.at!==next.at||prior.offset!==next.offset}
 return {steers:[...rows,next],added:true,conflict:false}
}
function normalizeSteers(history){
 if(!Array.isArray(history))return []
 const seen=new Set(),rows=[]
 for(let i=0;i<history.length;i++){
  const item=history[i],a=accepted(item)
  if(a){
   if(seen.has(a.id))continue
   seen.add(a.id);rows.push(a)
  }else if(validText(item)){
   // Old string-only histories have no recovered time or text position.
   rows.push({id:'legacy:'+i,text:item,at:null,offset:null,legacy:true})
  }else if(item&&validText(item.text)){
   // Preserve the text of incomplete/corrupt historical metadata without
   // pretending the time, position, or identifier can be reconstructed.
   rows.push({id:'legacy:'+i,text:item.text,at:null,offset:null,legacy:true,metadataUnknown:true})
  }
 }
 return rows
}
function steerTexts(history){return normalizeSteers(history).map(x=>x.text)}
// UTF-16 offsets match String.length, not codepoints. Avoid slicing a surrogate
// pair should a streamed delta boundary happen to bisect one.
function safeBoundary(text,offset){
 if(offset<=0||offset>=text.length)return offset
 const before=text.charCodeAt(offset-1),after=text.charCodeAt(offset)
 return before>=0xD800&&before<=0xDBFF&&after>=0xDC00&&after<=0xDFFF?offset+1:offset
}
// Reconstruct only text chronology, without inventing timestamps for old
// strings or positions beyond a truncated/interrupted response. The existing
// turn's tool/plan metadata remains separate and unchanged.
function steerTimeline(replyText,history){
 const text=typeof replyText==='string'?replyText:''
 const positioned=[],unknown=[]
 normalizeSteers(history).forEach((row,index)=>{
  if(int(row.offset)&&row.offset<=text.length)positioned.push({row,index,position:safeBoundary(text,row.offset)})
  else unknown.push({...row,positionKnown:false})
 })
 positioned.sort((a,b)=>a.position-b.position||a.index-b.index)
 const out=[];let cursor=0
 const part=to=>{if(to>cursor){out.push({kind:'text',text:text.slice(cursor,to),from:cursor,to});cursor=to}}
 for(const {row,position} of positioned){
  part(position);out.push({kind:'steer',...row,positionKnown:true,position,...(position!==row.offset?{positionAdjusted:true}:{})})
 }
 part(text.length)
 // Keep position-unknown legacy data explicitly distinguished, rather than
 // putting it at the start of the response with invented chronology.
 for(const row of unknown)out.push({kind:'steer',...row})
 return out
}
module.exports={makeAcceptedSteer,addAcceptedSteer,normalizeSteers,steerTexts,steerTimeline}
