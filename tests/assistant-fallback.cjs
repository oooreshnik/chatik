'use strict'
const assert=require('node:assert/strict')
const {createFallback,sse,MODEL}=require('../main/assistant-fallback')
async function run(){
 const encoder=new TextEncoder()
 const response=(chunks,status=200)=>({ok:status===200,status,body:new ReadableStream({start(c){for(const x of chunks)c.enqueue(encoder.encode(x));c.close()}})})
 const events=[],requests=[]
 let allowed=true,failTTS=false
 const ctl=createFallback({proxy:()=>({type:'http',host:'127.0.0.1',port:9999}),allowed:()=>allowed,emit:e=>events.push(e),getKey:()=> 'fake-gemini-key',request:async(proxy,url,opt)=>{
  requests.push({proxy,url,opt})
  if(url.includes('streamGenerateContent')){
   const one=JSON.stringify({candidates:[{content:{parts:[{thought:true,text:'hidden'},{text:'Привет'}]}}]})
   const two=JSON.stringify({candidates:[{content:{parts:[{text:'!'}]}}],usageMetadata:{promptTokenCount:11,candidatesTokenCount:2,thoughtsTokenCount:1}})
   return response(['data: '+one.slice(0,20),one.slice(20)+'\r\n\r\n','data: '+two+'\n\n'])
  }
  return response([JSON.stringify({audioContent:'SUQzAAAA'})],failTTS?403:200)
 }})
 await assert.rejects(ctl.handle('assistant:fallback:begin',{token:'bad',project:'abc'}),/OAuth/)
 const token='x'.repeat(30),{id,model}=await ctl.handle('assistant:fallback:begin',{token,project:'test-project'})
 assert.equal(model,MODEL);assert.equal(requests.length,0);assert.ok(ctl.active())
 await ctl.handle('assistant:fallback:ask',{id,text:'Вопрос'})
 assert.equal(requests.length,2)
 assert.equal(requests[0].opt.headers['x-goog-api-key'],'fake-gemini-key')
 assert.equal(requests[0].opt.headers.Authorization,undefined)
 assert.equal(requests[1].opt.headers.Authorization,'Bearer '+token)
 assert.equal(requests[1].opt.headers['x-goog-user-project'],'test-project')
 assert.equal(requests[1].opt.headers['x-goog-api-key'],undefined)
 assert.equal(JSON.parse(requests[1].opt.body).input.text,'Привет!')
 assert.equal(JSON.parse(requests[1].opt.body).voice.name,'ru-RU-Standard-A')
 assert.equal(events.filter(x=>x.kind==='text').map(x=>x.text).join(''),'Привет!')
 assert.ok(events.some(x=>x.kind==='usage'&&x.outputTokens===3&&x.ttsCharacters===7))
 assert.ok(events.some(x=>x.kind==='audio'))
 assert.ok(!JSON.stringify(events).includes(token))
 failTTS=true;await assert.rejects(ctl.handle('assistant:fallback:ask',{id,text:'ещё'}),/403/)
 assert.ok(JSON.parse(requests.at(-2).opt.body).contents.length===3)
 ctl.stop();assert.equal(ctl.active(),false)
 await assert.rejects(ctl.handle('assistant:fallback:ask',{id,text:'ещё'}),/Сеанс/)
 allowed=false;await assert.rejects(ctl.handle('assistant:fallback:begin',{token,project:'test-project'}),/недоступен/)
 console.log('assistant-fallback: mock bounded SSE, Cloud TTS OAuth isolation, token and cost accounting, history, stop/error passed; no paid calls')
}
run().catch(e=>{console.error(e);process.exitCode=1})
