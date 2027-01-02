'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {EventEmitter}=require('node:events')
const {createLiveAssistant}=require('../main/assistant-live')
const {desk}=require('../main/voice-desk')
const {requests}=require('../main/codex-questions')
const {createRouter}=require('../main/voice-router')
const wait=()=>new Promise(setImmediate)
function state(){
 const chat=n=>({id:'c'+n,name:'Chat '+n,turnId:'t'+n,status:'checking',access:'read',canSteer:true,canStop:true})
 const profile=n=>({id:'p'+n,name:'Agent '+n,epoch:'epoch'+n,busy:true,projects:[{id:'w'+n,name:'Project',chats:[chat(n)]}]})
 return {binding:'bound',profileId:'p1',projectId:'w1',chatId:'c1',access:'read',queue:[],profiles:[1,2,3].map(profile)}
}
test('three busy profiles, query during pending append, unambiguous stop, stale target, exact new',async()=>{
 const s=state(),submitted=[]
 const router=createRouter({snapshot:()=>structuredClone(s),confirm:async step=>{submitted.push(step);return {state:'queued',id:'cmd'+submitted.length,message:'queued'}}})
 let i=0
 const run=text=>router.run({mode:'Auto',requestId:'r'+ ++i,text})
 for(const text of ['Отмени её','cancel it','Добавь к его задаче проверку авторизации']){
  assert.equal((await run(text)).decision.reason,'ambiguous')
 }
 const a=await run('Добавь к задаче t2: Проверь авторизацию')
 assert.equal(a.steps[0].kind,'append')
 for(const text of ['Что делает второй агент?','What is the second agent doing?']){
  const q=await run(text);assert.equal(q.timing.calls,0);assert.match(q.message,/t2/);assert(!q.message.includes('t3'))
 }
 assert.equal(router.pending(),a.requestId)
 assert.equal((await router.resolve(a.requestId,true)).receipt.id,'cmd1')
 const c=await run('cancel task t3')
 assert.equal(c.steps[0].kind,'cancel')
 await router.resolve(c.requestId,true)
 await assert.rejects(router.resolve(c.requestId,true))
 const stale=await run('stop task t1')
 s.profiles[0].epoch='rebound'
 await assert.rejects(router.resolve(stale.requestId,true))
 assert.deepEqual(submitted.map(x=>x.target.turnId),['t2','t3'])
 const chain=await run('Открой профиль Agent 2, затем покажи очередь')
 assert.equal(chain.steps[0].args.showQueue,true);await router.resolve(chain.requestId,false)
 const chat=s.profiles[0].projects[0].chats[0];delete chat.turnId;chat.canStart=true
 assert.equal((await run('Новая задача проверь вход')).steps[0].kind,'new')
})
test('action-specific fence survives unrelated live updates but rejects target drift and duplicate submits',async()=>{
 const s=state(),submitted=[]
 const target=s.profiles[1].projects[0].chats[0],other=s.profiles[2].projects[0].chats[0]
 let drift=()=>{},n=0
 const router=createRouter({snapshot:()=>structuredClone(s),confirm:async(step,id,check)=>{
  check();drift();check()
  submitted.push(step);return {state:'queued',id:'cmd'+submitted.length,message:'queued'}
 }})
 const run=text=>router.run({mode:'Auto',requestId:'fence'+ ++n,text})
 const append=await run('append to task t2: Check')
 assert.equal(append.outcome,'pending')
 // Both the target's status (not its turn/capability) and unrelated quota,
 // task status, and queue can move while the user is confirming.
 target.status='editing';other.status='reading';s.profiles[2].quota='5%';s.queue.push({status:'planned'})
 const fresh=await run('what is the second agent doing?')
 assert.notEqual(fresh.receipt.revision,append.steps[0].target.revision)
 assert.equal(router.pending(),append.requestId)
 drift=()=>{other.status='checking';s.profiles[0].quota='10%'}
 assert.equal((await router.resolve(append.requestId,true)).receipt.id,'cmd1')
 // Volatile full revisions cannot bypass a repeat-action fingerprint.
 assert.equal((await run('append to task t2: Check')).decision.reason,'no_progress')
 const stop=await run('stop task t2')
 target.turnId='replacement'
 await assert.rejects(router.resolve(stop.requestId,true))
 assert.equal(submitted.length,1)
 target.turnId='t2'
 const again=await run('stop task t2')
 drift=()=>{target.canStop=false}
 await assert.rejects(router.resolve(again.requestId,true))
 assert.equal(submitted.length,1)
 target.canStop=true;drift=()=>{}
 const permission=await run('append to task t2: Other')
 target.access='write'
 await assert.rejects(router.resolve(permission.requestId,true))
 target.access='read'
 const authority=await run('stop task t2')
 s.binding='new-authority'
 await assert.rejects(router.resolve(authority.requestId,true))
 assert.equal(submitted.length,1)
})
test('Deep planning re-observes live status without remapping a changed action target',async()=>{
 const s=state(),target=s.profiles[1].projects[0].chats[0]
 let drift=()=>{},n=0
 const router=createRouter({snapshot:()=>structuredClone(s),plan:async p=>{
  p.check();drift();p.check();return {plan:{order:[0]}}
 },confirm:async()=>({state:'queued',id:'cmd',message:'queued'})})
 const run=text=>router.run({mode:'Deep',requestId:'deep-fence'+ ++n,text})
 drift=()=>{s.profiles[2].quota='new';target.status='editing'}
 const read=await run('what is the second agent doing?')
 assert.equal(read.outcome,'observed')
 assert.equal(read.steps[0].target.revision,read.receipt.revision)
 drift=()=>{target.turnId='new-turn'}
 const stale=await run('stop task t2')
 assert.equal(stale.outcome,'blocked')
 assert.equal(stale.decision.reason,'stale')
 assert.equal(router.pending(),undefined)
})
test('nonblocking tools, cancellation, stale audio, offline restart, mute, no repeated completions',async t=>{
 let socket,release
 const sent=[],events=[],calls=[]
 const hold=new Promise(r=>release=r)
 const live=createLiveAssistant({proxy:()=>({}),allowed:()=>true,arm(){},revoke(){},emit:e=>events.push(e),
  loadSettings:()=>({assistantLive:{keyEnc:'enc:test',completion:true}}),decrypt:()=>'mock',tools:[{name:'read'},{name:'slow'}],
  connector:()=>{socket=new EventEmitter;socket.close=()=>{};socket.send=m=>{sent.push(m);return true};return socket},
  invokeTool:async name=>{calls.push(name);if(name==='slow')await hold;return {state:'observed'}}
 })
 t.after(()=>live.stop())
 async function start(){
  await live.handle('assistant:arm')
  const {id}=await live.handle('assistant:start',{root:'test',chat:'c',transport:1})
  socket.emit('open');socket.emit('message',{setupComplete:{}});return id
 }
 const id=await start()
 assert(sent[0].setup.tools[0].functionDeclarations.every(x=>x.behavior==='NON_BLOCKING'))
 const toolCall={functionCalls:[{id:'slow',name:'slow'},{id:'read',name:'read'},{id:'gone',name:'slow'}]}
 socket.emit('message',{toolCall});await wait()
 const responses=()=>sent.flatMap(x=>x.toolResponse?.functionResponses||[])
 assert.deepEqual(responses().map(x=>[x.id,x.scheduling]),[['read','WHEN_IDLE']])
 socket.emit('message',{toolCallCancellation:{ids:['gone']}})
 socket.emit('message',{toolCall})
 assert.equal(calls.length,3)
 const audio={modelTurn:{parts:[{inlineData:{mimeType:'audio/pcm;rate=24000',data:'AAA='}}]}}
 const sc=serverContent=>socket.emit('message',{serverContent})
 sc(audio);sc({interrupted:true,...audio});sc(audio)
 assert.equal(events.filter(x=>x.kind==='audio').length,1)
 sc({turnComplete:true});sc(audio)
 assert.equal(events.filter(x=>x.kind==='audio').length,2)
 const bytes=new ArrayBuffer(640)
 assert.equal((await live.handle('assistant:audio',{id,seq:3,bytes})).missing,2)
 assert.equal((await live.handle('assistant:audio',{id,seq:3,bytes})).ok,false)
 await live.handle('assistant:mute',{id,muted:true})
 assert.equal((await live.handle('assistant:audio',{id,seq:4,bytes})).ok,false)
 release();await wait()
 assert.deepEqual(responses().map(x=>[x.id,x.scheduling]),[['read','WHEN_IDLE'],['slow','SILENT']])
 for(const ok of [true,false])assert.equal(live.notifyCompletion({chatId:'c',turnId:'t',success:true}),ok)
 const old=socket
 old.emit('closed','offline')
 assert.notEqual(await start(),id)
 old.emit('message',{toolCall});old.emit('message',{serverContent:audio})
 await assert.rejects(live.handle('assistant:audio',{id,seq:5,bytes}))
 assert.equal(calls.length,3);assert.equal(responses().length,2)
 assert.equal(events.filter(x=>x.kind==='audio').length,2)
})
test('late ASR, interrupted output, card ID pinned at speech onset, UI/voice race, receipt replay',async()=>{
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'voice31-synthetic-'))
 const s=state(),out=[],rpc=[]
 let scope='a'.repeat(64),sessionId='v1',card,delivered=0
 const q=requests({current:()=>true,emit:e=>{if(e.kind==='question')card=e.id},send:r=>rpc.push(r)})
 function ask(id){
  q.receive(id,{itemId:'i',threadId:'thread',turnId:'t1',isBlocking:true,questions:[{id:'k',question:'Pick',header:'Pick',options:[{label:'A',description:''}]}]})
  s.question={id:card,chatId:'c1',turnId:'t1',options:['A']}
 }
 const opts={home,scope:()=>scope,live:()=>sessionId?{sessionId,dispatcher:true}:null,emit:e=>out.push(e),snapshot:()=>structuredClone(s),cardId:()=>card,
  safe:{isEncryptionAvailable:()=>true,encryptString:x=>Buffer.from(x),decryptString:b=>b.toString()},
  confirm:async step=>{
   if(step.kind==='answer'&&!q.answer(step.args.id,[step.args.label]))throw Error('stale')
   delivered++;return {state:'queued',id:'receipt'+delivered,message:'queued'}
  },receipt:id=>({commandId:id,state:'finished',code:'steer-delivered',chatId:'c2'})}
 const d=desk(opts),event=(kind,extra={})=>d.event({kind,id:sessionId,...extra})
 const begin=()=>{d.start({dispatcher:true,mode:'Fast'});event('ready',{generation:1})}
 const speak=()=>event('speech-start',{at:Date.now()-400})
 const say=async(text,finished=true)=>{event('transcript',{role:'user',text,finished});await wait()}
 const view=()=>d.handle('open')
 begin();const logical=(await view()).active
 speak();await say('Что делает ',false);event('turn-complete');await say('второй агент?');await say('второй агент?')
 assert.equal((await view()).rows.filter(x=>x.role==='user').length,1)
 assert.match((await view()).rows.at(-1).text,/t2/)
 event('transcript',{role:'assistant',text:'часть'});event('interrupted')
 assert((await view()).rows.at(-1).interrupted)
 ask(1);speak();ask(2);await say('Выбери первый вариант')
 assert.equal(rpc.length,0);assert.equal(out.at(-1).result.outcome,'blocked')
 speak();await say('Выбери первый вариант')
 const pending=out.at(-1).result
 assert.equal(pending.steps[0].kind,'answer')
 assert(q.answer(card,['A']))
 await assert.rejects(d.handle('resolve',{requestId:pending.requestId,accept:true}))
 ask(3);speak();await say('Выбери первый вариант')
 await d.handle('resolve',{requestId:out.at(-1).result.requestId,accept:true})
 assert(!q.answer(card,['A']));assert.deepEqual(rpc.map(x=>x.id),[2,3])
 event('ended');sessionId='v2';begin()
 d.event({kind:'transcript',id:'v1',role:'user',finished:true,text:'stale'})
 assert.equal((await view()).active,logical);assert(!JSON.stringify(await view()).includes('stale'))
 assert(d.resume().at(-1).activeTaskIds.includes('t2'))
 event('ended');sessionId=null
 const req={mode:'Auto',requestId:'persist',text:'Append to task t2: Check'}
 const resolve={requestId:req.requestId,accept:true}
 await d.handle('request',req);await d.handle('resolve',resolve)
 const restart=desk(opts)
 await restart.handle('open')
 const rows=(await restart.handle('export',{id:logical})).rows
 assert.equal(rows.filter(x=>x.eventId==='receipt2.finished').length,1)
 assert(rows.some(x=>x.speechAt<x.at&&x.generation===1))
 await restart.handle('request',req);await assert.rejects(restart.handle('resolve',resolve))
 assert.equal(delivered,2)
 scope='b'.repeat(64)
 await assert.rejects(restart.handle('export',{id:logical}))
 for(const action of ['select','delete','clear'])await assert.rejects(restart.handle('history',{action,id:logical}))
 assert.equal((await restart.handle('open')).rows.length,0)
})
test('44.1/48 kHz streaming duration, stopband, muted flush and silence gate',async()=>{
 const {capture,resampler,timing}=await import('../renderer/voice31-transport.mjs')
 for(const rate of [44100,48000]){
  const pcm=resampler(rate)
  let n=0
  for(let i=0;i<rate*3;i+=128)n+=pcm.convert(new Float32Array(Math.min(128,rate*3-i))).length
  assert.equal(n,48000)
  const tone=f=>pcm.convert(Float32Array.from({length:rate},(_,i)=>Math.sin(2*Math.PI*f*i/rate))).slice(128).reduce((a,b)=>a+b*b,0)
  assert(tone(11000)<tone(900)*.001)
  pcm.reset();assert(pcm.convert(new Float32Array(rate/50)).every(x=>x===0))
  const node={connect(){},disconnect(){}},gain={...node,gain:{}}
  const ctx={sampleRate:rate,createScriptProcessor:()=>node,createGain:()=>gain}
  const frames=[],barge=[]
  let enabled=true
  const stream=await capture({ctx,source:node,gate:true,current:()=>enabled,level(){},barge:x=>barge.push(x),backend(){},stats:timing(),failure:assert.fail,send:row=>{frames.push(row);return {ok:true,seq:row.seq}}})
  const push=async x=>{node.onaudioprocess({inputBuffer:{getChannelData:()=>new Float32Array(rate/50).fill(x)}});await wait()}
  await push(0);assert.equal(frames.length,0)
  await push(.2);assert.equal(barge.length,1);assert.equal(frames[0].bytes.byteLength,640)
  for(let i=0;i<20;i++)await push(0)
  assert(frames.at(-1).end);assert.equal(frames.length,11)
  enabled=false;stream.flush();await push(.8)
  assert.equal(frames.length,11);stream.disconnect()
 }
})
