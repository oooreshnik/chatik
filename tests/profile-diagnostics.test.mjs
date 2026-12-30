import test from 'node:test'
import assert from 'node:assert/strict'
import {displayRegion,regionClock,createRouteStatus,routeResult} from '../renderer/profile-diagnostics.mjs'
test('mismatched and unconfirmed region show diagnosis without stale result',async()=>{
 for(const reason of ['region-mismatch','region-unconfirmed']){
  const c=createRouteStatus({check:async()=>({ok:false,reason,expectedCountry:'DE',observedCountry:'NL'})})
  await c.enter({id:'primary',allowed:true});assert.equal(c.current().status,reason);assert.equal(c.current().result,null)
  assert.match(c.current().label,reason==='region-mismatch'?/DE.*NL/:/подтверждён/)
 }
})
test('declared region distinct from observed runtime, invalid or missing values unknown',()=>{
 const d=displayRegion({country_name:'Germany',locale:'de_DE',timezone:'Europe/Berlin'},{locale:'ru-RU',timezone:'Europe/Moscow'})
 assert.deepEqual(d.declared,{country:'Germany',locale:'de-DE',timezone:'Europe/Berlin'})
 assert.deepEqual(d.runtime,{locale:'ru-RU',timezone:'Europe/Moscow'})
 assert.deepEqual(displayRegion({country_name:'x\n',locale:'??',timezone:'invalid'}).declared,{country:null,locale:null,timezone:null})
 assert.equal(regionClock({locale:'de-DE',timezone:null},0),null)
 assert.equal(regionClock(d.declared,Date.UTC(2026,0,1,1,2,3)),'02:02:03')
})
test('authorized entry starts one async check without user click; only confirmed result shown',async()=>{
 let calls=0;const updates=[]
 const c=createRouteStatus({check:async()=>{calls++;return {ok:true,data:{ip:'192.0.2.1',country:'DE',city:'Berlin',password:'private'}}},changed:v=>updates.push(v),now:()=>123})
 const p=c.enter({id:'primary',allowed:true});assert.equal(c.current().status,'checking');assert.equal(c.current().result,null)
 assert.equal(c.retry(),p);await p
 assert.equal(calls,1);assert.deepEqual(c.current().result,{ip:'192.0.2.1',country:'DE',city:'Berlin'})
 assert.equal(c.current().checkedAt,123);assert.equal(c.current().label,'Прокси проверен')
 assert.ok(updates.every(v=>!/online|онлайн/i.test(v.label)))
})
test('blocked route and Light do not make a check; error does not show previous IP',async()=>{
 let calls=0;const c=createRouteStatus({check:async()=>{calls++;throw Error('private proxy URL')}})
 await c.enter({id:'light',allowed:false});assert.equal(calls,0);assert.equal(c.current().status,'unavailable')
 await c.retry();assert.equal(calls,0)
 await c.enter({id:'primary',allowed:true});assert.equal(calls,1);assert.equal(c.current().status,'failed')
 assert.equal(c.current().result,null);assert.ok(!JSON.stringify(c.current()).includes('private'))
})
test('late results after profile change or lock cannot populate new profile',async()=>{
 let resolve
 const c=createRouteStatus({check:()=>new Promise(r=>resolve=r)})
 const p=c.enter({id:'a',allowed:true});await Promise.resolve()
 await c.enter({id:'b',allowed:false});resolve({ok:true,data:{ip:'192.0.2.1'}});await p
 assert.equal(c.current().status,'unavailable');assert.equal(c.current().result,null)
 const q=c.enter({id:'a',allowed:true});c.reset();await q;assert.equal(c.current().status,'unknown')
})
test('unsuccessful/partial results never imply route verified',()=>{
 for(const r of [{ok:false,data:{ip:'192.0.2.1'}},{ok:true,data:{}},null])assert.equal(routeResult(r,1).status,'failed')
})
