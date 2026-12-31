'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {createProfileOnboarding}=require('../main/new-profile-onboarding')
const {SLOT}=require('../main/pro-onboarding')
const {probeFlexible}=require('../main/proxy-connection-check')

function fixture({primaryCountry='FR',secondCountry='NL',same=false,failed=false,bindChange=false,otherSlot=false}={}){
 const owner={ok:true,license:{plan:'pro',country:'DE',expires_at:'2035-01-01'},proxy:{type:'http',host:'primary.invalid',port:1234}}
 const transport=require('./fixture-routes-22.cjs')(owner,'DE')
 const created=[]
 let binding=false
 const wizard=createProfileOnboarding({session:()=>owner,authorized:()=>true,regionAdvisory:true,
  routeRequest:async cmd=>{
   const r=await transport.routeRequest(cmd)
   binding=cmd.action==='bind'
   if(otherSlot||binding&&bindChange)return {...r,route:{...r.route,country:'AT'},license:{...r.license,country:'AT'}}
   return r
  },
  verify:async (proxy,{flexible})=>{
   assert.equal(flexible,true,'dev advisory requires dual-source probe')
   const primary=proxy===owner.proxy
   const duplicate=same===true||same==='bind'&&binding
   return probeFlexible(proxy,{includeAddress:true,request:async(_,endpoint)=>({
    status:failed?407:200,text:async()=>JSON.stringify({success:true,country:primary?primaryCountry:secondCountry,country_code:primary?primaryCountry:secondCountry,ip:primary||duplicate?'8.8.8.8':'9.9.9.9'})
   })})
  },
  create:data=>{created.push(data);return data}
 })
 return {
  created,
  async check(){
   const {draftId}=await wizard.handle('create:start')
   const args={draftId,slotId:SLOT}
   const state=await wizard.handle('create:routes',args)
   assert.equal(state.assigned.length,1)
   const result=await wizard.handle('create:verify',args)
   assert(!JSON.stringify(result).includes('8.8.8.8')&&!JSON.stringify(result).includes('9.9.9.9'))
   return {result,complete:()=>wizard.handle('create:complete',{...args,proofId:result.proofId,confirmed:true,acceptRegionWarning:true,name:'Тест',provider:'codex'})}
  }
 }
}
test('Preview shows mismatches, preserves both observations and stores only the assigned country',async()=>{
 for(const opts of [{},{secondCountry:null},{otherSlot:true},{secondCountry:'DE'}]){
  const f=fixture(opts),{result,complete}=await f.check()
  assert.equal(result.ok,true)
  assert.equal(result.regionWarning,true)
  assert.deepEqual(result.primaryRegion,{expected:'DE',observed:'FR'})
  assert.equal(result.observedCountry,Object.hasOwn(opts,'secondCountry')?opts.secondCountry:'NL')
  assert.equal((await complete()).ok,true)
  assert.equal(f.created[0].routeBinding.country,opts.otherSlot?'AT':'DE')
 }
})
test('Mismatched geography cannot skip duplicate IP, unavailable proxy or post-bind checks',async()=>{
 for(const opts of [{same:true},{failed:true},{same:'bind'},{bindChange:true}]){
  const f=fixture(opts),{result,complete}=await f.check()
  assert.equal(result.ok,opts.same==='bind'||!!opts.bindChange)
  await assert.rejects(async()=>complete())
  assert.equal(f.created.length,0)
 }
})
test('Preview warnings do not label a country verified or disclose proxy data',async()=>{
 const {connectionPresentation}=await import('../renderer/proxy-onboarding-view.mjs')
 const {routeResult,routeDisplay}=await import('../renderer/profile-diagnostics.mjs')
 const {result}=await fixture().check()
 const warning=connectionPresentation(result)
 assert.equal(warning.tone,'warning')
 assert.match(warning.info,/Германия.*Нидерланды.*Франция/)
 const view=routeDisplay(routeResult({ok:true,reason:'region-mismatch',expectedCountry:'DE',observedCountry:'NL',regionAdvisory:true,data:{ip:'8.8.8.8',country:'NL'}},5))
 assert.equal(view.status,'region-mismatch')
 assert.match(view.label,/DE.*NL.*продолжать/)
 assert.equal(view.result,null)
})

