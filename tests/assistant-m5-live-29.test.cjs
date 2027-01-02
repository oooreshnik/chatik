'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {EventEmitter}=require('node:events')
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm')
const {createLiveAssistant}=require('../main/assistant-live')
const {createDevicePipe29}=require('../main/device-pipe-controller-29')
const {packPCM16,samplesOf}=require('../main/assistant-m5-input-29')
const root='C:/synthetic/chat',profileId='primary',projectId='project',chatId='chat'
const binding={profileId,projectId,chatId,root,deviceSession:'device-session',consumerSession:'dashboard',routeEpoch:'route-1'}
const dashboard={profileId,projectId:'dashboard',chatId:'dashboard',deviceSession:'device-session',consumerSession:'dashboard',routeEpoch:'route-1'}
function fixture(){
 let selected={...binding},permitted=true,ws,connects=0,sendFail=false
 const sent=[],events=[]
 const live=createLiveAssistant({proxy:()=>({type:'http',host:'localhost',port:9999}),allowed:()=>permitted,emit:x=>events.push(x),arm:()=>{},revoke:()=>{},loadSettings:()=>({assistantLive:{keyEnc:'enc:fixture',seconds:180}}),saveSettings:()=>{},encrypt:()=>'',decrypt:()=> 'synthetic',m5InputScope:()=>selected,connector:()=>{connects++;ws=new EventEmitter;ws.send=x=>{if(sendFail&&x.realtimeInput?.audio)return false;sent.push(x);return true};ws.close=()=>{};return ws}})
 const start=async(input='m5')=>{const args={root,chat:chatId,...(input==='m5'?{inputSource:'m5'}:{})};await live.handle('assistant:arm',args);const s=await live.handle('assistant:start',args);ws.emit('open');ws.emit('message',{setupComplete:{}});return s}
 return {live,start,sent,events,connects:()=>connects,change:x=>{selected=x},permitted:v=>{permitted=v},failSend:()=>{sendFail=true}}
}
const packet=(tag,data=Buffer.alloc(0))=>{const h=Buffer.alloc(3);h[0]=tag;h.writeUInt16BE(data.length,1);return Buffer.concat([h,data])}
const json=v=>packet(0x4a,Buffer.from(JSON.stringify(v)))
function nativePipe(f){
 const pipe=createDevicePipe29({scope:dashboard,currentScope:()=>dashboard,authorized:()=>true,writeLine:()=>true,captureVoiceScope:b=>f.live.captureM5Scope(b),voiceAuthorized:(t,b)=>f.live.m5CaptureAllowed(t,b),onPCM:(pcm,b,t)=>f.live.acceptM5PCM(pcm,b,t)})
 assert(pipe.read(json({kind:'listening'})));assert(pipe.read(json({kind:'channel',role:'voice',state:'connected'})))
 return pipe
}
const nativeFrame=()=>{const b=Buffer.alloc(640);for(let i=0;i<320;i++)b.writeInt16LE([-32768,-1,0,1,32767][i%5],i*2);return b}
const audio=f=>f.sent.filter(x=>x.realtimeInput?.audio)
test('missing verified M5 scope cannot arm or invoke provider; PC remains default',async()=>{
 const f=fixture();f.change(null)
 try{assert.deepEqual((await f.live.handle('assistant:status')).inputSources,{pc:true,m5:false});await assert.rejects(f.live.handle('assistant:arm',{root,chat:chatId,inputSource:'m5'}));assert.equal(f.connects(),0)
 const s=await f.start('pc');assert.equal(s.inputSource,undefined);assert.equal((await f.live.handle('assistant:audio',{id:s.id,bytes:new ArrayBuffer(16)})).ok,true);assert.equal(audio(f).length,1);assert.equal(f.live.captureM5Scope(dashboard),null)}finally{f.live.stop()}
})
test('M5 arm→start pins actual live chat and dashboard transport; no implicit downgrade',async()=>{
 const f=fixture()
 try{
  await f.live.handle('assistant:arm',{root,chat:chatId,inputSource:'m5'})
  await assert.rejects(f.live.handle('assistant:start',{root,chat:chatId}))
  assert.equal(f.connects(),0)
  await f.live.handle('assistant:arm',{root,chat:chatId,inputSource:'m5'})
  f.change({...binding,routeEpoch:'route-2'})
  await assert.rejects(f.live.handle('assistant:start',{root,chat:chatId,inputSource:'m5'}))
  assert.equal(f.connects(),0)
 }finally{f.live.stop()}
})
test('actual native pipe B/F/E release sends exact PCM16 only after E, plus stream end, through existing Live',async()=>{
 const f=fixture()
 try{
  const s=await f.start();assert.equal(s.inputSource,'m5');assert.equal(f.connects(),1);assert.equal(f.live.currentScope().inputSource,'m5')
  await assert.rejects(f.live.handle('assistant:audio',{id:s.id,bytes:new ArrayBuffer(16)}))
  const p=nativePipe(f);assert(p.read(packet(0x42)))
  const frame=nativeFrame();for(let i=0;i<5;i++)assert(p.read(packet(0x46,frame)))
  assert.equal(audio(f).length,0)
  assert(p.read(packet(0x45)))
  assert.equal(audio(f).length,1);assert.equal(audio(f)[0].realtimeInput.audio.mimeType,'audio/pcm;rate=16000')
  assert.deepEqual(Buffer.from(audio(f)[0].realtimeInput.audio.data,'base64'),Buffer.concat(Array(5).fill(frame)))
  assert.equal(f.sent.at(-1).realtimeInput.audioStreamEnd,true);assert(f.events.some(x=>x.kind==='m5-input-sent'))
 }finally{f.live.stop()}
})
test('wrong dashboard route/profile/device, actual scope change, mute, revoked owner, old ticket and forged ticket fail closed',async()=>{
 const f=fixture()
 try{
  const s=await f.start()
  for(const b of [{...dashboard,profileId:'peer'},{...dashboard,deviceSession:'other'},{...dashboard,routeEpoch:'other'},{...dashboard,consumerSession:'wrong'},{...dashboard,projectId:'other'}])assert.equal(f.live.captureM5Scope(b),null)
  const ticket=f.live.captureM5Scope(dashboard);assert(ticket);assert(f.live.m5CaptureAllowed(ticket,dashboard))
  const bad=new Float32Array(1600).fill(.25).buffer
  assert.equal(f.live.acceptM5PCM(bad,dashboard,{}),false);assert(new Float32Array(bad).every(v=>v===0))
  await f.live.handle('assistant:mute',{id:s.id,muted:true});assert.equal(f.live.m5CaptureAllowed(ticket,dashboard),false)
  await f.live.handle('assistant:mute',{id:s.id,muted:false})
  const next=f.live.captureM5Scope(dashboard);assert(next);assert.equal(f.live.m5CaptureAllowed(ticket,dashboard),false)
  f.change({...binding,chatId:'other'});assert.equal(f.live.m5CaptureAllowed(next,dashboard),false)
  assert.equal(f.live.revalidateM5Input(),false);assert.equal(f.live.currentScope(),null)
  assert.equal(audio(f).length,0)
 }finally{f.live.stop()}
})
test('physical abort, scope loss mid-capture and disconnected voice never pass incomplete PCM',async()=>{
 const f=fixture()
 try{
  await f.start();const p=nativePipe(f)
  assert(p.read(packet(0x42)));for(let i=0;i<5;i++)assert(p.read(packet(0x46,nativeFrame())))
  assert(p.read(packet(0x41)));assert.equal(audio(f).length,0)
  assert(p.read(packet(0x42)));assert(p.read(packet(0x46,nativeFrame())))
  f.change({...binding,chatId:'other'});for(let i=0;i<4;i++)assert(p.read(packet(0x46,nativeFrame())))
  assert(p.read(packet(0x45)));assert.equal(audio(f).length,0)
  f.change({...binding});assert(p.read(packet(0x42)));assert(p.read(packet(0x46,nativeFrame())))
  assert(p.read(json({kind:'channel',role:'voice',state:'disconnected'})));assert.equal(audio(f).length,0)
 }finally{f.live.stop()}
})
test('invalid sample buffers, excessive burst and replay are refused before any audio; valid complete capture is one-shot and wiped',async()=>{
 const f=fixture()
 try{
  await f.start()
  for(const x of [new Float32Array(320).buffer,new Float32Array(1601).buffer,new Float32Array(1600).fill(NaN).buffer,new Float32Array(1600).fill(2).buffer,new Float32Array(32000).buffer]){
   const t=f.live.captureM5Scope(dashboard);assert.equal(f.live.acceptM5PCM(x,dashboard,t),false);assert.equal(audio(f).length,0)
  }
  const ticket=f.live.captureM5Scope(dashboard),buffer=new Float32Array(1600).fill(.5).buffer
  assert(f.live.acceptM5PCM(buffer,dashboard,ticket));assert(new Float32Array(buffer).every(x=>x===0));assert.equal(audio(f).length,1)
  assert.equal(f.live.acceptM5PCM(new Float32Array(1600).buffer,dashboard,ticket),false);assert.equal(audio(f).length,1)
 }finally{f.live.stop()}
})
test('native transfer failure stops session without replay; M5 scope switch cannot rebind the same Live session',async()=>{
 const f=fixture()
 try{const s=await f.start(),t=f.live.captureM5Scope(dashboard);f.failSend();assert.equal(f.live.acceptM5PCM(new Float32Array(1600).buffer,dashboard,t),false);assert.equal(f.live.currentScope(),null);assert.equal(audio(f).length,0)
 const g=fixture();try{const x=await g.start();const a=await g.live.handle('assistant:scope',{id:x.id,root,chat:'other'});assert.equal(a.ok,false);assert.equal(g.live.currentScope(),null)}finally{g.live.stop()}
 }finally{f.live.stop()}
})
// Execute actual renderer module in a synthetic DOM/audio/IPC environment.
// No Electron app, microphone, system audio, device, or provider connection.
async function rendererFixture({available=true}={}){
 const {timing,capture}=await import('../renderer/voice31-transport.mjs')
 let mediaCalls=0,contexts=0,event,controller,current={root,chat:chatId},m5Available=available
 const calls=[],made=[],tracks=[{stop(){},addEventListener(){},enabled:true}],noop=()=>{}
 class El{
  constructor(tag='div'){this.tagName=tag;this.attrs={};this.children=[];this.style={};this.hidden=false;this.disabled=false;this.value='';this.textContent='';this.open=false;this.dataset={}}
  setAttribute(k,v){this.attrs[k]=v;if(k==='value')this.value=v}
  append(...x){this.children.push(...x)} before(...x){this.children.push(...x)} after(...x){this.children.push(...x)}
  focus(){} querySelector(){return controls} replaceChildren(...x){this.children=[...x]} get childElementCount(){return this.children.length}
 }
 const controls=new El(),mic=new El(),dialog=new El('dialog'),elements={}
 for(const k of ['start','mute','stop','close','key','voice','duration','search','completion','memory','dispatcher','save','remove','fallbackButton','info','refs','autoToggle','interrupt','memoryReviewSave','memoryField','memoryScope'])elements[k]=new El()
 const view=new Proxy({dialog,panel:new El(),...elements,ready:()=>true,open:()=>{dialog.open=true},dismiss:()=>{dialog.open=false},setBusy:()=>{elements.start.disabled=false}}, {get:(x,k)=>k in x?x[k]:noop})
 class AC{constructor(){contexts++;this.state='running';this.sampleRate=48000;this.destination={};this.currentTime=0}async resume(){} close(){}createMediaStreamSource(){return {connect:noop,disconnect:noop}}createScriptProcessor(){return {connect:noop,disconnect:noop}}createGain(){return {gain:{value:0},connect:noop}}}
 const context=vm.createContext({console,performance,Date,JSON,Promise,AudioContext:AC,timing,capture,panel:()=>new Proxy({options:()=>({transport:1})},{get:(x,k)=>x[k]||noop}),document:{createElement:t=>{const e=new El(t);made.push(e);return e},getElementById:id=>id==='voiceButton'||id==='attach'?mic:null,activeElement:null,body:{}},window:{addEventListener(){}},navigator:{mediaDevices:{getUserMedia:async()=>{mediaCalls++;return {getTracks:()=>tracks,getAudioTracks:()=>tracks}}}},assistantView:()=>view,mountFallback:()=>({release:noop,open:noop}),pcm16:()=>new Int16Array(8)})
 let text=fs.readFileSync(path.join(__dirname,'..','renderer','assistant-live.mjs'),'utf8').replace(/^import .*$/gm,'').replace(/^export \{pcm16\}$/m,'').replace('export function mountAssistant','function mountAssistant')
 vm.runInContext(text+'\nthis.mountAssistant=mountAssistant',context)
 const call=async(op,v)=>{calls.push([op,v]);if(op==='assistant:status')return {configured:true,inputSources:{pc:true,m5:m5Available}};if(op==='assistant:start')return {id:'live',seconds:180,...(v?.inputSource==='m5'?{inputSource:'m5'}:{})};return {ok:true}}
 controller=context.mountAssistant({call,api:{event:fn=>event=fn},notify:noop,allowed:()=>true,context:()=>current,profileId:()=>profileId,prepareScope:async()=>true})
 const open=()=>made.find(e=>e.attrs.id==='assistantLiveButton').onclick()
 const choose=v=>{const s=made.find(e=>e.tagName==='select'&&e.attrs['aria-label']);s.value=v;s.onchange()}
 return {open,choose,start:()=>elements.start.onclick(),mute:()=>elements.mute.onclick(),stop:()=>controller.stop(),calls,media:()=>mediaCalls,contexts:()=>contexts,ready:()=>event({type:'assistant-live',kind:'ready',id:'live'}),device:v=>{m5Available=v;event({kind:'devices:status'})},scopeChange:()=>{current={root,chat:'other'};controller.sync()}}
}
test('renderer explicit M5 selection skips getUserMedia but keeps AudioContext, uses M5 arm/start, and mute works',async()=>{
 const f=await rendererFixture();await f.open();f.choose('m5');await f.start();f.ready()
 assert.equal(f.media(),0);assert.equal(f.contexts(),1)
 assert.equal(f.calls.find(x=>x[0]==='assistant:arm')[1].inputSource,'m5');assert.equal(f.calls.find(x=>x[0]==='assistant:start')[1].inputSource,'m5')
 await f.mute();assert.equal(f.calls.find(x=>x[0]==='assistant:mute')[1].muted,true)
 f.scopeChange();await new Promise(r=>setImmediate(r));assert(f.calls.some(x=>x[0]==='assistant:stop'));assert(!f.calls.some(x=>x[0]==='assistant:scope'))
})
test('renderer PC default still requests microphone, and selected M5 becoming unavailable never falls back to PC',async()=>{
 const pc=await rendererFixture();await pc.open();await pc.start();assert.equal(pc.media(),1);assert.equal(pc.calls.find(x=>x[0]==='assistant:arm')[1].inputSource,undefined);pc.stop()
 const m=await rendererFixture();await m.open();m.choose('m5');m.device(false);await new Promise(r=>setImmediate(r));await m.start()
 assert.equal(m.media(),0);assert(!m.calls.some(x=>x[0]==='assistant:start'));m.choose('pc');await m.start();assert.equal(m.media(),1);m.stop()
})
