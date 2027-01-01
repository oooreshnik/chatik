'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto')
const {createRequire}=require('node:module')
const {EventEmitter}=require('node:events')
const {createLiveAssistant}=require('../main/assistant-live')
const {normalizeCodexQuotaRead}=require('../main/provider-quota')
const root='C:/synthetic/root',profileId='primary',projectId='project',chatId='chat',epoch='a1111111-1111-4111-8111-111111111111'
const h=c=>c.repeat(64)
const packet=(tag,b=Buffer.alloc(0))=>Buffer.concat([Buffer.from([tag.charCodeAt(0),b.length>>8,b.length&255]),b])
const j=v=>packet('J',Buffer.from(JSON.stringify(v)))
const settle=()=>new Promise(r=>setImmediate(r))
function fixture({primary=true,configured=true,allow=true,pairing='paired'}={}){
 const filename=path.join(__dirname,'..','main','workspace.js'),source=fs.readFileSync(filename,'utf8').replace(/\r\n/g,'\n')
 const start=source.indexOf(' let deviceOwner29='),end=source.indexOf(' const profileRows=',start)
 assert(start>=0&&end>start)
 const body=source.slice(start,end)
 const db={root,projects:[root],projectRegistry:[{id:projectId,root,status:'active'}],chats:[{id:chatId,projectId,root}],planner:null,scheduledMessages:[],recoveryJournal:[],goalJournal:[],workflow:null}
 const wc={id:1,isDestroyed:()=>false},window={webContents:wc,isDestroyed:()=>false},writes=[],events=[],sent=[],confirms=[]
 let settings={},account=h('a'),route='https://synthetic.invalid',ownerAllowed=allow,pairState=pairing,module='installed',adapterReads=0,opens=0,stops=0,confirm=true,onData,onExit,ws
 const adapter={available:configured,inspect:async()=>{adapterReads++;return {module,pairing:pairState}},install:async()=>{module='installed';return {ok:true}},provision:async()=>{pairState='pending';return {pairing:pairState}},configure:async()=>{pairState='configured';return {pairing:pairState}},verify:async()=>{pairState='paired';return {pairing:pairState}},
  openRun:async()=>{opens++;return {writeLine:l=>{writes.push(JSON.parse(l));return true},onData:f=>{onData=f},onExit:f=>{onExit=f},stop:()=>{stops++}}},cancelPending:()=>{}}
 let clock=Date.now()
 const timers=new Map()
 const fixtureSetTimeout=(cb,ms)=>{const t={unref(){return this}};timers.set(t,{cb,at:clock+ms,ms});return t}
 const fixtureClearTimeout=t=>timers.delete(t)
 const advance=async ms=>{clock+=ms;for(const [t,v] of [...timers])if(v.at<=clock&&timers.delete(t))v.cb();await settle();await settle()}
 class FixtureDate extends Date{static now(){return clock}}
 const req=createRequire(filename),wrappedRequire=n=>n==='./device-main-adapter-29'?{createMainDeviceAdapter29:()=>adapter}:n==='./device-owner-29'?{createDeviceOwner29:o=>req(n).createDeviceOwner29({...o,now:()=>clock})}:req(n)
 const observed=Date.now()-1000,obs=normalizeCodexQuotaRead({accountId:'provider-synthetic',ordinaryUsageAllowed:true,rateLimits:{limitId:'codex',primary:{windowDurationMins:300,usedPercent:23,resetsAt:Math.floor((observed+3600000)/1000)}}},{profileId,epoch:'fixture_epoch',scopeConfirmed:true,before:{userId:'fixture',account:{type:'chatgpt',email:'fixture@example.invalid'}},after:{userId:'fixture',account:{type:'chatgpt',email:'fixture@example.invalid'}},checkedAt:observed})
 const context=vm.createContext({require:wrappedRequire,db,workProfile:{id:primary?'primary':'other',secondary:!primary},controlAvailable:()=>ownerAllowed,currentAlarmScope:()=>({profile:profileId,kind:'pro',account}),env:()=>({HTTPS_PROXY:route}),digestRecovery:s=>crypto.createHash('sha256').update(String(s)).digest('hex'),loadSettings:()=>settings,saveSettings:s=>{settings=s},win:()=>window,app:{},dialog:{showMessageBox:async(_w,d)=>{confirms.push(d);return {response:confirm?1:0}}},inform:e=>events.push(e),setImmediate,clearImmediate,setTimeout:fixtureSetTimeout,clearTimeout:fixtureClearTimeout,Date:FixtureDate,assistantAvailable:()=>ownerAllowed,artifactView:{epoch,db,root,chatId,projectId,renderer:wc},quotaDeviceSources:()=>({profileId,epoch:'fixture_epoch',observation:obs,observationState:'current',peers:[]}),commandJournal:{rows:()=>[{turnId:'fixture-turn',projectId,chatId,provider:'codex',status:'thinking',label:'Private task title',updatedAt:observed,startedAt:observed,endedAt:null,active:true,quotaStop:false}]}})
 vm.runInContext(body,context)
 const call=(kind,payload={})=>{context.kind=kind;context.payload=payload;return vm.runInContext('deviceAction29(kind,payload)',context)}
 const live=createLiveAssistant({proxy:()=>({type:'http',host:'localhost',port:9999}),allowed:()=>ownerAllowed,emit:e=>events.push(e),arm:()=>{},revoke:()=>{},loadSettings:()=>({assistantLive:{keyEnc:'enc:fixture',seconds:120}}),saveSettings:()=>{},encrypt:()=>'',decrypt:()=> 'synthetic',m5InputScope:()=>vm.runInContext('m5InputScope()',context),connector:()=>{ws=new EventEmitter;ws.send=x=>(sent.push(x),true);ws.close=()=>{};return ws}})
 context.liveAssistant=live
 const feeds=v=>onData(j(v))
 const connect=async({voice=false,control=true}={})=>{await call('status');await call('connect');feeds({kind:'listening'});if(control)feeds({kind:'channel',role:'control',state:'connected'});if(voice)feeds({kind:'channel',role:'voice',state:'connected'});await settle();await settle()}
 const consent=(q=true,t=true,n=true)=>call('consent',{localQuotaEnabled:q,notifyQuotaRestored:q&&n,shareTasksEnabled:t})
 const ackQuota=async revision=>{feeds({kind:'quota-result',roster_revision:revision,result:'committed'});await settle();await settle()}
 const current=()=>vm.runInContext('deviceStatus29()',context),scope=()=>vm.runInContext('m5InputScope()',context)
 const startLive=async()=>{await live.handle('assistant:arm',{root,chat:chatId,inputSource:'m5'});await live.handle('assistant:start',{root,chat:chatId,inputSource:'m5'});ws.emit('open');ws.emit('message',{setupComplete:{}})}
 const dispose=()=>{vm.runInContext("closeDeviceOwner29('fixture-done')",context);live.stop()}
 return {context,db,call,live,writes,events,sent,confirms,connect,dispose,consent,ackQuota,current,scope,startLive,advance,timerDelays:()=>[...timers.values()].map(v=>v.ms).sort((a,b)=>a-b),feed:feeds,packet:b=>onData(b),setRoute:x=>{route=x},setAccount:x=>{account=x},setAllow:x=>{ownerAllowed=x},setConfirm:x=>{confirm=x},inspectCount:()=>adapterReads,opens:()=>opens,stops:()=>stops,settings:()=>settings,selectEpoch:x=>{context.artifactView={...context.artifactView,epoch:x}},tick:()=>vm.runInContext('queueDeviceTick29()',context)}
}
test('device IPC status is actual main-frame path before init; unavailable/secondary owner no adapter inspect',async()=>{
 const source=fs.readFileSync(path.join(__dirname,'..','main','workspace.js'),'utf8').replace(/\r\n/g,'\n')
 const dispatch=source.slice(source.indexOf(' const dispatch=async'),source.indexOf('  init()\n  if(typeof op',source.indexOf(' const dispatch=async')))
 assert(dispatch.includes("op.startsWith('devices:')")&&dispatch.includes('return deviceAction29(op.slice(8),a)')&&dispatch.includes('e.sender!==win().webContents'))
 for(const mode of [{primary:false},{allow:false}]){
  const f=fixture(mode);try{const v=await f.call('status');assert.equal(v.available,false);assert.equal(f.inspectCount(),0);assert.equal(f.opens(),0);assert.equal(f.scope(),null)}finally{f.dispose()}
 }
})
test('actual owner consent defaults false, native confirmation, hashed account binding, route generation and revoke',async()=>{
 const f=fixture()
 try{
  const s=await f.call('status');assert.equal(s.module,'installed');assert.equal(s.localQuotaEnabled,false);assert.equal(s.shareTasksEnabled,false);assert.equal(f.opens(),0)
  f.setConfirm(false);await f.consent();assert.equal(f.settings().device29Consent,undefined)
  f.setConfirm(true);await f.consent();const c=f.settings().device29Consent
  assert.equal(c.ownerEpoch,h('a'));assert.equal(c.profileId,'primary');assert.equal(c.notifyQuotaRestored,true);assert.equal(c.shareTasksEnabled,true)
  await f.connect();assert.equal(f.current().connected,true);const old=f.scope();assert(old);assert.equal(old.consumerSession,'dashboard');assert.equal(old.chatId,chatId)
  f.setRoute('https://new.invalid');assert.equal(f.scope(),null);assert(f.stops()>=1)
  await f.call('status');assert.equal(f.current().localQuotaEnabled,true)
  f.setAccount(h('b'));await f.call('status');assert.equal(f.current().localQuotaEnabled,false);assert.equal(f.current().shareTasksEnabled,false)
 }finally{f.dispose()}
})
test('V10 control-only idle arm, authenticated physical PTT and normal handoff; selection and expired loss revoke Live',async()=>{
 const f=fixture()
 try{
  await f.connect();assert.equal(f.current().controlReady,true);assert.equal(f.current().voiceChannel,false);assert.equal(f.current().voiceReady,true)
  await f.startLive();assert.equal(f.scope().selectionEpoch,epoch);assert.equal(f.scope().windowId,'1')
  const conversation=f.live.currentScope();assert(conversation)
  // Idle longer than grace, then physical control -> voice -> control.
  assert.deepEqual(f.timerDelays(),[1200]);await f.advance(11000);assert.deepEqual(f.timerDelays(),[1200])
  f.feed({kind:'channel',role:'control',state:'disconnected'});await settle()
  assert.equal(f.current().connected,false);assert(f.scope());assert.deepEqual(f.timerDelays(),[1200,4100]);await f.advance(600)
  f.feed({kind:'channel',role:'voice',state:'connected'});await settle();assert(f.scope());assert.deepEqual(f.timerDelays(),[1200])
  const pcm=Buffer.alloc(640);pcm.writeInt16LE(-32768,0);pcm.writeInt16LE(32767,2)
  f.packet(packet('B'));for(let i=0;i<5;i++)f.packet(packet('F',pcm));assert.equal(f.sent.filter(x=>x.realtimeInput?.audio).length,0)
  f.packet(packet('E'));assert.equal(f.sent.filter(x=>x.realtimeInput?.audio).length,1);assert.equal(f.sent.at(-1).realtimeInput.audioStreamEnd,true)
  f.feed({kind:'channel',role:'voice',state:'disconnected'});await settle();assert(f.scope());assert.equal(f.current().connected,false)
  await f.advance(600);f.feed({kind:'channel',role:'control',state:'connected'});await settle()
  assert.equal(f.current().voiceChannel,false);assert.deepEqual(f.live.currentScope(),conversation);assert.deepEqual(f.timerDelays(),[1200])
  // A second capture cannot follow a changed selected workspace/chat lease.
  f.feed({kind:'channel',role:'control',state:'disconnected'});f.feed({kind:'channel',role:'voice',state:'connected'});await settle()
  f.packet(packet('B'));f.packet(packet('F',pcm));f.selectEpoch('b1111111-1111-4111-8111-111111111111')
  for(let i=0;i<4;i++)f.packet(packet('F',pcm));f.packet(packet('E'))
  assert.equal(f.sent.filter(x=>x.realtimeInput?.audio).length,1)
  assert.equal(f.live.revalidateM5Input(),false);assert.equal(f.live.currentScope(),null)
  // Genuine loss of both authenticated channels expires without new events.
  await f.startLive();f.feed({kind:'channel',role:'voice',state:'disconnected'});await settle();assert(f.scope());assert(f.live.currentScope())
  await f.advance(4101);assert.equal(f.live.currentScope(),null);assert.equal(f.scope(),null);assert.equal(f.current().voiceReady,false)
 }finally{f.dispose();assert.deepEqual(f.timerDelays(),[])}
})
test('owner scope change during handoff revokes Live immediately, not after grace',async()=>{
 const f=fixture()
 try{
  await f.connect();await f.startLive();f.feed({kind:'channel',role:'control',state:'disconnected'});await settle();assert(f.scope());assert(f.live.currentScope())
  f.setAccount(h('b'));f.tick();await settle();assert.equal(f.scope(),null);assert.equal(f.live.currentScope(),null);assert.deepEqual(f.timerDelays(),[]);assert(f.stops()>=1)
 }finally{f.dispose()}
})
test('actual workspace quota/task output uses separate consent, records physical CQACK, no raw task labels, and exact notice receipt',async()=>{
 const f=fixture()
 try{
  await f.call('status');await f.consent();await f.connect()
  const quota=f.writes.find(x=>x.kind==='quota'),task=f.writes.find(x=>x.kind==='task')
  assert(quota&&task);assert.equal(quota.rows[0].five_remaining,77);assert(!JSON.stringify(task).includes('Private task title'));assert.match(task.text,/^P1 #[0-9A-F]{8} THINKING$/)
  assert.equal(f.current().quotaOutput.committed,false)
  f.feed({kind:'task-result',attempt_id:task.attempt_id,result:'accepted'})
  await f.ackQuota(quota.roster_revision)
  assert.equal(f.current().quotaOutput.committed,true)
  const c=vm.runInContext('deviceQuotaCommit29',f.context);assert.equal(c.transportRevision,quota.roster_revision)
  f.context.candidate={type:'quota-restored',event_id:'m5-quota:'+h('f'),slot:0,at:Math.floor(Date.now()/1000),roster_revision:c.rosterRevision}
  assert.equal(vm.runInContext('deviceQuotaRestoreCandidate29(candidate)',f.context),true)
  const notice=f.writes.find(x=>x.kind==='notice');assert.equal(notice.roster_revision,quota.roster_revision);assert.equal(f.current().quotaNoticeState,'awaiting-receipt')
  f.feed({kind:'notice-result',event_id:notice.event_id,result:'queued'});assert.equal(f.current().quotaNoticeState,'queued')
  f.feed({kind:'notice-result',event_id:notice.event_id,result:'delivered'});assert.equal(f.current().quotaNoticeState,'delivered')
  f.feed({kind:'notice-result',event_id:notice.event_id,result:'read'});assert.equal(f.current().quotaNoticeState,'read')
  f.context.candidate={...f.context.candidate,event_id:'m5-quota:'+h('e'),roster_revision:c.rosterRevision+1}
  assert.equal(vm.runInContext('deviceQuotaRestoreCandidate29(candidate)',f.context),false)
  assert.equal(f.writes.filter(x=>x.kind==='notice').length,1)
  for(const event of f.events.filter(x=>x.kind==='devices:status'))assert.deepEqual(Object.keys(event),['kind'])
 }finally{f.dispose()}
})
test('configured pairing verification does not display password, and stop invalidates owner generation',async()=>{
 const f=fixture({pairing:'configured'})
 try{
  await f.call('status');const before=vm.runInContext('deviceScope29()',f.context)
  await f.call('pair',{host:'',ssid:'',password:'synthetic-secret',port:''})
  assert.equal(f.current().pairing,'paired');assert(!JSON.stringify(f.confirms).includes('synthetic-secret'))
  await f.connect();assert(f.current().connected)
  vm.runInContext("closeDeviceOwner29('reset')",f.context)
  const next=vm.runInContext('deviceScope29()',f.context)
  assert.notEqual(before.routeEpoch,next.routeEpoch);assert.equal(before.ownerEpoch,next.ownerEpoch);assert(f.stops()>=1);assert.equal(f.scope(),null)
 }finally{f.dispose()}
})

test('cached devices:peek does not create owner or re-inspect installed native module',async()=>{
 const f=fixture()
 try{
  const empty=await f.call('peek');assert.equal(empty.available,false);assert.equal(f.inspectCount(),0);assert.equal(f.opens(),0)
  await f.call('status');assert.equal(f.inspectCount(),1)
  for(let i=0;i<3;i++){const v=await f.call('peek');assert.equal(v.module,'installed')}
  assert.equal(f.inspectCount(),1);assert.equal(f.opens(),0)
  await assert.rejects(f.call('peek',{probe:true}),/Invalid device request/)
  f.setAllow(false);const denied=await f.call('peek');assert.equal(denied.available,false);assert.equal(denied.reason,'owner-required');assert.equal(f.inspectCount(),1)
 }finally{f.dispose()}
})
