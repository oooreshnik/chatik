'use strict'
const test=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto')
const route=require('../main/route'),{createProfileOnboarding}=require('../main/new-profile-onboarding')
const {SLOT}=require('../main/pro-onboarding')
function fixture(){
 const profile={ok:true,license:{plan:'pro',country:'DE',expires_at:'2035-01-01'},proxy:{type:'http',host:'primary.invalid',port:1234}}
 return {profile,...require('./fixture-routes-22.cjs')(profile,'DE')}
}
function transport(opts){
 return route.licensing({endpoint:'https://fixture.invalid/v1/license/validate',enc:v=>v,dec:v=>v,
  request:async()=>{throw Error('unexpected via')},direct:async()=>{throw Error('unexpected direct')},...opts})
}
const response=body=>({text:async()=>JSON.stringify(body)})
test('secondary rejects unassigned legacy, wrong profile, wrong route id, mismatched country, downgrade and stale lease',async()=>{
 const {profile,routeRequest}=fixture(),profileId=randomUUID(),primaryId=profile.route.id
 const candidate=await routeRequest({action:'offer',profileId,primaryId})
 const valid=await routeRequest({action:'bind',profileId,primaryId,routeId:candidate.route.id})
 let stored={},value,requests=0
 const config={load:()=>stored,save:s=>stored=s,profileId,direct:async()=>{requests++;return response(value)}}
 await assert.rejects(transport(config)('key','device'),/нет подтверждённого/)
 assert.equal(requests,0)
 const validate=transport({...config,binding:{id:valid.route.id,country:'DE'}})
 for(value of [candidate,{...valid,route:undefined},profile,...[{profile_id:randomUUID()},{id:randomUUID()},{country:'NL'},{protocol:1}].map(r=>({...valid,route:{...valid.route,...r}}))]){
  await assert.rejects(validate('key','device'))
  assert.deepEqual(stored,{})
 }
 value=valid
 const deferred=await transport({...config,deferSave:true,binding:{id:valid.route.id,country:'DE'}})('key','device')
 assert.deepEqual(stored,{})
 assert.equal(JSON.parse(deferred[route.pendingSettings].routeEnc).host,'second.invalid')
})
test('primary pin rejects changed endpoint, changed ID or downgrade before saving',async()=>{
 const {profile}=fixture()
 let stale
 const prior={licenseKey:'fixture-pro',routeEnc:JSON.stringify(profile.proxy),assignedRoute:{id:profile.route.id,country:'DE'}}
 const validate=transport({load:()=>prior,save:()=>assert.fail('stale write'),request:async()=>response(stale)})
 for(stale of [{...profile,route:null},...['host','login'].map(field=>({...profile,proxy:{...profile.proxy,[field]:'other.invalid'}})),{...profile,route:{...profile.route,id:randomUUID()}}]){
  await assert.rejects(validate('FIXTURE-PRO','desktop'),/Назначение прокси изменилось/)
 }
})
test('crash between binding and registry write resumes exactly the same ID after new wizard',async()=>{
 const {profile,routeRequest,verify}=fixture()
 let store={},crash=true,ids=[]
 const wizard=()=>createProfileOnboarding({session:()=>profile,authorized:()=>true,verify,load:()=>store,save:s=>store=s,
  routeRequest:async cmd=>{ids.push(cmd.profileId);return routeRequest(cmd)},
  create:data=>{if(crash)throw Error('synthetic disk failure');return data}})
 async function run(w){
  const {draftId}=await w.handle('create:start')
  const offer=await w.handle('create:routes',{draftId});assert.equal(offer.assigned.length,1)
  const {proofId}=await w.handle('create:verify',{draftId,slotId:SLOT})
  return w.handle('create:complete',{draftId,slotId:SLOT,proofId,provider:'codex',name:'Second',confirmed:true})
 }
 await assert.rejects(run(wizard()),/disk failure/)
 assert.equal(store.pendingProfileRoute.profileId,ids[0])
 assert(!JSON.stringify(store).includes('invalid'))
 crash=false
 const r=await run(wizard())
 assert.equal(r.profile.id,ids[0]);assert.equal(new Set(ids).size,1);assert.equal(ids.length,4)
 assert.equal(store.pendingProfileRoute,undefined)
})

test('reset preserves primary route pin, and sends it even without the stored license key',async()=>{
 const {profile}=fixture()
 let staged,value,seen=[]
 const stored={routeRequired:true,routeEnc:JSON.stringify(profile.proxy),assignedRoute:{id:profile.route.id,country:'DE'}}
 const validate=transport({load:()=>stored,save:()=>assert.fail('stale write'),deferSave:true,
  request:async(p,url,opts)=>{assert.equal(p.host,profile.proxy.host);seen.push(JSON.parse(opts.body));return response(value)}})
 for(value of [{...profile,route:null},
   {...profile,route:{...profile.route,id:randomUUID()}},
   {...profile,proxy:{...profile.proxy,host:'replaced.invalid'}},
   {...profile,route:{...profile.route,country:'NL'},license:{...profile.license,country:'NL'}},
   {...profile,license:{...profile.license,plan:'light'}}]){
  await assert.rejects(validate('key-after-reset','desktop'))
 }
 assert(seen.every(r=>r.route_id===profile.route.id&&r.profile_id==='primary'))
 value=profile
 staged=await validate('fixture-pro','desktop')
 assert.deepEqual(staged[route.pendingSettings].assignedRoute,stored.assignedRoute)
 assert.equal(JSON.parse(staged[route.pendingSettings].routeEnc).host,profile.proxy.host)
 await assert.rejects(validate('LITE-other','desktop'))
 assert.equal(seen.length,6)
})
test('offer and bind require a matching existing primary pin; draft never writes it',async()=>{
 const {profile,routeRequest}=fixture(),profileId=randomUUID(),primaryId=profile.route.id
 const candidate=await routeRequest({action:'offer',profileId,primaryId})
 let calls=0
 const stored={routeEnc:JSON.stringify(profile.proxy),assignedRoute:{id:primaryId,country:'DE'}}
 const validate=transport({load:()=>stored,save:()=>assert.fail('draft write'),
  request:async(p,url,opts)=>{calls++;assert.equal(JSON.parse(opts.body).primary_id,primaryId);return response(candidate)}})
 await assert.rejects(validate('fixture-pro','desktop',undefined,{action:'offer',profileId,primaryId:randomUUID()}))
 await assert.rejects(validate('fixture-pro','desktop',undefined,{action:'bind',profileId,primaryId}))
 assert.equal(calls,0)
 const r=await validate('fixture-pro','desktop',undefined,{action:'offer',profileId,primaryId})
 assert.equal(r.route.id,candidate.route.id)
 assert.equal(calls,1)
})
test('unbound first primary can still use legacy response, assigned secondary cannot',async()=>{
 const {profile}=fixture(),legacy={...profile,route:undefined}
 const validate=transport({load:()=>({}),save:()=>assert.fail('deferred'),deferSave:true,direct:async()=>response(legacy)})
 const body=await validate('legacy-pro','desktop')
 assert.equal(body[route.pendingSettings].assignedRoute,null)
})
