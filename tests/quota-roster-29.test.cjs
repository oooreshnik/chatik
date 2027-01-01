'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {normalizeCodexQuotaRead}=require('../main/provider-quota')
const {createQuotaRoster29}=require('../main/quota-roster-29')
const T=Date.UTC(2027,0,1,12),H=3600000,DAY=24*H
const ids=['primary',...Array.from({length:5},(_,i)=>'a'+(i+1)+'111111-1111-4111-8111-111111111111')]
const account=(user='fixture-user',workspace='Fixture workspace')=>({userId:user,account:{type:'chatgpt',email:'fixture@example.invalid',workspaceName:workspace}})
const window=(usedPercent,windowDurationMins,at)=>({usedPercent,windowDurationMins,resetsAt:at===null?null:at/1000})
const payload=(permission=true,five=32,week=47,fiveAt=T+H,weekAt=T+DAY)=>({
 accountId:'fixture-acct',ordinaryUsageAllowed:permission,
 rateLimits:{limitId:'codex',primary:window(five,300,fiveAt),secondary:window(week,10080,weekAt)}
})
const sample=(data=payload(),extra={})=>normalizeCodexQuotaRead(data,{profileId:'primary',epoch:'route_fixture_1',scopeConfirmed:true,before:account(),after:account(),checkedAt:T,...extra})
const owner=(observation=sample(),extra={})=>({profileId:observation?.profileId??'primary',epoch:observation?.epoch??'route_fixture_1',authorized:true,shareQuota:true,notifyQuotaRestored:true,online:true,observationState:'current',observation,...extra})
const U=slot=>({slot,observed_at:0,status:'U',five_remaining:null,five_reset:null,week_remaining:null,week_reset:null})
const blocked=()=>sample(payload(false,100))
const renew=(extra={},data=payload(true,8,50,T+6*H,T+DAY))=>sample(data,{checkedAt:T+H+1000,...extra})
function rig(){
 let tick=T
 const roster=createQuotaRoster29({now:()=>tick})
 return {...roster,advance:t=>{tick=t}}
}
test('exact contiguous CQ row DTO up to five authorized owners; no private fields',()=>{
 const r=rig()
 const owners=ids.slice(0,5).map((id,i)=>owner(sample(payload(true,i*10,50),{profileId:id,epoch:'epoch_'+i}),{
   name:'private label',accountId:'raw-account',token:'not-for-device'
 }))
 const out=r.publish(owners)
 assert.equal(out.confirmed_at,T/1000);assert.equal(out.rows.length,5)
 for(let i=0;i<5;i++){
  assert.deepEqual(out.rows[i],{slot:i,observed_at:T/1000,status:'F',five_remaining:100-i*10,five_reset:(T+H)/1000,week_remaining:50,week_reset:(T+DAY)/1000})
  assert.deepEqual(out.profiles[i],{slot:i,label:'P'+(i+1),state:'available'})
 }
 assert.deepEqual(out.notifications,[])
 for(const text of [...ids,'fixture-user','fixture-acct','Fixture workspace','fixture@example.invalid','private label','raw-account','not-for-device','epoch_',owners[0].observation.identity]){
  assert.equal(JSON.stringify(out).includes(text),false)
 }
})
test('explicit per-owner authorization and consent; revocation creates full compact replacement roster',()=>{
 const r=rig(),other=owner(sample(payload(),{profileId:ids[1]}))
 assert.equal(r.publish([owner(),other]).rows.length,2)
 const only=r.publish([owner(sample(),{shareQuota:false}),other]);assert.equal(only.rows.length,1);assert.equal(only.rows[0].slot,0);assert.equal(only.profiles[0].label,'P1')
 assert.deepEqual(r.publish([owner(sample(),{authorized:false}),owner(other.observation,{shareQuota:1})]).rows,[])
 assert.deepEqual(r.publish([owner(sample(),{authorized:undefined})]).rows,[])
 const empty=r.publish([]);assert.equal(empty.confirmed_at,T/1000);assert.deepEqual(empty.rows,[]);assert.deepEqual(empty.profiles,[]);assert.deepEqual(empty.notifications,[])
})
test('exact 5h/week duration, unique match only, no inferred reset or other bucket',()=>{
 const r=rig(),p=payload()
 p.rateLimits.primary=window(11,10080,T+DAY)
 p.rateLimits.secondary=window(22,300,null)
 let out=r.publish([owner(sample(p))]);assert.equal(out.rows[0].five_remaining,78);assert.equal(out.rows[0].five_reset,null);assert.equal(out.rows[0].week_remaining,89);assert.equal(out.rows[0].week_reset,(T+DAY)/1000)
 r.clear();p.rateLimits.secondary=window(22,10080,T+DAY)
 out=r.publish([owner(sample(p))]);assert.deepEqual(out.rows[0],U(0))
 r.clear();p.rateLimits.primary=window(11,null,null);p.rateLimits.secondary=window(22,300,T+H)
 out=r.publish([owner(sample(p))]);assert.equal(out.rows[0].five_remaining,78);assert.equal(out.rows[0].week_remaining,null);assert.equal(out.rows[0].week_reset,null)
 r.clear();p.rateLimitsByLimitId={other:p.rateLimits}
 assert.deepEqual(r.publish([owner(sample(p))]).rows[0],U(0))
})
test('unknown, contradictory or unverified inputs never leak numbers/permission',()=>{
 const r=rig()
 for(const o of [sample(payload(null)),sample(payload(true,100)),sample(payload(),{scopeConfirmed:false}),sample(payload(),{after:account('other')}),sample(payload(),{checkedAt:T+1000})]){
  r.clear();assert.deepEqual(r.publish([owner(o)]).rows[0],U(0))
 }
 r.clear();assert.equal(r.publish([owner(sample(payload(),{scopeConfirmed:false}))]).profiles[0].state,'unverified')
 // It is not permissible to reveal originally unknown rows simply after they age.
 r.advance(T+200000);assert.deepEqual(r.publish([owner(sample(payload(null)))]).rows[0],U(0))
 r.clear();r.advance(T);const p=payload(false);p.rateLimits.primary.usedPercent=101
 assert.deepEqual(r.publish([owner(sample(p))]).rows[0],U(0))
 assert.deepEqual(r.publish([owner(sample(),{observationState:'unknown'})]).rows[0],U(0))
 assert.deepEqual(r.publish([owner(sample(),{observationState:undefined})]).rows[0],U(0))
})
test('90s wire freshness, explicit stale read and offline distinction; countdown expiry is not a new limit',()=>{
 const r=rig()
 assert.equal(r.publish([owner(blocked())]).rows[0].status,'F')
 r.advance(T+90000);assert.equal(r.publish([owner(blocked())]).rows[0].status,'F')
 r.advance(T+90001);let v=r.publish([owner(blocked())]);assert.equal(v.rows[0].status,'S');assert.equal(v.profiles[0].state,'stale')
 r.advance(T+H+1);v=r.publish([owner(blocked())]);assert.equal(v.rows[0].five_remaining,0);assert.equal(v.rows[0].five_reset,(T+H)/1000);assert.deepEqual(v.notifications,[])
 v=r.publish([owner(blocked(),{online:false})]);assert.equal(v.rows[0].status,'S');assert.equal(v.profiles[0].state,'offline')
 v=r.publish([owner(null,{online:false})]);assert.deepEqual(v.rows[0],U(0));assert.equal(v.profiles[0].state,'offline')
 r.clear();r.advance(T+10);v=r.publish([owner(sample(),{observationState:'stale'})]);assert.equal(v.rows[0].status,'S');assert.equal(v.profiles[0].state,'stale')
})
test('scope/profile/epoch validation, impossible timestamps, duplicate/oversize roster fail closed',()=>{
 const r=rig()
 assert.deepEqual(r.publish([owner(sample(),{profileId:ids[1]})]).rows[0],U(0))
 assert.deepEqual(r.publish([owner(sample(),{epoch:'other_epoch'})]).rows[0],U(0))
 assert.deepEqual(r.publish([owner(sample(),{epoch:'bad/epoch'})]).rows,[])
 assert.deepEqual(r.publish([owner(),owner()]).rows,[])
 assert.deepEqual(r.publish(ids.map(id=>owner(sample(payload(),{profileId:id})))).rows,[])
 r.clear();const p=payload();p.rateLimits.primary.resetsAt=2147483648
 const v=r.publish([owner(sample(p))]);assert.equal(v.rows[0].five_reset,null);assert.equal(v.rows[0].five_remaining,68)
 r.advance(0);assert.equal(r.publish([owner()]),null)
})
test('confirmed explicit restored cycle emits one sanitized stable candidate, no device delivery claim',()=>{
 const r=rig()
 assert.deepEqual(r.publish([owner(blocked())]).notifications,[])
 r.advance(T+H+1000)
 const out=r.publish([owner(renew())]);assert.equal(out.rows[0].status,'F');assert.equal(out.profiles[0].state,'available');assert.equal(out.notifications.length,1)
 const e=out.notifications[0];assert.match(e.event_id,/^m5-quota:[a-f0-9]{64}$/);assert.deepEqual(Object.keys(e).sort(),['at','event_id','roster_revision','slot','type']);assert.equal(e.type,'quota-restored');assert.equal(e.at,(T+H+1000)/1000)
 assert.deepEqual(r.publish([owner(renew())]).notifications,[])
 // Replaying the same previously published deny cannot revive it.
 assert.deepEqual(r.publish([owner(blocked())]).notifications,[])
 assert.deepEqual(r.publish([owner(renew())]).notifications,[])
 // A separate adapter has the same journal key for the same cycle;
 // process restart delivery dedup is the persistent outbox's responsibility.
 const other=rig();other.publish([owner(blocked())]);other.advance(T+H+1000)
 assert.equal(other.publish([owner(renew())]).notifications[0].event_id,e.event_id)
})
test('no alert on opt-out/revocation, missing proof, stale/error/offline new read, wrong epoch/profile/account/workspace',()=>{
 for(const next of [
  owner(renew(),{notifyQuotaRestored:false}),owner(renew(),{shareQuota:false}),owner(renew(),{authorized:false}),
  owner(renew(),{online:false}),owner(renew(),{observationState:'stale'}),owner(null),
  owner(renew({epoch:'other'})),owner(renew({profileId:ids[1]})),
  owner(renew({before:account('another'),after:account('another')})),
  owner(renew({before:account('fixture-user','other workspace'),after:account('fixture-user','other workspace')})),
  owner(renew({},payload(null,8,50,T+6*H,T+DAY))),owner(renew({},payload(true,8,50,T+H,T+DAY)))
 ]){
  const r=rig();r.publish([owner(blocked())]);r.advance(T+H+1000);assert.deepEqual(r.publish([next]).notifications,[])
 }
 for(const revoke of [[],[owner(blocked(),{shareQuota:false})],[owner(blocked(),{authorized:false})],[owner(blocked(),{notifyQuotaRestored:false})],[owner(null)]]){
  const r=rig();r.publish([owner(blocked())]);r.publish(revoke);r.advance(T+H+1000);assert.deepEqual(r.publish([owner(renew())]).notifications,[])
 }
})
test('same-time conflicting observations and older replays are unknown, not authority to restore',()=>{
 const r=rig();r.publish([owner(blocked())])
 assert.deepEqual(r.publish([owner(sample(payload(true,1)))]).rows[0],U(0))
 r.advance(T+H+1000);assert.deepEqual(r.publish([owner(renew())]).notifications,[])
 assert.deepEqual(r.publish([owner(blocked())]).rows[0],U(0))
})
test('revision fence binds pseudonym and alert to one currently authorized roster mapping',()=>{
 const r=rig(),other=owner(sample(payload(),{profileId:ids[1]}))
 const before=r.publish([owner(blocked()),other])
 r.advance(T+H+1000)
 const renewed=r.publish([owner(renew()),other])
 assert.equal(renewed.roster_revision,before.roster_revision)
 assert.equal(renewed.notifications[0].roster_revision,renewed.roster_revision)
 assert.equal(renewed.notifications[0].slot,0)
 const reordered=r.publish([other,owner(renew())])
 assert.ok(reordered.roster_revision>renewed.roster_revision)
 assert.deepEqual(reordered.profiles.map(p=>p.label),['P1','P2'])
 assert.deepEqual(reordered.notifications,[])
 const revoked=r.publish([other,owner(renew(),{notifyQuotaRestored:false})])
 assert.ok(revoked.roster_revision>reordered.roster_revision)
 const removed=r.publish([owner(renew(),{shareQuota:false}),other])
 assert.ok(removed.roster_revision>revoked.roster_revision)
 assert.equal(removed.rows.length,1);assert.deepEqual(removed.notifications,[])
 r.clear();assert.ok(r.publish([other]).roster_revision>removed.roster_revision)
})
test('re-opt-in does not seed a restoration from the pre-consent cached deny',()=>{
 for(const revoke of [[],[owner(blocked(),{shareQuota:false})],[owner(blocked(),{notifyQuotaRestored:false})],[owner(blocked(),{authorized:false})]]){
  const r=rig();r.publish([owner(blocked())]);r.advance(T+10);r.publish(revoke)
  r.advance(T+20);r.publish([owner(blocked())])
  r.advance(T+H+1000);assert.deepEqual(r.publish([owner(renew())]).notifications,[])
 }
 const r=rig();r.publish([owner(blocked())]);r.advance(T+10);r.publish([])
 r.advance(T+20);r.publish([owner(blocked())])
 r.advance(T+30);r.publish([owner(sample(payload(false,100),{checkedAt:T+30}))])
 r.advance(T+H+1000);assert.equal(r.publish([owner(renew())]).notifications.length,1)
})
test('do not announce restoration of an unrelated custom-duration meter',()=>{
 const r=rig(),p=payload(false,100)
 p.rateLimits.primary=window(100,60,T+H)
 assert.equal(r.publish([owner(sample(p))]).rows[0].week_remaining,53)
 r.advance(T+H+1000)
 const next=payload(true,8,50,T+6*H,T+DAY);next.rateLimits.primary=window(8,60,T+6*H)
 assert.deepEqual(r.publish([owner(renew({},next))]).notifications,[])
})
