'use strict'
const {test}=require('node:test'),a=require('assert/strict'),{MODEL,URL,createGeminiMessageTTS,audioWav}=require('../main/gemini-message-tts')
function wav(){const b=Buffer.alloc(48);b.write('RIFF',0);b.writeUInt32LE(40,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(24000,24);b.writeUInt32LE(48000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(4,40);return b.toString('base64')}
test('explicit consent and scoped text; official fixed route; 1.2 rate; no fallback',async()=>{
 let enabled=false,allowed=true,calls=[]
 const t=createGeminiMessageTTS({proxy:()=>({fixture:true}),allowed:()=>allowed,getKey:()=> 'synthetic-only-key',getVoice:()=> 'Kore',getEnabled:()=>enabled,setEnabled:v=>enabled=v,confirmEnable:v=>v.authorized===true,request:async(proxy,url,opts)=>{calls.push({proxy,url,opts});return new Response(JSON.stringify({steps:[{type:'model_output',content:[{type:'audio',data:wav()}]}]}),{status:200})}})
 a.equal((await t.handle('assistant:tts-status')).enabled,false)
 a.equal((await t.handle('assistant:tts-config',{enabled:true})).enabled,false);a.equal(calls.length,0)
 await a.rejects(t.handle('assistant:tts-speak',{text:'Тест',authorized:true}),/выключена/);a.equal(calls.length,0)
 a.equal((await t.handle('assistant:tts-config',{enabled:true,authorized:true})).enabled,true)
 await a.rejects(t.handle('assistant:tts-speak',{text:'Тест'}),/подтверждённая/);a.equal(calls.length,0)
 await a.rejects(t.handle('assistant:tts-speak',{text:'Bearer synthetic-private-token-123',authorized:true}),/секрет/);a.equal(calls.length,0);const r=await t.handle('assistant:tts-speak',{text:'Тест',authorized:true});a.equal(r.playbackRate,1.2);a.equal(r.mime,'audio/wav');a.equal(calls.length,1);a.equal(calls[0].url,URL);a.equal(JSON.parse(calls[0].opts.body).model,MODEL);a.equal(calls[0].opts.headers['x-goog-api-key'],'synthetic-only-key')
 allowed=false;await a.rejects(t.handle('assistant:tts-speak',{text:'Тест',authorized:true}),/недоступна/);a.equal(calls.length,1)
})
test('provider error is explicit, invalid WAV rejected, no second request',async()=>{
 let calls=0
 const t=createGeminiMessageTTS({proxy:()=> ({}),allowed:()=>true,getKey:()=> 'synthetic-key',getEnabled:()=>true,request:async()=>{calls++;return new Response('{}',{status:403})}})
 await a.rejects(t.handle('assistant:tts-speak',{text:'Тест',authorized:true}),/403/);a.equal(calls,1);a.throws(()=>audioWav('AAAA'),/WAV/)
})
test('stop aborts pending request, late audio never accepted',async()=>{
 let release
 const t=createGeminiMessageTTS({proxy:()=> ({}),allowed:()=>true,getKey:()=> 'synthetic-key',getEnabled:()=>true,request:()=>new Promise(r=>release=r)})
 const pending=t.handle('assistant:tts-speak',{text:'Тест',authorized:true});t.stop();release(new Response(JSON.stringify({steps:[{type:'model_output',content:[{type:'audio',data:wav()}]}]}),{status:200}));await a.rejects(pending,/остановлена/)
})