test('Preview 2 primary keeps server pin and accepts only dual-proven geography warning',async()=>{
 const {createProOnboarding}=require('../main/pro-onboarding')
 const {connectionPresentation,canCompleteConnection}=await import('../renderer/proxy-onboarding-view.mjs')
 const proxy={type:'http',host:'primary.invalid',port:1234}
 const session={license:{plan:'pro',country:'DE'},route:{id:'pinned-route',slot:1,country:'DE',health:'region_mismatch'},proxy}
 let saved={},named=0
 const pending={version:1,profileId:'primary',status:'pending'}
 for(const variant of ['mismatch','conflict','unknown','egress-conflict','407','unreachable','provider-auth']){
  const current={...session,route:{...session.route,health:variant==='provider-auth'?'auth_required':'region_mismatch'}}
  const c=createProOnboarding({profileId:'primary',regionAdvisory:true,current:s=>s===current,load:()=>saved,save:v=>{saved=v},rename:()=>{named++;return true},verify:async(p,{flexible})=>{
   assert.equal(p,proxy);assert.equal(flexible,true)
   return probeFlexible(p,{includeAddress:true,request:async(_,endpoint)=>{
    const alt=endpoint.includes('ipwho.is')
    if(variant==='unreachable')throw Error('offline fixture')
    return {status:variant==='407'?407:200,text:async()=>JSON.stringify({success:true,ip:alt&&variant==='egress-conflict'?'9.9.9.9':'8.8.8.8',country:variant==='unknown'?null:'NL',country_code:variant==='unknown'?null:variant==='conflict'?'FR':'NL'})}
   }})
  }})
  c.bind(current,pending)
  const proof=await c.checkRoute({slotId:SLOT})
  const allowed=['mismatch','conflict','unknown'].includes(variant)
  assert.equal(proof.ok,allowed,variant)
  assert.equal(canCompleteConnection(proof,'DE'),allowed,variant)
  assert.equal(JSON.stringify(proof).includes('8.8.8.8'),false)
  const args={slotId:SLOT,proofId:proof.proofId,name:'Preview test',provider:'codex',confirmed:true}
  assert.throws(()=>c.complete(args),variant+' requires explicit confirmation of warning or no proof')
  if(allowed){
   assert.equal(connectionPresentation(proof).tone,'warning')
   assert.equal(proof.regionPolicy,'strict')
   assert.equal(proof.observedCountry,variant==='mismatch'?'NL':null)
   assert.equal(c.complete({...args,acceptRegionWarning:true}).ok,true)
   assert.equal(saved.proOnboarding.route,current.route.id)
   assert.equal(current.route.country,'DE')
  }else assert.throws(()=>c.complete({...args,acceptRegionWarning:true}))
 }
 assert.equal(named,3)
})

test('Manual server strict route diagnostics never claim a geography warning is allowed',async()=>{
 const {diagnosticAdvisory}=require('../main/proxy-connection-check')
 const {routeResult,routeDisplay}=await import('../renderer/profile-diagnostics.mjs')
 for(const [profile,preview,expected] of [[{manualRoute:true},true,false],[{manualRoute:true},false,false],[{routePolicy:'flexible'},false,true],[{},true,true],[{},false,false]]){
  assert.equal(diagnosticAdvisory(profile,preview),expected)
  const view=routeDisplay(routeResult({ok:false,reason:'region-mismatch',expectedCountry:'DE',observedCountry:'NL',regionAdvisory:expected},5))
  assert.equal(view.status,'region-mismatch');assert.equal(view.label.includes('\u041c\u043e\u0436\u043d\u043e \u043f\u0440\u043e\u0434\u043e\u043b\u0436\u0430\u0442\u044c'),expected)
 }
})
