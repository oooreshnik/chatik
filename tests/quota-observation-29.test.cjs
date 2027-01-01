'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {normalizeCodexQuotaRead,quotaObservationView,verifiedQuotaRestoration}=require('../main/provider-quota')
const T=Date.UTC(2027,0,1,12),H=3600000,DAY=24*H
const secondaryProfile='a1111111-1111-4111-8111-111111111111'
const account=(user='user_fixture',workspaceName='Fixture')=>({userId:user,account:{type:'chatgpt',email:'fixture@example.invalid',workspaceName,planType:'plus'}})
const window=(usedPercent,windowDurationMins,at)=>({usedPercent,windowDurationMins,resetsAt:at===null?null:at/1000})
const payload=(permission=true,five=32,week=47,fiveAt=T+H,weekAt=T+DAY)=>({
 accountId:'acct_fixture',ordinaryUsageAllowed:permission,
 rateLimits:{limitId:'codex',primary:window(five,300,fiveAt),secondary:window(week,10080,weekAt)}
})
const context=(extra={})=>({profileId:'primary',epoch:'route_fixture_1',scopeConfirmed:true,before:account(),after:account(),checkedAt:T,...extra})
const sample=(data=payload(),extra={})=>normalizeCodexQuotaRead(data,context(extra))
const blocked=()=>sample(payload(false,100,47,T+H,T+DAY))
const renewed=(extra={},data=payload(true,8,50,T+6*H,T+DAY))=>sample(data,{checkedAt:T+H+1000,...extra})
test('top-level permission is tri-state; no nested or percentage inference',()=>{
 for(const value of [null,undefined,'true',1]){
  const p=payload(value===undefined?null:value);if(value===undefined)delete p.ordinaryUsageAllowed
  p.rateLimits.ordinaryUsageAllowed=true
  const o=sample(p),v=quotaObservationView(o,T)
  assert.equal(o.permission,null);assert.equal(v.permission,null);assert.equal(v.state,'unknown');assert.equal(v.windows[0].remainingPercent,68)
 }
 const denied=sample(payload(false))
 assert.equal(quotaObservationView(denied,T).state,'blocked')
 const contradictory=sample(payload(true,100))
 assert.equal(quotaObservationView(contradictory,T).state,'unknown')
 assert.equal(quotaObservationView(sample(),T).state,'available')
})
test('explicit 5h/weekly duration and Unix seconds; missing values stay null, not estimated',()=>{
 const o=sample(),v=quotaObservationView(o,T)
 assert.deepEqual(v.windows,[{kind:'primary',durationMins:300,usedPercent:32,remainingPercent:68,resetAt:T+H,stale:false},{kind:'secondary',durationMins:10080,usedPercent:47,remainingPercent:53,resetAt:T+DAY,stale:false}])
 const p=payload();p.rateLimits.primary={usedPercent:25,windowDurationMins:null,resetsAt:null};delete p.rateLimits.secondary
 const incomplete=quotaObservationView(sample(p),T)
 assert.equal(incomplete.windows.length,1);assert.equal(incomplete.windows[0].resetAt,null);assert.equal(incomplete.windows[0].durationMins,null)
 const swapped=payload();swapped.rateLimits={primary:window(47,10080,T+DAY),secondary:window(32,300,T+H)}
 assert.equal(quotaObservationView(sample(swapped),T).windows[0].durationMins,10080)
})
test('scope and stable provider identity before/after are required; account information is private',()=>{
 const good=sample(),v=quotaObservationView(good,T)
 assert.match(good.identity,/^[a-f0-9]{64}$/);assert.equal(v.state,'available')
 assert.deepEqual(Object.keys(v).sort(),['version','profileId','state','checkedAt','permission','bucket','windows'].sort())
 const wire=JSON.stringify(v)
 for(const x of ['acct_fixture','user_fixture','Fixture','fixture@example.invalid','route_fixture_1',good.identity])assert.equal(wire.includes(x),false)
 for(const extra of [{scopeConfirmed:false},{after:account('other')},{after:account('user_fixture','Other')},{before:{account:account().account}},{after:{userId:null,account:account().account}},{after:{userId:'user_fixture',account:{type:'apiKey'}}}]){
  const o=sample(payload(),extra),unverified=quotaObservationView(o,T);assert.equal(o.identity,null);assert.equal(unverified.state,'unverified');assert.deepEqual(unverified.windows,[]);assert.equal(unverified.permission,null);assert.equal(unverified.bucket,null)
 }
 const p=payload();delete p.accountId;const noId=quotaObservationView(sample(p),T);assert.equal(noId.state,'unverified');assert.deepEqual(noId.windows,[]);assert.equal(noId.permission,null)
 const other=sample(payload(),{profileId:secondaryProfile});assert.notEqual(other.identity,good.identity)
 assert.equal(quotaObservationView(other,T).profileId,secondaryProfile)
 assert.equal(normalizeCodexQuotaRead(payload(),context({profileId:'../../bad'})),null)
 assert.equal(normalizeCodexQuotaRead(payload(),context({epoch:'https://private-route.invalid'})),null)
})
test('multi-bucket response prefers named ordinary Codex, never a different model/provider',()=>{
 const p=payload();p.rateLimits={limitId:'codex',primary:window(5,300,T+H)}
 p.rateLimitsByLimitId={codex:{primary:window(82,300,T+H),secondary:window(17,10080,T+DAY)},other:{primary:window(0,300,T+H)}}
 const v=quotaObservationView(sample(p),T);assert.equal(v.bucket,'codex');assert.equal(v.windows[0].usedPercent,82)
 delete p.rateLimitsByLimitId.codex
 const missing=quotaObservationView(sample(p),T);assert.equal(missing.state,'unknown');assert.equal(missing.windows.length,0)
 p.rateLimitsByLimitId.codex={limitId:'other',primary:window(0,300,T+H)}
 assert.equal(quotaObservationView(sample(p),T).windows.length,0)
 const legacy=payload();delete legacy.rateLimits.limitId;legacy.rateLimitsByLimitId=null
 assert.equal(quotaObservationView(sample(legacy),T).bucket,'legacy')
})
test('invalid data rejects bad windows, stale timestamps and unknown read responses safely',()=>{
 const p=payload();p.rateLimits.primary.usedPercent=-2;p.rateLimits.secondary.usedPercent=101
 assert.equal(quotaObservationView(sample(p),T).windows.length,0);assert.equal(quotaObservationView(sample(p),T).state,'unknown')
 const mixed=payload();mixed.rateLimits.primary.usedPercent='10'
 assert.equal(quotaObservationView(sample(mixed),T).state,'unknown')
 assert.equal(quotaObservationView(sample(),T+120001).state,'stale')
 assert.equal(quotaObservationView(sample(payload(true,32,47,T,T+DAY)),T).state,'stale')
 const expired=quotaObservationView(blocked(),T+H+1000);assert.equal(expired.permission,null);assert.equal(expired.windows[0].usedPercent,100);assert.equal(expired.windows[0].remainingPercent,0)
 assert.equal(quotaObservationView(sample(payload(),{checkedAt:T+5001}),T).state,'stale')
 assert.equal(normalizeCodexQuotaRead(null,context()),null)
 assert.equal(normalizeCodexQuotaRead({rateLimits:[]},context()),null)
 // Malformed raw events are not confirmed account reads. No new identity,
 // permission or recovery state is created from the sparse rolling update.
 const event=sample({rateLimits:{primary:window(0,300,T+H)}})
 assert.equal(event.identity,null);assert.equal(event.permission,null);assert.equal(verifiedQuotaRestoration(blocked(),event,T),null)
})
test('restoration requires same identity/profile/epoch, fresh explicit read and confirmed reset boundary',()=>{
 const prev=blocked(),now=T+H+1000,next=renewed()
 const event=verifiedQuotaRestoration(prev,next,now)
 assert.deepEqual(Object.keys(event).sort(),['eventId','profileId','type','at'].sort());assert.equal(event.type,'quota-restored');assert.match(event.eventId,/^[a-f0-9]{64}$/)
 const later=renewed({checkedAt:now+1000},payload(true,9,51,T+6*H,T+DAY))
 assert.equal(verifiedQuotaRestoration(prev,later,now+1000).eventId,event.eventId)
 for(const extra of [{profileId:secondaryProfile},{epoch:'route_fixture_2'},{scopeConfirmed:false},{after:account('other')},{checkedAt:now-120001}]){
  assert.equal(verifiedQuotaRestoration(prev,renewed(extra),now),null)
 }
 for(const p of [payload(null,8,50,T+6*H,T+DAY),payload(false,8,50,T+6*H,T+DAY),payload(true,8,100,T+6*H,T+DAY),payload(true,8,50,T+H,T+DAY),payload(true,8,50,null,T+DAY)]){
  assert.equal(verifiedQuotaRestoration(prev,renewed({},p),now),null)
 }
 const missing=payload(true,8,50,T+6*H,T+DAY);missing.rateLimits.secondary=null
 assert.equal(verifiedQuotaRestoration(prev,renewed({},missing),now),null)
 const workspaceChanged=renewed({before:account('user_fixture','Other release workspace'),after:account('user_fixture','Other release workspace')});assert.notEqual(workspaceChanged.identity,prev.identity);assert.equal(verifiedQuotaRestoration(prev,workspaceChanged,now),null)
 const changed=payload(true,8,50,T+6*H,T+DAY);changed.accountId='acct_other'
 assert.equal(verifiedQuotaRestoration(prev,renewed({},changed),now),null)
 const early=sample(payload(true,8,50,T+6*H,T+DAY),{checkedAt:T+1000})
 assert.equal(verifiedQuotaRestoration(prev,early,T+1000),null)
 assert.equal(verifiedQuotaRestoration(sample(payload(null,100)),next,now),null)
 assert.equal(verifiedQuotaRestoration(sample(payload(false,32,47)),next,now),null)
})
test('all previously exhausted windows must roll; no unconfirmed prior window',()=>{
 const p=sample(payload(false,100,100,T+H,T+H))
 assert.equal(verifiedQuotaRestoration(p,renewed({},payload(true,7,9,T+6*H,T+H)),T+H+1000),null)
 assert.ok(verifiedQuotaRestoration(p,renewed({},payload(true,7,9,T+6*H,T+7*DAY)),T+H+1000))
 const unknown=sample(payload(false,100,47,null,T+DAY))
 assert.equal(verifiedQuotaRestoration(unknown,renewed(),T+H+1000),null)
 const other=payload();other.rateLimits.spendControlReached=true
 assert.equal(quotaObservationView(sample(other),T).state,'unknown')
})
