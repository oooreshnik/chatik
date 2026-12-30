'use strict'
// Explicit Gemini message TTS. Fixed official REST endpoint, no fallback, no
// credentials in renderer or URL. Workspace must pass verified stored message.
// Official contract: https://ai.google.dev/gemini-api/docs/speech-generation
const MODEL='gemini-3.8-flash-lite-tts'
const URL='https://generativelanguage.googleapis.com/v1beta/interactions'
const MAX_TEXT=1500,MAX_JSON=6*1024*1024,MAX_AUDIO=4*1024*1024
const voices=new Set(['Kore','Puck','Aoede','Charon','Zephyr'])
function audioWav(data){
 if(typeof data!=='string'||!data.length||data.length>MAX_JSON||!/^[A-Za-z0-9+/]+={0,2}$/.test(data)||data.length%4)throw Error('Некорректный звук от Gemini TTS.')
 const b=Buffer.from(data,'base64')
 if(b.length<44||b.length>MAX_AUDIO||b.toString('ascii',0,4)!=='RIFF'||b.toString('ascii',8,12)!=='WAVE'||b.readUInt32LE(4)+8!==b.length)throw Error('Gemini TTS не вернул допустимый WAV.')
 let fmt=false,pcm=false
 for(let p=12;p+8<=b.length;){const name=b.toString('ascii',p,p+4),size=b.readUInt32LE(p+4),start=p+8,end=start+size
  if(end>b.length)throw Error('Некорректный WAV.')
  if(name==='fmt '&&size>=16)fmt=b.readUInt16LE(start)===1&&b.readUInt16LE(start+2)===1&&b.readUInt32LE(start+4)===24000&&b.readUInt16LE(start+14)===16
  if(name==='data'&&size>0&&size%2===0)pcm=true
  p=end+(size%2)
 }
 if(!fmt||!pcm)throw Error('Неподдерживаемый формат WAV Gemini.')
 return {mime:'audio/wav',data:b.toString('base64'),bytes:b.length,model:MODEL,playbackRate:1.2}
}
async function boundedJSON(response,signal){
 if(!response?.ok||!response.body)throw Error('Gemini TTS отклонил запрос (код '+Number(response?.status||0)+').')
 const reader=response.body.getReader(),decoder=new TextDecoder();let value='',bytes=0
 try{while(true){signal.throwIfAborted();const r=await reader.read();if(r.done)break;bytes+=r.value.byteLength;if(bytes>MAX_JSON)throw Error('Ответ Gemini TTS превышает лимит.');value+=decoder.decode(r.value,{stream:true})}return JSON.parse(value+decoder.decode())}
 finally{await reader.cancel().catch(()=>{})}
}
function createGeminiMessageTTS({proxy,allowed,getKey,getVoice=()=> 'Kore',getEnabled=()=>false,setEnabled=()=>{},confirmEnable=async()=>false,request=require('./route').via}){
 let current=null
 function stop(){const prior=current;current=null;prior?.abort();return {ok:true}}
 const status=()=>({enabled:getEnabled()===true,configured:!!getKey(),model:MODEL,playbackRate:1.2,active:!!current})
 async function handle(op,v={}){
  if(op==='assistant:tts-stop')return stop()
  if(!allowed())throw Error('Gemini TTS недоступна в этой области.')
  if(op==='assistant:tts-status')return status()
  if(op==='assistant:tts-config'){
   if(typeof v.enabled!=='boolean')throw Error('Некорректная настройка.')
   if(v.enabled&&!getEnabled()){if(!await confirmEnable(v))return status();if(!allowed())throw Error('Область изменилась.')}
   if(!v.enabled)stop()
   await setEnabled(v.enabled);return status()
  }
  if(op!=='assistant:tts-speak')throw Error('Неизвестная команда Gemini TTS.')
  if(!getEnabled())throw Error('Облачная озвучка Gemini выключена в настройках.')
  if(v.authorized!==true||typeof v.text!=='string'||!v.text.trim()||v.text.length>MAX_TEXT)throw Error('Допустима только подтверждённая реплика текущего чата до 1500 символов.')
  if(/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|\bBearer\s+[A-Za-z0-9._~+\/=\-]{12,}|\b(?:sk-[A-Za-z0-9_-]{12,}|AIza[A-Za-z0-9_-]{16,}|AQ\.[A-Za-z0-9._~-]{12,})\b|(?:api[_ -]?key|password|access[_ -]?token)\s*[:=]\s*['"]?[^\s,'";]{12,}/i.test(v.text))throw Error('Реплика похожа на секрет или ключ; текст не отправлен в Gemini.')
  const key=getKey();if(!key)throw Error('Сначала сохраните ключ Gemini API.')
  if(current)stop()
  const controller=current=new AbortController(),signal=controller.signal
  const timer=setTimeout(()=>controller.abort(),60000);timer.unref?.()
  const check=()=>{signal.throwIfAborted();if(current!==controller||!allowed()||!getEnabled())throw Error('Озвучка прекращена.') }
  try{
   check()
   const voice=voices.has(getVoice())?getVoice():'Kore'
   const r=await request(proxy(),URL,{method:'POST',headers:{'Content-Type':'application/json','x-goog-api-key':key},body:JSON.stringify({model:MODEL,input:[{type:'user_input',content:[{type:'text',text:v.text}]}],response_format:{type:'audio',mime_type:'audio/wav'},generation_config:{speech_config:[{voice}]}}),signal})
   const result=await boundedJSON(r,signal);check()
   const audio=(Array.isArray(result?.steps)?result.steps:[]).filter(s=>s.type==='model_output').flatMap(s=>Array.isArray(s.content)?s.content:[]).filter(c=>c.type==='audio').at(-1)
   return audioWav(audio?.data)
  }catch(err){
   if(signal.aborted||current!==controller||!allowed())throw Error('Gemini TTS остановлена.')
   if(/^Gemini TTS отклонил|^Ответ Gemini|^Некорректный звук|^Gemini TTS не вернул|^Некорректный WAV|^Неподдерживаемый формат/.test(String(err?.message||'')))throw err
   throw Error('Gemini TTS недоступна. Локальная озвучка не включалась автоматически.')
  }finally{clearTimeout(timer);if(current===controller)current=null}
 }
 return {handle,stop}
}
module.exports={MODEL,URL,MAX_TEXT,audioWav,createGeminiMessageTTS}
