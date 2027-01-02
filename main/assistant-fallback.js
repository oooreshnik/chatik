'use strict'
// Explicit economy route; no automatic fallback. OAuth token is held only in RAM.
const MODEL='gemini-3.5-flash-lite'
const TEXT_URL='https://generativelanguage.googleapis.com/v1beta/models/'+MODEL+':streamGenerateContent?alt=sse'
const TTS_URL='https://texttospeech.googleapis.com/v1/text:synthesize'
const crypto=require('node:crypto')
async function sse(response,signal,onText){
 if(!response.ok||!response.body)throw Error('Google Gemini отклонил запрос (код '+Number(response.status||0)+').')
 const reader=response.body.getReader(),decoder=new TextDecoder(),max=1024*1024
 let buffer='',answer='',usage=null,bytes=0
 function dispatch(event){
  const data=event.split(/\r?\n/).filter(x=>x.startsWith('data:')).map(x=>x.slice(5).trimStart()).join('\n')
  if(!data||data==='[DONE]')return
  const x=JSON.parse(data)
  if(x.error)throw Error('Google Gemini вернул ошибку.')
  for(const p of x.candidates?.[0]?.content?.parts||[])if(!p.thought&&typeof p.text==='string'){
   const part=p.text.slice(0,2000-answer.length);answer+=part;if(part)onText(part)
  }
  if(x.usageMetadata){const u=x.usageMetadata;usage={input:Math.max(0,Number(u.promptTokenCount)||0),output:Math.max(0,Number(u.candidatesTokenCount)||0),thinking:Math.max(0,Number(u.thoughtsTokenCount)||0)}}
 }
 try{while(true){signal.throwIfAborted();const {done,value}=await reader.read();if(done)break
  bytes+=value.byteLength;if(bytes>max)throw Error('Ответ превысил лимит.')
  buffer+=decoder.decode(value,{stream:true});let match
  while((match=/\r?\n\r?\n/.exec(buffer))){dispatch(buffer.slice(0,match.index));buffer=buffer.slice(match.index+match[0].length)}
 }
 buffer+=decoder.decode();if(buffer.trim())dispatch(buffer)
 }finally{await reader.cancel().catch(()=>{})}
 if(!answer.trim())throw Error('Google Gemini не вернул текст.')
 return {answer,usage}
}
async function bodyJSON(response,signal,max=8*1024*1024){
 if(!response.ok||!response.body)throw Error('Google Cloud TTS отклонил запрос (код '+Number(response.status||0)+'). Проверьте OAuth и проект.')
 const reader=response.body.getReader(),decoder=new TextDecoder();let value='',n=0
 try{while(true){signal.throwIfAborted();const r=await reader.read();if(r.done)break;n+=r.value.length;if(n>max)throw Error('Ответ TTS превысил лимит.');value+=decoder.decode(r.value,{stream:true})}return JSON.parse(value+decoder.decode())}
 finally{await reader.cancel().catch(()=>{})}
}
function createFallback({proxy,allowed,emit,getKey,localSpeech,onUser=()=>{},request=require('./route').via}){
 let session=null
 const push=(kind,a,v={})=>emit({type:'assistant-fallback',kind,id:a.id,...v})
 function stop(){const old=session;session=null;if(old){clearTimeout(old.timer);old.ctrl?.abort();old.token='';old.history=[];push('ended',old)}}
 function active(){return !!session}
 async function handle(op,v={}){
  if(op==='assistant:fallback:stop'){stop();return {ok:true}}
  if(!allowed())throw Error('Резервный режим недоступен.')
  if(op==='assistant:fallback:begin'){
   if(session)throw Error('Резервный разговор уже открыт.')
   if(!getKey())throw Error('Сначала сохраните ключ Gemini API.')
   const output=v.output==='local'?'local':'cloud';if(output==='local'&&typeof localSpeech!=='function')throw Error('Локальная озвучка недоступна.')
   const token=output==='cloud'&&typeof v.token==='string'?v.token.trim():'',project=output==='cloud'&&typeof v.project==='string'?v.project.trim():''
   if(output==='cloud'&&(!/^[A-Za-z0-9._~+\/=-]{20,8192}$/.test(token)||!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(project)))throw Error('Нужны OAuth access token и ID Google Cloud проекта.')
   const a=session={id:crypto.randomUUID(),token,project,output,history:[],ctrl:null,turns:0,chars:0,inTokens:0,outTokens:0}
   a.timer=setTimeout(()=>{if(session===a)stop()},10*60*1000);a.timer.unref?.()
   return {id:a.id,model:MODEL}
  }
  if(op!=='assistant:fallback:ask')throw Error('Неизвестный резервный режим.')
  const a=session
  if(!a||a.id!==v.id||a.ctrl)throw Error('Сеанс недоступен или уже отвечает.')
  if(a.turns>=10||a.chars>=12000)throw Error('Достигнут лимит резервного разговора.')
  const text=typeof v.text==='string'?v.text.trim():''
  if(!text||text.length>2000)throw Error('Максимум 2000 символов в реплике.')
  const ctrl=a.ctrl=new AbortController(),signal=ctrl.signal
  const timeout=setTimeout(()=>ctrl.abort(),60000);timeout.unref?.()
  const check=()=>{signal.throwIfAborted();if(session!==a||!allowed())throw Error('Сеанс завершён.')}
  a.turns++
  const headers={'Content-Type':'application/json','x-goog-api-key':getKey()}
  const user={role:'user',parts:[{text}]}
  try{
   check();onUser(text)
   const r=await request(proxy(),TEXT_URL,{method:'POST',headers,body:JSON.stringify({systemInstruction:{parts:[{text:'Ты — Чатик. Отвечай кратко по-русски, без Markdown, не более 1500 символов. Не утверждай, что имеешь доступ к проектам, памяти, поиску или инструментам.'}]},contents:[...a.history,user],generationConfig:{maxOutputTokens:1024}}),signal})
   const result=await sse(r,signal,part=>{check();push('text',a,{text:part})});check()
   a.history.push(user,{role:'model',parts:[{text:result.answer}]});a.history=a.history.slice(-8)
   a.inTokens+=result.usage?.input||0;a.outTokens+=(result.usage?.output||0)+(result.usage?.thinking||0)
   const speech=result.answer.slice(0,Math.min(1500,12000-a.chars));a.chars+=speech.length
   push('usage',a,{inputTokens:a.inTokens,outputTokens:a.outTokens,ttsCharacters:a.chars,estimateUSD:(a.inTokens*.3+a.outTokens*2.5+(a.output==='cloud'?a.chars*4:0))/1e6,usageKnown:!!result.usage})
   if(a.output==='local'){
    let wav;try{wav=await localSpeech(speech,signal)}catch{throw Error('Текст получен. Локальная озвучка недоступна; выберите установленный голос Windows или Piper в настройках.')}check()
    if(wav?.mime!=='audio/wav'||typeof wav.data!=='string')throw Error('Локальная озвучка не вернула WAV.')
    push('audio',a,{data:wav.data,mime:'audio/wav'});return {ok:true}
   }
   const tts=await request(proxy(),TTS_URL,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+a.token,'x-goog-user-project':a.project},body:JSON.stringify({input:{text:speech},voice:{languageCode:'ru-RU',name:'ru-RU-Standard-A'},audioConfig:{audioEncoding:'MP3'}}),signal})
   const json=await bodyJSON(tts,signal);check()
   if(typeof json.audioContent!=='string'||!json.audioContent.length||json.audioContent.length>6*1024*1024||!/^[A-Za-z0-9+/=\r\n]+$/.test(json.audioContent))throw Error('Некорректный звук от Cloud TTS.')
   push('audio',a,{data:json.audioContent});return {ok:true}
  }catch(e){if(signal.aborted||session!==a||!allowed())throw Error('Разговор остановлен.');throw Error(/^Google |^Некорректн|^Ответ |^Текст получен/.test(e?.message||'')?e.message:'Резервный облачный режим недоступен. Проверьте подключение и доступ к Google.')}
  finally{clearTimeout(timeout);if(session===a)a.ctrl=null}
 }
 return {handle,stop,active}
}
module.exports={createFallback,sse,MODEL}
