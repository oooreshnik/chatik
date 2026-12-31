'use strict'
const test=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto')
const fixture=require('./manual-routes-25-fixture.cjs')
const {SLOT}=require('../main/pro-onboarding'),{licensing,pendingSettings}=require('../main/route')
async function run(f){
 const wizard=f.wizard(),{draftId}=await wizard.handle('create:start')
 const call=(op,args={})=>wizard.handle('create:'+op,{draftId,slotId:SLOT,...args})
 const list=await call('routes')
 return {call,list,select:i=>call('select',{candidateId:f.rows[i].id}),complete:proof=>call('complete',{proofId:proof.proofId,name:'Проверка',provider:'codex',confirmed:true,acceptRegionWarning:true})}
}
test('manual selection uses public rows only, changing it invalidates proof, no subscription rewrite and cold validation pins exact choice',async()=>{
 const f=fixture(),prior=f.settings(),{call,list,select,complete}=await run(f)
 assert.equal(list.assigned.length,0);assert.equal(list.candidates.length,4)
 assert.deepEqual(f.calls.map(x=>x.route_action),['list'])
 await assert.rejects(call('select',{candidateId:randomUUID()}));assert.equal(f.calls.length,1)
 await select(0);const first=await call('verify')
 const next=await select(1);assert.equal(next.assigned[0].country,'NL')
 await assert.rejects(complete(first))
 const verified=await call('verify')
 assert.equal(verified.status,'connected-region-unconfirmed');assert.equal(verified.observedCountry,null)
 assert(!JSON.stringify([list,next,verified]).match(/never-public|private.invalid|192\.0\.2|offer_id/))
 assert.equal((await complete(verified)).ok,true)
 assert.equal(f.created.length,1);assert.equal(f.primary.license.country,'DE');assert.deepEqual(f.settings(),prior)
 const {id:profileId,routeBinding:binding}=f.created[0]
 assert.equal(binding.candidateId,f.rows[1].id)
 let saved={}
 const validate=licensing({endpoint:'https://fixture.invalid/license',load:()=>saved,save:()=>assert.fail(),profileId,binding,deferSave:true,
  direct:reply,request:async(p,...args)=>{assert.equal(p.host,'private.invalid');return reply(...args)},enc:x=>x,dec:x=>x})
 function reply(url,opts){
  const cmd=JSON.parse(opts.body)
  assert.equal(cmd.route_action,'validate');assert.equal(cmd.candidate_id,undefined);assert.equal(cmd.route_id,binding.id)
  return {text:async()=>JSON.stringify({ok:true,...f.offer})}
 }
 saved=(await validate('fixture','desktop'))[pendingSettings]
 assert.deepEqual(saved.assignedRoute,binding)
 await validate('fixture','desktop')
 f.offer.route.connection_verified=false
 await assert.rejects(validate('fixture','desktop'),/устарела/)
 f.offer.route.connection_verified=true;f.offer.route.candidate_id=randomUUID()
 await assert.rejects(validate('fixture','desktop'))
})
test('unavailable, stale, malformed and cancelled offers cannot create a profile',async()=>{
 const f=fixture(),{call,select,complete}=await run(f)
 f.busy=true;assert.match((await select(1)).routeError,/занят/);f.busy=false
 await select(1);f.duplicate=true;assert.equal((await call('verify')).reason,'duplicate-address');f.duplicate=false
 const proof=await call('verify')
 f.now+=301000
 assert.equal((await call('verify')).status,'expired')
 await assert.rejects(complete(proof))
 await call('cancel');assert.equal(f.offer,null);assert.equal(f.created.length,0)
 f.rows[0].protocol='socks5';assert.equal((await run(f)).list.candidates.length,0)
})
test('bind identity mismatch, shared exit after bind or local write failure cancels exact offer',async()=>{
 for(const failure of ['changed','postDuplicate','disk']){
  const f=fixture(),{call,select,complete}=await run(f)
  await select(1);const proof=await call('verify')
  f[failure]=true
  await assert.rejects(complete(proof))
  assert.equal(f.calls.at(-1).route_action,'cancel')
  assert.equal(f.calls.at(-1).offer_id,f.calls.at(-2).offer_id)
  assert.equal(f.created.length,0);assert.equal(f.settings().pendingProfileRoute,undefined)
 }
})
test('lost bind + lost rollback recover same profile and offer after restart with fresh verification',async()=>{
 const f=fixture(),a=await run(f)
 await a.select(1);const old=await a.call('verify');f.lostBind=f.lostCancel=true
 await assert.rejects(a.complete(old))
 const pending=f.settings().pendingProfileRoute
 assert(pending?.offerId);assert(!JSON.stringify(pending).includes('never-public'))
 f.lostBind=f.lostCancel=false
 const b=await run(f)
 assert(b.list.recovering);assert.equal(b.list.assigned.length,1)
 await assert.rejects(b.complete(old))
 const result=await b.complete(await b.call('verify'))
 assert.equal(result.profile.id,pending.profileId);assert.equal(f.created.length,1)
 assert.equal(f.settings().pendingProfileRoute,undefined)
})
test('server strict mode still blocks incorrect geolocation',async()=>{
 const f=fixture()
 f.primary.route.flexible_secondary_available=false;f.observed='DE'
 const {call,select}=await run(f);await select(1)
 assert.equal((await call('verify')).status,'region-mismatch')
 assert.equal(f.created.length,0)
})

test('expired pending without bind requires a new manual choice and no duplicate registry write',async()=>{
 const f=fixture(),a=await run(f)
 await a.select(0)
 f.lostBind=f.lostCancel=true
 await assert.rejects(a.complete(await a.call('verify')))
 f.lostBind=f.lostCancel=false
 f.offer=null // server expired an offer before any binding was persisted
 const b=await run(f)
 assert.match(b.list.routeError,/истекло/)
 assert.equal(b.list.recovering,false)
 assert.equal(b.list.assigned.length,0)
 assert.equal(f.created.length,0)
 assert.equal((await b.call('routes')).candidates.length,4)
 assert.equal(require('../main/region').region({manualRoute:true,locale:'de-DE',timezone:'Europe/Berlin'}),null)
})
