'use strict'
// Strict bounded NDJSON v1; no fabricated streaming for legacy JSON replies.
const MAX_BYTES=1024*1024,MAX_LINE=128*1024,MAX_TEXT=200000
const isObject=v=>!!v&&typeof v==='object'&&!Array.isArray(v)
function protocol(cap){return cap==='ndjson-v1'||cap?.stream==='ndjson-v1'||cap?.streamProtocol==='ndjson-v1'}
function failure(message,partial){const e=Error(message);e.partial=partial;return e}
async function readNdjson(body,{signal,onDelta=()=>{}}={}){
 if(!body?.getReader)throw Error('Поток Light недоступен.')
 const reader=body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true})
 let buffer='',text='',bytes=0,terminal=null,sawDelta=false
 const abort=()=>{try{Promise.resolve(reader.cancel()).catch(()=>{})}catch{}}
 signal?.addEventListener('abort',abort,{once:true})
 const line=s=>{
  if(!s.trim())return
  if(terminal)throw failure('Данные после завершения потока Light.',text)
  if(s.length>MAX_LINE)throw failure('Слишком большая строка потока Light.',text)
  let e;try{e=JSON.parse(s)}catch{throw failure('Некорректный поток Light.',text)}
  if(!isObject(e)||typeof e.type!=='string')throw failure('Неизвестное событие потока Light.',text)
  if(e.type==='delta'){
   if(typeof e.text!=='string'||!e.text||text.length+e.text.length>MAX_TEXT)throw failure('Некорректный фрагмент ответа Light.',text)
   text+=e.text;sawDelta=true;onDelta(e.text);return
  }
  if(e.type==='error'){const err=failure(typeof e.detail==='string'?e.detail.slice(0,320):'Сервер Light прервал ответ.',text);if(Number.isInteger(e.status))err.status=e.status;if(isObject(e.problem))err.problem=e.problem;throw err}
  if(e.type!=='done')throw failure('Неизвестное событие потока Light.',text)
  if(e.text!==undefined&&(typeof e.text!=='string'||e.text.length>MAX_TEXT||sawDelta&&e.text!==text))throw failure('Итог потока Light не совпадает с фрагментами.',text)
  if(!sawDelta&&typeof e.text==='string')text=e.text
  terminal={text,usage:e.usage,artifacts:e.artifacts,streamed:sawDelta}
 }
 try{
  for(;;){
   if(signal?.aborted)throw failure('Отменено.',text)
   const {done,value}=await reader.read()
   if(done)break
   bytes+=value?.byteLength||0;if(bytes>MAX_BYTES)throw failure('Ответ Light превышает допустимый размер.',text)
   buffer+=decoder.decode(value,{stream:true})
   let n
   while((n=buffer.indexOf('\n'))>=0){const s=buffer.slice(0,n).replace(/\r$/,'');buffer=buffer.slice(n+1);line(s)}
   if(buffer.length>MAX_LINE)throw failure('Слишком большая строка потока Light.',text)
  }
  buffer+=decoder.decode();if(buffer.trim())line(buffer)
  if(signal?.aborted)throw failure('Отменено.',text)
  if(!terminal)throw failure('Поток Light прервался до подтверждения завершения.',text)
  return terminal
 }catch(e){if(typeof e.partial!=='string')e.partial=text;throw e}
 finally{signal?.removeEventListener('abort',abort);try{await Promise.race([reader.cancel(),new Promise(r=>setTimeout(r,500))])}catch{}try{reader.releaseLock()}catch{}}
}
module.exports={protocol,readNdjson,MAX_BYTES,MAX_TEXT}
