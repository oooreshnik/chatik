'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {EventEmitter}=require('node:events')
const {PassThrough,Writable}=require('node:stream')
const {queryOnChild,windowsOf}=require('../main/codex')
const {firstPartyConfig,firstPartyProvider}=require('../main/owner-quota-idle-29')
const {verifiedQuotaView,buildOrchestratorOverview}=require('../main/orchestrator-overview')
const t=Date.now(),H=3600000,DAY=24*H
const account=(user='fixture-user',workspace='Fixture')=>({userId:user,account:{type:'chatgpt',email:'fixture@example.invalid',workspaceName:workspace}})
const rates={accountId:'fixture-acct',ordinaryUsageAllowed:true,rateLimits:{limitId:'codex',primary:{usedPercent:23,windowDurationMins:300,resetsAt:Math.floor((t+H)/1000)},secondary:{usedPercent:45,windowDurationMins:10080,resetsAt:Math.floor((t+DAY)/1000)}}}
const config={config:{model_provider:null}}
const providers={defaultProviderId:'openai',data:[{id:'openai',baseUrl:null,settings:{type:'openai'}}]}
function fixture({handle,enabled=true,timeout=2000}={}){
 const child=new EventEmitter(),calls=[],published=[],proofs=[]
 child.stdout=new PassThrough();child.stderr=new PassThrough()
 let valid=true,kills=0,accountReads=0
 const send=m=>child.stdout.write(JSON.stringify(m)+'\n')
 child.stdin=new Writable({write(chunk,enc,done){
  const msg=JSON.parse(String(chunk));calls.push({method:msg.method,params:msg.params})
  if(msg.id!==undefined){
   if(msg.method==='account/read')accountReads++
   const fallback=()=>msg.method==='initialize'?{}:msg.method==='config/read'?config:msg.method==='modelProvider/list'?providers:msg.method==='account/read'?account():rates
   Promise.resolve().then(()=>handle?handle(msg,{send,close:()=>child.emit('close'),revoke:()=>{valid=false},accountReads,fallback}):fallback()).then(result=>{
    if(result!==HANG&&!child.stdout.destroyed)send(result?.rpcError?{id:msg.id,error:{code:-1,message:'fixture error'}}:{id:msg.id,result})
   })
  }
  done()
 }})
 child.kill=()=>{kills++;child.stdout.end();child.stderr.end();return true}
 const capability=enabled?{scope:()=>valid?{profileId:'primary',epoch:'fixture_epoch',authorized:true,online:true,routeVerified:true}:null,publish:(view,proof)=>{published.push(view);proofs.push(proof)}}:null
 return {calls,published,proofs,killCount:()=>kills,run:()=>queryOnChild(child,false,new AbortController().signal,timeout,null,capability)}
}
const HANG=Symbol('hang'),ERROR={rpcError:true}
const methods=x=>x.calls.map(c=>c.method)
const exact=['initialize','initialized','config/read','modelProvider/list','account/read','account/rateLimits/read','account/read']
test('exact owning idle pipe, one provider rateLimits read, legacy result unchanged, verified sanitized view',async()=>{
 const x=fixture();assert.deepEqual(await x.run(),windowsOf(rates.rateLimits));assert.deepEqual(methods(x),exact);assert.equal(x.killCount(),1)
 assert.deepEqual(x.calls[4].params,{refreshToken:false});assert.deepEqual(x.calls[5].params,{excludeResetCreditDetails:true});assert.deepEqual(x.calls[6].params,{refreshToken:false})
 assert.equal(x.published.length,1);const v=x.published[0];assert.equal(v.state,'available');assert.equal(v.windows[0].remainingPercent,77)
 assert.match(x.proofs[0].identity,/^[a-f0-9]{64}$/);assert.equal(x.proofs[0].profileId,'primary');assert(!JSON.stringify(v).includes(x.proofs[0].identity))
 for(const secret of ['fixture-user','fixture-acct','fixture@example.invalid','fixture_epoch'])assert(!JSON.stringify(v).includes(secret))
})
test('unprivileged/legacy query sends identical old requests, never attempts proof',async()=>{
 const x=fixture({enabled:false});assert.deepEqual(await x.run(),windowsOf(rates.rateLimits));assert.deepEqual(methods(x),['initialize','initialized','account/rateLimits/read']);assert.deepEqual(x.calls[2].params,{});assert.deepEqual(x.published,[])
})
test('first-party effective provider and official endpoints required; unsupported config keeps original legacy read',async()=>{
 for(const bad of [{config:{}},{config:{model_provider:'gateway'}},{config:{model_provider:'openai',chatgpt_base_url:'https://gateway.invalid'}},{config:{model_provider:'openai',openai_base_url:'https://gateway.invalid'}},{config:{model_provider:'openai',model_providers:{openai:{base_url:'https://gateway.invalid'}}}}]){
  assert.equal(firstPartyConfig(bad),false)
  const x=fixture({handle:(m,c)=>m.method==='config/read'?bad:c.fallback()})
  assert.deepEqual(await x.run(),windowsOf(rates.rateLimits));assert.deepEqual(methods(x),['initialize','initialized','config/read','modelProvider/list','account/rateLimits/read']);assert.deepEqual(x.calls.at(-1).params,{});assert.deepEqual(x.published,[])
 }
 assert.equal(firstPartyConfig({config:{model_provider:'openai',chatgpt_base_url:'https://chatgpt.com/backend-api/',openai_base_url:'https://api.openai.com/v1'}}),true)
})
test('managed default provider/gateway or malformed OpenAI summary never authorizes proof',async()=>{
 for(const bad of [{...providers,defaultProviderId:'gateway'},{...providers,data:[]},{...providers,data:[{id:'openai',baseUrl:'https://gateway.invalid',settings:{type:'openai'}}]},{...providers,data:[{id:'openai',baseUrl:null,settings:{type:'customGateway'}}]}]){
  assert.equal(firstPartyProvider(bad),false)
  const x=fixture({handle:(m,c)=>m.method==='modelProvider/list'?bad:c.fallback()})
  assert.deepEqual(await x.run(),windowsOf(rates.rateLimits));assert.deepEqual(methods(x),['initialize','initialized','config/read','modelProvider/list','account/rateLimits/read']);assert.deepEqual(x.published,[])
 }
})
test('config/first account proof errors fall back only to original same-pipe legacy request',async()=>{
 for(const method of ['config/read','modelProvider/list','account/read']){
  const x=fixture({handle:(m,c)=>m.method===method?ERROR:c.fallback()})
  assert.deepEqual(await x.run(),windowsOf(rates.rateLimits));assert.equal(methods(x).filter(m=>m==='account/rateLimits/read').length,1);assert.deepEqual(x.calls.at(-1).params,{});assert.deepEqual(x.published,[])
 }
})
test('revoked owner mid-config or first account proof never issues rate RPC/fallback',async()=>{
 for(const method of ['config/read','modelProvider/list','account/read']){
  const x=fixture({handle:(m,c)=>{if(m.method===method)c.revoke();return c.fallback()}})
  await assert.rejects(x.run());assert(!methods(x).includes('account/rateLimits/read'));assert.deepEqual(x.published,[])
 }
})
test('failed or changed after-proof preserves legacy rows, no verified result or second rate read',async()=>{
 for(const after of [ERROR,account('other'),account('fixture-user','Different workspace'),{account:{type:'chatgpt'}}]){
  const x=fixture({handle:(m,c)=>m.method==='account/read'&&c.accountReads===2?after:c.fallback()})
  assert.deepEqual(await x.run(),windowsOf(rates.rateLimits));assert.deepEqual(methods(x),exact);assert.deepEqual(x.published,[])
 }
})
test('account notification during proof invalidates optional result; no fallback to another route/account',async()=>{
 const x=fixture({handle:(m,c)=>{if(m.method==='account/rateLimits/read')c.send({method:'account/updated',params:{}});return c.fallback()}})
 assert.deepEqual(await x.run(),windowsOf(rates.rateLimits));assert.equal(methods(x).filter(m=>m==='account/rateLimits/read').length,1);assert.deepEqual(x.published,[])
})
test('rate-limit RPC error has no second read; timeout after completed legacy response still returns rows',async()=>{
 const x=fixture({handle:(m,c)=>m.method==='account/rateLimits/read'?ERROR:c.fallback()})
 await assert.rejects(x.run());assert.equal(methods(x).filter(m=>m==='account/rateLimits/read').length,1);assert.deepEqual(x.published,[])
 const y=fixture({timeout:200,handle:(m,c)=>m.method==='account/read'&&c.accountReads===2?HANG:c.fallback()})
 assert.deepEqual(await y.run(),windowsOf(rates.rateLimits));assert.deepEqual(y.published,[]);assert.equal(y.killCount(),1)
 const z=fixture({handle:(m,c)=>{if(m.method==='account/read'&&c.accountReads===2){c.close();return HANG}return c.fallback()}})
 assert.deepEqual(await z.run(),windowsOf(rates.rateLimits));assert.deepEqual(z.published,[]);assert.equal(z.killCount(),1)
})
test('overview only accepts fresh explicit same-profile verified observation, no raw data, peers unknown',async()=>{
 const x=fixture();await x.run();const v=x.published[0],now=Date.now()
 const out=verifiedQuotaView('primary',{...v,identity:'secret',token:'secret'},now)
 assert.equal(out.state,'available');assert.equal(out.windows[0].remainingPercent,77);assert(!JSON.stringify(out).includes('secret'))
 assert.equal(verifiedQuotaView('other',v,now).state,'unknown')
 assert(!('windows' in verifiedQuotaView('primary',{...v,state:'stale'},now)))
 assert(!('windows' in verifiedQuotaView('primary',{...v,permission:null},now)))
 for(const windows of [[{...v.windows[0],usedPercent:100,remainingPercent:0},v.windows[1]],
                       [v.windows[0],{...v.windows[1],kind:v.windows[0].kind}],
                       [v.windows[0],{...v.windows[1],remainingPercent:101}],
                       [v.windows[0],{...v.windows[1],durationMins:'10080'}]]){
  assert.equal(verifiedQuotaView('primary',{...v,windows},now).state,'unknown')
 }
 assert.deepEqual(verifiedQuotaView('primary',v,now+120001),{version:1,profileId:'primary',state:'stale',checkedAt:v.checkedAt})
 const o=buildOrchestratorOverview({authorized:true,profileId:'primary',now,verifiedQuota:v,peerSummaries:[{id:'p2',asOf:now,summary:{coverage:'observed',active:0,quota:v}}]})
 assert.equal(o.local.quota.state,'available');assert.equal(o.peers[0].quota.state,'unknown')
})
