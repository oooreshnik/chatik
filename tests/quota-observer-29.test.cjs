'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {createQuotaObserver29,MIN_REFRESH,MIN_FAILURE}=require('../main/quota-observer-29')
const T=Date.UTC(2027,0,1,12),H=3600000,DAY=24*H
const otherProfile='a1111111-1111-4111-8111-111111111111'
const primarySession={},secondarySession={}
const readAccount=(userId='user_fixture',workspaceName='Fixture')=>({userId,account:{type:'chatgpt',email:'fixture@example.invalid',workspaceName}})
const data=(used=20,ordinaryUsageAllowed=true,accountId='acct_fixture')=>({
 accountId,ordinaryUsageAllowed,rateLimits:{limitId:'codex',primary:{windowDurationMins:300,usedPercent:used,resetsAt:(T+H)/1000},secondary:{windowDurationMins:10080,usedPercent:30,resetsAt:(T+DAY)/1000}}
})
const validScope=(extra={})=>({profileId:'primary',epoch:'epoch_1',session:primarySession,authorized:true,online:true,routeVerified:true,firstParty:true,...extra})
const micro=()=>new Promise(resolve=>setImmediate(resolve))
function deferred(){let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no});return {promise,resolve,reject}}
function fixture({scope=validScope(),timeoutMs=500}={}){
 let time=T,current=scope,handler=(session,method)=>method==='account/read'?readAccount():data()
 const calls=[]
 const o=createQuotaObserver29({scope:()=>{if(current instanceof Error)throw current;return current},now:()=>time,timeoutMs,
  request:(session,method,params,signal)=>{calls.push({session,method,params,signal});return handler(session,method,params,signal)}})
 return {o,calls,get time(){return time},step:x=>time+=x,setScope:x=>current=x,setHandler:x=>handler=x}
}
test('read-only same pipe account-read sandwich, one flight, success throttle and metadata-only view',async()=>{
 const f=fixture(),{o,calls}=f
 assert.equal(o.view().state,'unknown')
 const first=o.refresh(),second=o.refresh();assert.strictEqual(first,second)
 const v=await first
 assert.deepEqual(calls.map(x=>[x.method,x.params]),[
  ['account/read',{refreshToken:false}],['account/rateLimits/read',{excludeResetCreditDetails:true}],['account/read',{refreshToken:false}]
 ])
 assert.ok(calls.every(x=>x.session===primarySession&&!x.signal.aborted))
 assert.equal(v.state,'available');assert.equal(v.windows[0].remainingPercent,80);assert.equal(v.profileId,'primary')
 assert.deepEqual(o.view(),v)
 const proof=o.ownerProof();assert.match(proof.identity,/^[a-f0-9]{64}$/);assert.equal(proof.profileId,'primary');assert.equal(proof.checkedAt,T)
 const json=JSON.stringify(v);assert(!json.includes(proof.identity))
 for(const x of ['acct_fixture','user_fixture','Fixture','fixture@example.invalid','epoch_1','session'])assert.equal(json.includes(x),false)
 f.step(MIN_REFRESH-1);await o.refresh();assert.equal(calls.length,3)
 f.step(1);f.setHandler((s,m)=>m==='account/read'?readAccount():data(33))
 const next=await o.refresh();assert.equal(calls.length,6);assert.equal(next.windows[0].remainingPercent,67);assert.equal(o.ownerProof().identity,proof.identity)
 o.invalidate();assert.equal(o.ownerProof(),null)
})
test('unverified authority and forbidden contexts never issue requests',async()=>{
 for(const bad of [{authorized:false},{online:false},{routeVerified:false},{firstParty:false},{profileId:'../wrong'},{epoch:'https://private.invalid'},{session:null},{threadId:'../wrong thread'}]){
  const f=fixture({scope:validScope(bad)});assert.equal((await f.o.refresh()).state,'unknown');assert.equal(f.calls.length,0);assert.deepEqual(f.o.view().windows,[])
 }
 const thrown=fixture({scope:new Error('secret route failure')})
 assert.equal((await thrown.o.refresh()).state,'unknown');assert.equal(thrown.calls.length,0)
})
test('thread quota read error never retries default/account; bounded failure retry',async()=>{
 const f=fixture({scope:validScope({threadId:'thread_fixture'})})
 f.setHandler((s,m)=>{if(m==='account/read')return readAccount();const e=Error('private usageUnavailable');e.reason='usageUnavailable';throw e})
 const fail=await f.o.refresh();assert.equal(fail.state,'unknown');assert.equal(f.calls.length,2)
 assert.deepEqual(f.calls[1].params,{excludeResetCreditDetails:true,threadId:'thread_fixture'})
 assert.equal(JSON.stringify(fail).includes('usageUnavailable'),false)
 f.step(MIN_FAILURE-1);await f.o.refresh();assert.equal(f.calls.length,2)
 f.step(1);f.setHandler((s,m)=>m==='account/read'?readAccount():data())
 assert.equal((await f.o.refresh()).state,'available');assert.equal(f.calls.length,5)
 assert.deepEqual(f.calls[3].params,{excludeResetCreditDetails:true,threadId:'thread_fixture'})
})
test('switch profile/session during a read aborts old flight; late response never rebinds',async()=>{
 const f=fixture(),held=deferred()
 f.setHandler((s,m)=>s===primarySession&&m==='account/rateLimits/read'?held.promise:m==='account/read'?readAccount(s===primarySession?'user_primary':'user_secondary'):data(77,true,'acct_secondary'))
 const old=f.o.refresh();await micro()
 assert.equal(f.calls.length,2)
 f.setScope(validScope({profileId:otherProfile,session:secondarySession,epoch:'epoch_2'}))
 assert.deepEqual(f.o.view().windows,[]);assert.ok(f.calls[0].signal.aborted)
 const newer=f.o.refresh()
 held.resolve(data(0,true,'acct_old'))
 const dropped=await old
 assert.equal(dropped.state,'unknown');assert.equal(dropped.profileId,undefined);assert.deepEqual(dropped.windows,[])
 const result=await newer;assert.equal(result.profileId,otherProfile);assert.equal(result.windows[0].usedPercent,77)
 assert.ok(f.calls.slice(2).every(x=>x.session===secondarySession));assert.equal(f.calls.filter(x=>x.session===primarySession).length,2)
 assert.deepEqual(f.o.view(),result)
})
test('epoch change, offline, session replacement and explicit invalidation clear previous observations',async()=>{
 for(const changed of [{epoch:'epoch_2'},{online:false},{session:secondarySession},{threadId:'thread_changed'}]){
  const f=fixture();assert.equal((await f.o.refresh()).state,'available')
  f.setScope(validScope(changed));assert.equal(f.o.view().state,'unknown');assert.deepEqual(f.o.view().windows,[])
 }
 const f=fixture(),held=deferred();f.setHandler(()=>held.promise)
 const old=f.o.refresh();await micro();f.o.invalidate()
 const dropped=await old;assert.equal(dropped.state,'unknown');assert.ok(f.calls[0].signal.aborted)
 held.resolve(readAccount());f.setHandler((s,m)=>m==='account/read'?readAccount():data(41))
 const next=await f.o.refresh();assert.equal(next.windows[0].usedPercent,41);assert.equal(f.calls.length,4)
})
test('mismatched login/workspace or absent stable identity cannot leak attributable quota values',async()=>{
 const f=fixture()
 assert.equal((await f.o.refresh()).state,'available');f.step(MIN_REFRESH)
 let n=0;f.setHandler((s,m)=>m==='account/read'?readAccount('user_fixture',++n===1?'Fixture':'Other'):data(99))
 const mismatch=await f.o.refresh();assert.equal(mismatch.state,'unknown');assert.deepEqual(mismatch.windows,[]);assert.equal(mismatch.permission,null)
 f.step(MIN_FAILURE);f.setHandler((s,m)=>m==='account/read'?readAccount():data(88,true,null))
 const unverified=await f.o.refresh();assert.equal(unverified.state,'unverified');assert.deepEqual(unverified.windows,[]);assert.equal(unverified.permission,null)
 const missing=fixture();missing.setHandler(()=>({account:{type:'chatgpt',email:'same@example.invalid'}}))
 assert.equal((await missing.o.refresh()).state,'unknown');assert.equal(missing.calls.length,1)
 const wrongProvider=fixture();wrongProvider.setHandler(()=>({userId:'user_fixture',account:{type:'apiKey'}}))
 assert.equal((await wrongProvider.o.refresh()).state,'unknown');assert.equal(wrongProvider.calls.length,1)
})
test('failed refresh retains historical verified windows as stale, no false permission/zeroing',async()=>{
 const f=fixture();const first=await f.o.refresh();f.step(MIN_REFRESH)
 f.setHandler((s,m)=>{if(m==='account/read')return readAccount();throw Error('private endpoint error')})
 const v=await f.o.refresh();assert.equal(v.state,'stale');assert.equal(v.checkedAt,first.checkedAt);assert.equal(v.permission,null);assert.equal(v.windows[0].remainingPercent,80);assert.ok(v.windows.every(w=>w.stale))
 const n=f.calls.length;await f.o.refresh();assert.equal(f.calls.length,n)
 f.step(MIN_FAILURE);f.setHandler((s,m)=>{if(m==='account/read')return readAccount('new_user');throw Error('private endpoint error')})
 const changed=await f.o.refresh();assert.equal(changed.state,'unknown');assert.deepEqual(changed.windows,[])
})
test('unresponsive request times out with a bounded failure; later response has no authority',async()=>{
 const f=fixture({timeoutMs:8}),held=deferred();f.setHandler(()=>held.promise)
 const failed=await f.o.refresh();assert.equal(failed.state,'unknown');assert.deepEqual(failed.windows,[]);assert.equal(f.calls.length,1);assert.ok(f.calls[0].signal.aborted)
 held.resolve(readAccount('old_user'));await micro()
 assert.equal(f.calls.length,1);await f.o.refresh();assert.equal(f.calls.length,1)
 f.step(MIN_FAILURE);f.setHandler((s,m)=>m==='account/read'?readAccount():data(12))
 assert.equal((await f.o.refresh()).windows[0].usedPercent,12);assert.equal(f.calls.length,4)
})
test('scope is revalidated after every RPC even when the owner does not call view',async()=>{
 const f=fixture()
 f.setHandler((s,m)=>{if(m==='account/read')return readAccount();f.setScope(validScope({online:false}));return data(0)})
 const r=await f.o.refresh();assert.equal(r.state,'unknown');assert.deepEqual(r.windows,[]);assert.equal(f.calls.length,2)
})
