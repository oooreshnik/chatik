'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {EventEmitter}=require('node:events')
const {PassThrough,Writable}=require('node:stream')
const {readExecutionProof29,createExecutionGate29,claimExecutionGate29,executionTurnBinding29}=require('../main/owner-execution-proof-29')
const agents=require('../main/agents')
const t=Date.now(),h=c=>c.repeat(64)
const account=(user='fixture-user',workspace='Fixture')=>({userId:user,account:{type:'chatgpt',email:'fixture@example.invalid',workspaceName:workspace}})
const rates=()=>({accountId:'fixture-acct',ordinaryUsageAllowed:true,rateLimits:{limitId:'codex',primary:{usedPercent:23,windowDurationMins:300,resetsAt:Math.floor((t+3600000)/1000)},secondary:{usedPercent:45,windowDurationMins:10080,resetsAt:Math.floor((t+86400000)/1000)}}})
const config={config:{model_provider:null}},providers={defaultProviderId:'openai',data:[{id:'openai',baseUrl:null,settings:{type:'openai'}}]}
const base={profileId:'primary',epoch:'owner-epoch',routeStamp:h('a'),contextStamp:h('b'),authorized:true,online:true,routeVerified:true,ownerSelected:true,routeCheckedAt:t-100}
const expected=['config/read','modelProvider/list','account/read','account/rateLimits/read','account/read']
const turn={cwd:process.platform==='win32'?'C:\\synthetic\\project':'/synthetic/project',env:{HTTPS_PROXY:'https://synthetic.invalid'},bin:process.platform==='win32'?'C:\\synthetic\\codex.exe':'/synthetic/codex',prompt:'Reviewed synthetic prompt',effort:'high',codexModel:'fixture-model',writable:false,images:[],ephemeral:false}
let seq=0
function response(m){return m==='config/read'?config:m==='modelProvider/list'?providers:m==='account/read'?account():rates()}
function preflight({alter,timeoutMs=500,scope:scopeOverride}={}){
 const session={},calls=[],scope={...base,session,...scopeOverride}
 const read=()=>readExecutionProof29({session,scope:()=>scope,now:()=>t,timeoutMs,request:async(pipe,method,params,signal)=>{
  assert.equal(pipe,session);assert.equal(signal.aborted,false);calls.push({method,params})
  return alter?alter(method,params,{scope,calls,default:()=>response(method)}):response(method)
 }})
 return {read,calls,scope}
}
async function gateFixture({turnSpec=turn,scopePatch={}}={}){
 const p=await preflight().read(),nativeAttemptId='attempt-'+(++seq),nativeTurnId='local-turn-'+seq,expectedTurnBinding=executionTurnBinding29(turnSpec)
 const scope={...base,nativeAttemptId,nativeTurnId,confirmed:true,journaled:true,turnBinding:expectedTurnBinding,...scopePatch}
 const make=()=>createExecutionGate29({expectedProof:p,scope:()=>scope,nativeAttemptId,nativeTurnId,expectedTurnBinding,now:()=>t,timeoutMs:500})
 return {p,scope,make,gate:()=>make(),nativeAttemptId,nativeTurnId,expectedTurnBinding}
}
function fakeAgent({alter,onEmit,turnSpec=turn,gate}={}){
 const calls=[],events=[],child=new EventEmitter()
 child.stdout=new PassThrough();child.stderr=new PassThrough()
 const send=m=>{if(!child.stdout.destroyed)child.stdout.write(JSON.stringify(m)+'\n')}
 let launchCount=0,ended=false
 const stop=()=>{if(ended)return;ended=true;child.stdout.end();child.stderr.end();child.emit('close')}
 child.kill=()=>{stop();return true}
 const fallback=m=>{
  if(m.method==='initialize')return {}
  if(['thread/start','thread/resume'].includes(m.method))return {thread:{id:turnSpec.session||'remote-thread'},cwd:turnSpec.cwd,sandbox:{type:turnSpec.writable?'workspaceWrite':'readOnly'},approvalPolicy:turnSpec.writable?'on-request':'never'}
  if(m.method==='turn/start')return {turn:{id:'remote-turn'}}
  return response(m.method)
 }
 child.stdin=new Writable({write(chunk,_encoding,done){
  const m=JSON.parse(String(chunk));calls.push(m)
  if(m.id!==undefined){
   Promise.resolve().then(()=>alter?alter(m,{calls,send,fallback:()=>fallback(m)}):fallback(m)).then(result=>{
    if(result===HANG||ended)return
    if(result===RPC_ERROR)send({id:m.id,error:{code:-1,message:'synthetic failure'}})
    else send({id:m.id,result})
    if(m.method==='turn/start')setImmediate(()=>send({method:'turn/completed',params:{threadId:turnSpec.session||'remote-thread',turn:{id:'remote-turn',status:'completed'}}}))
   },()=>send({id:m.id,error:{code:-1,message:'fixture failure'}}))
  }
  done()
 }})
 child.stdin.on('finish',()=>setImmediate(stop))
 const run=()=>agents.codex({...turnSpec,emit:e=>{events.push(e);onEmit?.(e)},launch:()=>{launchCount++;return child},...(gate===undefined?{}:{executionGate29:gate})})
 return {calls,events,run,launchCount:()=>launchCount}
}
const HANG=Symbol('hang'),RPC_ERROR=Symbol('error'),methods=x=>x.calls.map(c=>c.method)
test('first-party proof uses one exact pipe, ordinary entitlement, stable strict and legacy private account identities',async()=>{
 const x=preflight(),p=await x.read(),y=await preflight().read()
 assert.deepEqual(methods(x),expected)
 assert.deepEqual(x.calls[2].params,{refreshToken:false});assert.deepEqual(x.calls[3].params,{excludeResetCreditDetails:true});assert.deepEqual(x.calls[4].params,{refreshToken:false})
 assert.equal(p.strictIdentity,y.strictIdentity);assert.equal(p.legacyIdentity,y.legacyIdentity);assert.notEqual(p.strictIdentity,p.legacyIdentity)
 assert.equal(p.quota.state,'available');assert.equal(p.quota.windows[0].remainingPercent,77)
 assert(Object.isFrozen(p)&&Object.isFrozen(p.quota.windows[0]))
 for(const secret of ['fixture-user','fixture-acct','fixture@example.invalid'])assert(!JSON.stringify(p).includes(secret))
})
test('unverified first-party routing, unknown model provider and invalid entitlement block rather than fall back',async()=>{
 for(const bad of [{config:{model_provider:'gateway'}},{config:{model_provider:null,chatgpt_base_url:'https://gateway.invalid'}},{config:{}}]){
  const x=preflight({alter:m=>m==='config/read'?bad:response(m)})
  await assert.rejects(x.read());assert.deepEqual(methods(x),['config/read'])
 }
 const x=preflight({alter:m=>m==='modelProvider/list'?{defaultProviderId:'other',data:[]}:response(m)})
 await assert.rejects(x.read());assert.deepEqual(methods(x),['config/read','modelProvider/list'])
 for(const raw of [{...rates(),ordinaryUsageAllowed:false},{...rates(),ordinaryUsageAllowed:undefined},{...rates(),accountId:undefined},{...rates(),rateLimitsByLimitId:{other:rates().rateLimits}},{...rates(),rateLimits:{...rates().rateLimits,primary:{...rates().rateLimits.primary,usedPercent:100}}},{...rates(),rateLimits:{...rates().rateLimits,primary:{...rates().rateLimits.primary,resetsAt:Math.floor((t-1)/1000)}}}]){
  await assert.rejects(preflight({alter:m=>m==='account/rateLimits/read'?raw:response(m)}).read())
 }
})
test('changed account, missing stable identity, local epoch, route, authorization and timeouts fail closed',async()=>{
 let reads=0
 await assert.rejects(preflight({alter:m=>m==='account/read'&&++reads===2?account('other'):response(m)}).read())
 await assert.rejects(preflight({alter:m=>m==='account/read'?{account:account().account}:response(m)}).read())
 for(const patch of [{epoch:'new'},{routeStamp:h('c')},{contextStamp:h('c')},{authorized:false},{routeVerified:false},{ownerSelected:false}]){
  const x=preflight({alter:(m,_p,{scope})=>{if(m==='account/rateLimits/read')Object.assign(scope,patch);return response(m)}})
  await assert.rejects(x.read());assert.equal(methods(x).at(-1),'account/rateLimits/read')
 }
 const x=preflight({timeoutMs:20,alter:m=>m==='config/read'?new Promise(()=>{}):response(m)})
 await assert.rejects(x.read());assert.deepEqual(methods(x),['config/read'])
})
test('proof cannot be forged from serialized DTO, native consent and durable attempt are required, one gate per native attempt',async()=>{
 for(const bad of [{confirmed:false},{journaled:false},{nativeTurnId:'wrong'},{turnBinding:h('e')}]){
  const f=await gateFixture({scopePatch:bad});assert.throws(f.make)
 }
 const f=await gateFixture(),p={...f.p}
 assert.throws(()=>createExecutionGate29({expectedProof:p,scope:()=>f.scope,nativeAttemptId:f.nativeAttemptId,nativeTurnId:f.nativeTurnId,expectedTurnBinding:f.expectedTurnBinding,now:()=>t}))
 const gate=f.gate();assert.deepEqual(JSON.parse(JSON.stringify(gate)),{});assert.throws(f.make)
 assert.throws(()=>claimExecutionGate29({}, {session:{},request:()=>{},turnBinding:f.expectedTurnBinding}))
})
test('legacy agents path remains exactly initialize, thread, turn with no new quota proof',async()=>{
 const x=fakeAgent();const control=x.run();assert.equal(await control.done,'')
 assert.deepEqual(methods(x),['initialize','initialized','thread/start','turn/start']);assert.equal(x.launchCount(),1)
})
test('actual agent pipe re-proves before thread and immediately before turn, then starts once',async()=>{
 const f=await gateFixture(),gate=f.gate(),x=fakeAgent({gate}),control=x.run()
 assert.equal(await control.done,'')
 assert.deepEqual(methods(x),['initialize','initialized',...expected,'thread/start',...expected,'turn/start'])
 const quotaReads=x.calls.filter(c=>c.method==='account/rateLimits/read')
 assert.deepEqual(quotaReads.map(c=>c.params),[{excludeResetCreditDetails:true},{excludeResetCreditDetails:true,threadId:'remote-thread'}])
 const start=x.calls.find(c=>c.method==='turn/start');assert.equal(start.params.input[0].text,turn.prompt)
 assert.equal(x.calls.filter(c=>c.method==='turn/start').length,1)
 const replay=fakeAgent({gate});assert.throws(replay.run);assert.equal(replay.launchCount(),0)
})
test('exact resumed thread, model, access, reviewed prompt and MCP are bound to native gate',async()=>{
 const resume={...turn,session:'existing-thread',writable:true,githubMcp:{command:'fixture'}},f=await gateFixture({turnSpec:resume}),x=fakeAgent({gate:f.gate(),turnSpec:resume})
 assert.equal(await x.run().done,'');assert(methods(x).includes('thread/resume'));assert(!methods(x).includes('thread/start'))
 for(const patch of [{prompt:'different'},{cwd:turn.cwd+'-other'},{env:{HTTPS_PROXY:'https://other.invalid'}},{bin:turn.bin+'-other'},{codexModel:'other'},{effort:'max'},{writable:true},{session:'other-thread'},{githubMcp:{command:'unexpected'}},{subagentMcp:{command:'unexpected'}},{images:['attachment']},{ephemeral:true}]){
  const y=await gateFixture(),a=fakeAgent({gate:y.gate(),turnSpec:{...turn,...patch}});assert.throws(a.run);assert.equal(a.launchCount(),0)
 }
})
test('actual child wrong account or bucket, exhausted quota and non-first-party provider never start thread',async()=>{
 const variants=[
  m=>m.method==='account/read'?account('different'):undefined,
  m=>m.method==='account/rateLimits/read'?{...rates(),accountId:'different-acct'}:undefined,
  m=>m.method==='account/rateLimits/read'?{...rates(),ordinaryUsageAllowed:false}:undefined,
  m=>m.method==='config/read'?{config:{model_provider:'gateway'}}:undefined
 ]
 for(const change of variants){
  const f=await gateFixture(),x=fakeAgent({gate:f.gate(),alter:(m,{fallback})=>change(m)??fallback()})
  assert.notEqual(await x.run().done,'');assert(!methods(x).includes('thread/start'));assert(!methods(x).includes('turn/start'))
 }
})
test('same child account change after thread creation prevents any turn or prompt',async()=>{
 let reads=0
 const f=await gateFixture(),x=fakeAgent({gate:f.gate(),alter:(m,{fallback})=>m.method==='account/read'&&++reads>=3?account('changed'):fallback()})
 assert.notEqual(await x.run().done,'');assert(methods(x).includes('thread/start'));assert(!methods(x).includes('turn/start'))
})
test('account or provider server request notifications during proof invalidate immediately; no prompt sent',async()=>{
 for(const event of [{method:'account/updated',params:{}},{method:'account/login/completed',params:{}},{id:999,method:'unknown/preflight',params:{}}]){
  const f=await gateFixture(),x=fakeAgent({gate:f.gate(),alter:(m,{send,fallback})=>{if(m.method==='account/rateLimits/read')send(event);return fallback()}})
  assert.notEqual(await x.run().done,'');assert(!methods(x).includes('thread/start'));assert(!methods(x).includes('turn/start'))
 }
})
test('after thread creation, route, consent or durable native attempt change still prevents turn/start',async()=>{
 for(const patch of [{routeStamp:h('c')},{confirmed:false},{journaled:false},{nativeAttemptId:'changed'},{turnBinding:h('e')}]) {
  const f=await gateFixture(),x=fakeAgent({gate:f.gate(),onEmit:e=>{if(e.kind==='session')Object.assign(f.scope,patch)}})
  assert.notEqual(await x.run().done,'');assert(methods(x).includes('thread/start'));assert(!methods(x).includes('turn/start'))
 }
})
test('direct gate invalidation after final proof but immediately before send rejects phase advance',async()=>{
 const f=await gateFixture(),g=f.gate(),pipe={},control=claimExecutionGate29(g,{session:pipe,turnBinding:f.expectedTurnBinding,request:async(p,m)=>{assert.equal(p,pipe);return response(m)}})
 await control.beforeThread();control.allowThread();await control.beforeTurn('remote-thread');f.scope.routeVerified=false;assert.throws(()=>control.allowTurn('remote-thread'))
})
test('provider RPC error or proof deadline never falls back to native turn',async()=>{
 for(const value of [RPC_ERROR,HANG]){
  const f=await gateFixture(),x=fakeAgent({gate:f.gate(),alter:(m,{fallback})=>m.method==='account/read'?value:fallback()})
  assert.notEqual(await x.run().done,'');assert(!methods(x).includes('thread/start'));assert(!methods(x).includes('turn/start'))
 }
})
