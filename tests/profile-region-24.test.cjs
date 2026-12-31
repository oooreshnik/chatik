'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {createProfileOnboarding}=require('../main/new-profile-onboarding')
const {SLOT}=require('../main/pro-onboarding')
const {probeProxy}=require('../main/proxy-connection-check')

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
  verify:async proxy=>{
   const primary=proxy===owner.proxy
   const duplicate=same===true||same==='bind'&&binding
   return probeProxy(proxy,{includeAddress:true,regionAdvisory:true,request:async()=>({
    status:failed?407:200,text:async()=>JSON.stringify({country:primary?primaryCountry:secondCountry,ip:primary||duplicate?'192.0.2.1':'192.0.2.2'})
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
   assert(!JSON.stringify(result).includes('192.0.2.'))
   return {result,complete:()=>wizard.handle('create:complete',{...args,proofId:result.proofId,confirmed:true,name:'Тест',provider:'codex'})}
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
 const view=routeDisplay(routeResult({ok:false,reason:'region-mismatch',expectedCountry:'DE',observedCountry:'NL',regionAdvisory:true},5))
 assert.equal(view.status,'region-mismatch')
 assert.match(view.label,/DE.*NL.*продолжать/)
 assert.equal(view.result,null)
})
