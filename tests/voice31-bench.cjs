'use strict'
// No Electron, provider credentials or real content. Run with node tests/voice31-bench.cjs
const assert=require('node:assert/strict'),os=require('node:os'),fs=require('node:fs')
const {createRouter}=require('../main/voice-router')
const {createVoiceDispatcher}=require('../main/voice-dispatcher')
const {planner}=require('../main/voice-plan')
const scenarios=[
 ['profiles','profiles'],['какие у меня профили?','profiles'],['list profiles','profiles'],
 ['tasks','status'],['статус агента','status'],['how many tasks','status'],
 ['projects','projects'],['чаты','chats'],['что в очереди?','queue'],['Открой профиль Почта','openProfile'],
 ['открой чат Заметки','openChat'],['Останови задачу t','stop'],
 ['профили и очередь','profiles,queue'],['projects and tasks','projects,status']
]
const intents=Array.from({length:168},(_,i)=>{
 const [text,op]=scenarios[i%scenarios.length],n=1+Math.floor(i/scenarios.length)
 if(n===1)return [text,op,n]
 const scoped=['tasks','статус агента','how many tasks','projects','чаты','что в очереди?']
 const suffix=' в профиле Почта '+n
 let value=text.replace(/\?$/,'')
 if(scoped.includes(text))value+=suffix
 else if(['openChat','openProfile','stop'].includes(op))value+=' '+n
 else if(op.includes(','))value+=suffix
 return [value,op,n]
})
const uniqueIntents=new Set(intents.map(([text])=>text)).size
assert.ok(uniqueIntents>=100)
let suffix=''
const snapshot=()=>({binding:'scope',profileId:'a',projectId:'p',chatId:'ch',queue:[{status:'planned'}],profiles:[
 {id:'a',name:'Работа',busy:true,epoch:'e1',projects:[{id:'p',name:'План',chats:[{id:'ch',name:'Заметки'+suffix,status:'working',turnId:'t'+suffix,access:'read',canStop:true}]}]},
 {id:'b',name:'Почта'+suffix,busy:false,epoch:'e2',projects:[]}]})
const targets=()=>snapshot().profiles.map(x=>({profileId:x.id,available:true,epoch:x.epoch,name:x.name,status:x.busy?'working':'idle',projects:x.projects,tasks:[]}))
const baseline=createVoiceDispatcher({authorized:()=>true,targets})
const summary=a=>{
 if(!a.length)return null
 const v=a.slice().sort((x,y)=>x-y),p=q=>+v[Math.ceil(q*v.length)-1].toFixed(4)
 return {n:a.length,median:p(.5),p95:p(.95)}
}
const plan=planner({proxy:()=>({type:'synthetic'}),key:()=>'dummy',consent:async()=>true,
 request:async(_proxy,_url,init)=>{
  const {options}=JSON.parse(JSON.parse(init.body).contents[0].parts[0].text)
  const data=JSON.stringify({order:options.map((_,i)=>i)})
  return new Response('data: '+JSON.stringify({candidates:[{content:{parts:[{text:data}]}}]})+'\n\n')
 }})
async function run(mode){
 const rows=[],first=[],local=[],provider=[],total=[]
 let escalations=0,proposed=0,cancelled=0,observed=0,clarify=0,errors=0,calls=0,n=0
 let router
 for(const [text,expected,index] of intents){
  suffix=index===1?'':' '+index
  // Separate synthetic sessions of four attempts. Production caps stay in force.
  if(n%4===0)router=createRouter({snapshot,plan,confirm(){throw Error('No external operations')}})
  const p=await router.run({mode,text,requestId:'i'+ ++n})
  const t=p.timing
  calls+=t.calls
  if(p.decision.route==='Deep'){escalations++;provider.push(t.providerMs)}
  else assert.equal(t.calls,0)
  if(t.firstActionMs!==null)first.push(t.firstActionMs)
  local.push(t.localMs);total.push(t.totalMs)
  if(p.decision.route==='Fast'&&!expected.includes(','))rows.push(t.localMs)
  if(mode==='Fast'&&expected.includes(',')&&p.decision.reason==='complex'){clarify++;continue}
  if(p.steps.map(x=>x.capability).join(',')!==expected){errors++;continue}
  if(p.outcome==='pending'){proposed++;if((await router.resolve(p.requestId,false)).outcome==='cancelled')cancelled++}
  else if(p.outcome==='observed')observed++
  else errors++
 }
 assert.equal(errors,0)
 if(mode!=='Deep')assert.equal(calls,mode==='Auto'?24:0)
 return {mode,n,localMs:summary(local),exactFastMs:summary(rows),firstActionMs:summary(first),syntheticPlannerMs:summary(provider),totalMs:summary(total),observed,proposed,cancelled,clarify,errors,escalations,syntheticCalls:calls,networkCalls:0,realTokens:0}
}
async function voice(){
 const {audioQueue,timing}=await import('../renderer/voice31-transport.mjs')
 const {pcm16}=await import('../renderer/assistant-pcm.mjs')
 const {resampler}=await import('../renderer/voice31-transport.mjs'),converter=resampler(48000)
 const before=[],after=[]
 for(const [size,rows] of [[4096,before],[960,after]]){
  const samples=new Float32Array(size).fill(.05)
  for(let i=0;i<1000;i++){const t=performance.now();if(rows===before)pcm16(samples,48000);else converter.convert(samples);rows.push(performance.now()-t)}
 }
 // Discrete timeline with identical periodic synthetic IPC stalls.
 const oldAck=[]
 let next=0,drops=0,count=0,clock=0,finish=null,due=0
 const latency=t=>t%1000<130?110:3
 for(let at=0;at<60000;at+=4096/48){count++;if(at<next)drops++;else{next=at+latency(at);oldAck.push(next-at)}}
 const stats=timing(),q=audioQueue({stats,clock:()=>clock,send:({seq})=>new Promise(r=>{due=clock+latency(clock);finish=()=>{finish=null;r({ok:true,seq})}}),failure:()=>assert.fail()})
 const drain=async t=>{while(finish&&due<=t){clock=due;finish();await new Promise(setImmediate)}}
 for(let at=0;at<60000;at+=20){await drain(at);clock=at;q.push(new ArrayBuffer(640),clock)}
 await drain(Infinity);q.close()
 return {durationSyntheticMs:60000,delayModel:'110 ms for first 130 ms each second; otherwise 3 ms',preview2:{frameMs:4096/48,captured:count,captureAck:summary(oldAck),drops,lossPercent:100*drops/count,pcmMs:summary(before)},candidate:{frameMs:20,pcmMs:summary(after),...stats.summary()}}
}
;(async()=>{
 const times=[]
 for(let i=0;i<intents.length;i++){
  const t=performance.now()
  await baseline.invoke('list_profiles',{},{dispatcher:true,dispatcherSession:'fixture'})
  times.push(performance.now()-t)
 }
 const output={uniqueIntents,platform:process.platform,cpu:os.cpus()[0].model,node:process.version,preview2:{listProfilesToolMs:summary(times),textRouting:null,cloudLatency:null},modes:[],audio:await voice()}
 for(const mode of ['Auto','Fast','Deep'])output.modes.push(await run(mode))
 fs.mkdirSync('qa31',{recursive:true})
 fs.writeFileSync('qa31/bench.json',JSON.stringify(output,null,2))
 console.log(JSON.stringify(output))
})().catch(e=>{console.error(e);process.exitCode=1})
